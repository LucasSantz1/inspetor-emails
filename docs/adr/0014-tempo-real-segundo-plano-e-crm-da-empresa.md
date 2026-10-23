# 0014 · Tempo real, análise em segundo plano, CRM da empresa e limite entre réplicas

- Status: aceita (Sprint 7, versão 0.20.0). Substitui em parte a [0004](0004-fila-redis.md).
- Data: 2026-10-23

## Contexto

A Sprint 7 fecha o "trabalho em equipe" da R1: e-mail novo aparece na hora (PLT-09), a caixa não
trava com muitas mensagens (PLT-10), o CRM é configurado uma vez para a empresa (INT-05) e o
bloqueio por tentativas vale com várias réplicas (SEC-09).

A [0004](0004-fila-redis.md) previa Redis com BullMQ e um processo "worker" separado para tudo isso.
Olhando o produto como está hoje, os e-mails e as análises ainda moram no navegador (com o cofre),
e o servidor guarda só contas, senhas cifradas e a trilha. Uma fila no servidor analisaria e-mails
que o servidor nem guarda.

## Decisão

1. **E-mail novo na hora (PLT-09): IMAP IDLE no próprio servidor do app e Server-Sent Events.**
   - `GET /api/eventos` (só com o login da equipe): a sessão e o cargo são conferidos ao abrir e de
     novo a cada 5 minutos, sem renovar a inatividade (aba aberta não é uso).
   - Uma conexão IDLE por caixa, compartilhada pelas abas da pessoa; fecha 30 s depois da última
     aba. Caiu? Reconecta com espera crescente (1 s a 1 min). Sem IDLE no servidor de e-mail, o
     imapflow consulta a caixa (STATUS). A tela continua sincronizando sozinha a cada 3 minutos.
   - O aviso não leva conteúdo: só "chegou e-mail na conta X". A tela busca o resto pela API de
     sempre, com permissões e trilha de sempre.
   - Limites: 10 caixas por pessoa, 300 por servidor, 8 abas por pessoa.
   - SSE e não WebSocket: só o servidor fala, passa por qualquer proxy HTTP, reconecta sozinho e
     usa o mesmo cookie `__Host-` SameSite=Strict (sem token na URL).

2. **Análise em segundo plano (PLT-10): Web Worker no navegador, em fila com novas tentativas.**
   - Ler 1.000 e-mails levava ~1,3 s de processador na página e as regras, ~0,35 s de uma vez. Agora
     a leitura (MIME e QR Code) e as regras rodam num Web Worker, em lotes de 25 mensagens.
   - Fila: lote → segunda chance num worker novo → uma mensagem por vez → leitura na página sem QR
     ("recuperada") → "não analisada". Cada mensagem sai com o seu estado; só a leitura completa
     fica guardada, as outras são tentadas de novo na próxima abertura.
   - Sem Web Worker (testes, navegador antigo), roda na página como antes.

3. **CRM da empresa (INT-05): tabela `integracoes_crm`, chaves em cifra de envelope.**
   - Mesmo desenho das senhas de e-mail (ADR [0013](0013-cargos-e-cofre-no-servidor.md)): chave de
     dados por integração, cifrada pela `APP_MASTER_KEY`, contexto amarrado à empresa. Entra na
     rotação (`npm run chaves:rotacionar`).
   - Só administrador e gestor (permissão `crm.integracoes`; o gestor entrou na 0.20.1) criam, trocam
     chaves, veem o token e testam com campos novos. Integrações pessoais, só no navegador, continuam
     possíveis para todos, como antes. Quem usa manda só o id; o servidor monta a conexão inteira e recusa (403)
     qualquer tentativa de trocar o endereço para onde a chave vai.
   - Ver um token guardado fica na trilha (`crm.chave_exibida`). Integrações deste navegador sobem
     para a empresa quando o administrador entra.

4. **Limite de tentativas entre réplicas (SEC-09): Redis quando houver, senão o PostgreSQL.**
   - `REDIS_URL` → Redis (scripts Lua atômicos; também conta pedidos por minuto). Sem ele, com
     `DATABASE_URL` → tabela `tentativas` (falhas e bloqueios; pedidos por minuto ficam por réplica).
     Sem nenhum → memória, como antes.
   - As chaves (IP, usuário) viram resumo SHA-256 antes de sair do processo.
   - Se o Redis ou o banco caírem, conta na memória da réplica (nunca libera tudo) e avisa no
     registro uma vez por minuto.

5. **Migrações com bloqueio.** Várias réplicas subindo juntas disputavam a mesma migração (achado no
   teste com duas réplicas). Agora todas as pendentes rodam numa transação com
   `pg_advisory_xact_lock`: uma aplica, as outras esperam e encontram tudo pronto.

## Consequências

- Sem processo "worker" nem BullMQ por enquanto: menos peças para instalar. O Redis passa a ser
  opcional e só faz diferença com mais de uma réplica.
- A vigia IDLE vive na réplica onde a aba está conectada. Com várias réplicas, cada uma vigia as
  caixas das próprias abas; não precisa de mensagens entre réplicas.
- Quando os e-mails passarem a morar no servidor (caixa compartilhada, PRD-02), a análise em segundo
  plano do servidor volta à mesa (fila no PostgreSQL com `SKIP LOCKED` ou BullMQ), como dizia a 0004.

## Alternativas consideradas

- **WebSocket:** canal nos dois sentidos que o app não precisa, e mais trabalho no proxy.
- **Consultar a caixa a cada minuto:** simples, mas atrasa e gasta conexões; fica como plano B.
- **Análise no servidor já agora:** exigiria mandar o conteúdo dos e-mails ao servidor só para
  analisar e devolver, sem ganho para quem usa o cofre no navegador.
