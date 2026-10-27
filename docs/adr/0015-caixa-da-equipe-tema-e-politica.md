# 0015 · Caixa da equipe, notas, tema da empresa e política do cofre

- Status: aceita (Sprint 8, versão 0.22.0)
- Data: 2026-10-27

## Contexto

A Sprint 8 fecha o "trabalho em equipe" da R1:

- PRD-02: a caixa contato@ atendida por várias pessoas, com responsável, status e aviso de resposta
  em duplicidade;
- PRD-03: notas internas nas conversas, com menção a colegas;
- PLT-16: o tema da empresa definido uma vez pelo administrador;
- SEC-10: o administrador exige o cofre e um tempo máximo de bloqueio.

Os e-mails continuam no servidor de e-mail e, depois de lidos, no navegador de cada pessoa (com o
cofre). O servidor do app guarda contas, senhas cifradas, a trilha e, agora, o que a equipe combina
sobre cada conversa.

## Decisão

1. **A caixa da equipe é uma conta da empresa, não de uma pessoa.**
   - Tabela `caixas_compartilhadas` com a senha em cifra de envelope (como as contas pessoais), mas
     com o contexto amarrado à caixa e à empresa: `caixa-compartilhada:<id>:<empresa>`. Entra na
     rotação da chave mestra.
   - `caixas_membros` diz quem participa. Só quem participa abre a caixa, as conversas e as notas.
     O administrador e o gestor configuram (permissão `caixas.gerir`), mas não leem se não estiverem
     na lista.
   - O navegador manda só `caixaServidor: <id>`; o servidor monta a conexão, como no PLT-08. Pastas
     da caixa só o administrador ou o gestor criam e apagam (valem para todos).
   - Saiu da caixa: o servidor recusa na hora, e a cópia das mensagens sai do navegador da pessoa.

2. **O servidor guarda o atendimento, não o e-mail.**
   - `conversas` identifica cada conversa pelo resumo SHA-256 do Message-ID da primeira mensagem
     (primeiro de `References`, senão `In-Reply-To`, senão o próprio Message-ID). O navegador e o
     servidor calculam igual (`src/shared/conversation-key.ts`); a resposta enviada pelo app cai na
     mesma conversa da mensagem recebida. Assunto, remetente e texto não vão para o banco.
   - Guarda status (novo, em andamento, resolvido), responsável, quem respondeu por último e quem
     está com a resposta aberta agora.
   - Resolvida em que o cliente escreveu de novo aparece como "reaberta", sem ninguém mexer.

3. **Aviso de resposta em duplicidade em três camadas.**
   - Abrir a resposta avisa o servidor ("respondendo", vale 3 minutos e é renovado a cada minuto
     enquanto a janela está aberta). O primeiro fica; quem abre depois vê "Fulano está respondendo".
   - A resposta enviada pela caixa marca "respondida por" no servidor, depois do envio (a pessoa não
     consegue pular essa marcação pela tela).
   - Antes de mandar, a tela confere de novo: se alguém respondeu depois que a janela abriu, pergunta
     antes de enviar.

4. **Notas internas no banco do app, nunca no e-mail.**
   - `notas` e `notas_mencoes`. `@usuario` só menciona quem participa da caixa (quem não participa
     não vê a conversa). Ler as notas marca as menções como lidas.
   - A trilha registra que houve nota e quantas menções, nunca o texto (pode ter dado de cliente).
   - Só quem escreveu apaga a própria nota; auditor lê, mas não escreve.

5. **Avisos em tempo real pelo PostgreSQL (`LISTEN/NOTIFY`).**
   - Mudou status ou responsável, entrou nota, houve menção, mudou a lista de caixas, o tema ou a
     política: o servidor publica um aviso curto (só ids) no canal `inspetor_equipe`. Cada réplica
     escuta numa conexão própria e entrega pelo canal de eventos (`/api/eventos`) só a quem
     participa da caixa (e a menção só a quem foi citado). A tela busca o resto pela API.
   - Funciona com várias réplicas sem Redis. A conexão do LISTEN reconecta sozinha; enquanto isso,
     a réplica ainda entrega os avisos dela mesma, e a tela atualiza tudo ao reconectar.
   - A caixa da equipe tem uma vigia IMAP IDLE por réplica, dividida por todas as pessoas.

6. **Tema da empresa (PLT-16)** em `temas_empresa`, validado no servidor pela mesma regra do app
   (`src/themes/validate.ts`: só cores hexadecimais, logo como imagem de até 256 KB, sem CSS nem
   script). Quando existe, vale no lugar do tema escolhido no navegador; o modo claro/escuro
   continua sendo de cada pessoa. Uma cópia fica no navegador para a primeira pintura.

7. **Política do cofre (SEC-10)** em `politicas_empresa`: exigir o cofre e o bloqueio máximo. O
   app pede o cofre antes de continuar e baixa o bloqueio automático para dentro do máximo. Cada
   navegador informa só `cofre` e `bloqueio` (e um id aleatório, sem dado pessoal) em
   `cofre_situacao`; o relatório conta os navegadores usados na última semana e apaga os
   esquecidos depois de 90 dias.

## Consequências

- O atendimento é compartilhado sem copiar os e-mails para o servidor do app: o servidor de e-mail
  continua sendo a fonte, e cada navegador continua com o cofre.
- A análise de golpes continua no navegador (ADR-0014). Se um dia os e-mails morarem no servidor
  (busca na equipe toda, relatórios), a fila no servidor volta à mesa.
- Conversa sem Message-ID (raro: e-mails gerados por alguns sistemas) fica sem status e notas; a tela
  avisa.
- A política não "trava" o servidor: ela vale no app. Quem abrir a API direto continua precisando do
  login e do cargo de sempre.

## Alternativas consideradas

- **Guardar assunto e remetente das conversas no servidor:** ajudaria a montar a lista sem o e-mail,
  mas espalha dado pessoal num segundo lugar. Fica o resumo do Message-ID.
- **Redis Pub/Sub para os avisos:** exige o Redis em toda instalação com várias réplicas.
  `LISTEN/NOTIFY` vem com o PostgreSQL, que já é obrigatório para o login.
- **Bloquear a resposta de quem chegou depois:** atrapalha quando duas pessoas combinaram dividir a
  resposta. O app avisa e pergunta; a equipe decide.
