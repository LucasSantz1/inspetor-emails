# LGPD no Inspetor de E-mails

E-mails corporativos carregam dados pessoais de clientes (nome, contato, CPF, endereço, valores,
documentos) e às vezes dados sensíveis. O Inspetor foi desenhado para que **a empresa que o usa
continue sendo a única controladora** e para que o software trate o mínimo possível.

> Este texto orienta a parte técnica. Não substitui a análise de um advogado nem o trabalho do
> encarregado (DPO) da empresa.

## Papéis

| Cenário                         | Controladora          | Operadora                             | O projeto Inspetor                                                                    |
| ------------------------------- | --------------------- | ------------------------------------- | ------------------------------------------------------------------------------------- |
| Servidor próprio (padrão)       | A empresa que instala | Ninguém — a própria empresa opera     | Não recebe nenhum dado: é software                                                    |
| Vercel (opcional)               | A empresa             | Vercel (provedora da função, nos EUA) | Não recebe dados                                                                      |
| SaaS hospedado (planejado, R1+) | A empresa cliente     | Quem operar o serviço                 | Passa a ser operadora: contrato de tratamento, sub-operadores e registro obrigatórios |

Usando a Vercel há **transferência internacional** (art. 33): desde 23/08/2025 só valem as
cláusulas-padrão contratuais da ANPD ou outro mecanismo do art. 33
([Resolução CD/ANPD nº 19/2024](https://lefosse.com/noticias/transferencia-internacional-de-dados-prazo-para-adocao-das-clausulas-padrao-da-anpd-se-encerra-em-23-de-agosto/)).
O servidor próprio no Brasil evita esse ponto — mais um motivo para ser o caminho recomendado.

## Inventário de dados (art. 37)

| Dado                                                                     | Onde fica                            | Por quanto tempo                                                         | Proteção                                                                       |
| ------------------------------------------------------------------------ | ------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Conteúdo dos e-mails (inclui dados de clientes)                          | Navegador de quem abriu (IndexedDB)  | Até apagar a pasta, “apagar análises antigas” (90 dias) ou “apagar tudo” | Cofre com senha (AES-GCM 256)                                                  |
| Senha das contas de e-mail                                               | Navegador, cifrada                   | Até remover a conta                                                      | Cifrada; com cofre, protegida pela senha do cofre                              |
| Chaves e tokens de CRM                                                   | Navegador, cifrados                  | Até remover a integração                                                 | Idem                                                                           |
| Dados de clientes vindos do CRM                                          | Só na tela (memória)                 | Até fechar a aba                                                         | Não são gravados                                                               |
| Código de acesso da equipe                                               | Navegador (`localStorage`)           | Até “apagar tudo”                                                        | — (ver riscos aceitos)                                                         |
| Leitura e análise guardadas (PLT-03)                                     | Navegador (IndexedDB)                | Até apagar a mensagem, a pasta ou "apagar tudo"                          | Cifradas pelo cofre                                                            |
| Histórico de remetentes (SEG-05)                                         | Navegador (IndexedDB)                | Até apagar as pastas ou "apagar tudo"                                    | Cifrado pelo cofre; endereços e assuntos, sem conteúdo                         |
| Domínios consultados (SEG-03)                                            | Servidor do app → registro RDAP      | Cache em memória: 7 dias                                                 | Só o nome do domínio (sem e-mail, sem conteúdo); desligável                    |
| Pessoas da equipe: nome, e-mail, cargo (0.13)                            | PostgreSQL da empresa                | Enquanto a pessoa for da equipe; desativar mantém o registro             | Senha com scrypt; segundo fator cifrado; RLS                                   |
| Sessões                                                                  | PostgreSQL da empresa                | Até 7 dias (8 h sem uso)                                                 | Só o resumo SHA-256 do token                                                   |
| Trilha de auditoria (entradas, e-mails abertos/enviados, CRM, equipe)    | PostgreSQL da empresa                | Política da empresa (sugestão: 5 anos, como o registro de incidentes)    | Só inclusão; IP, ação e quantidades; nunca assunto, texto, endereços ou anexos |
| Contas de e-mail da pessoa (servidor, usuário, senha) — com login (0.19) | PostgreSQL da empresa                | Até a pessoa desconectar a conta ou ser removida                         | Senha em cifra de envelope; chave mestra fora do banco; RLS e dona da conta    |
| Integrações de CRM da empresa (endereços e chaves) — com login (0.20)    | PostgreSQL da empresa                | Até o administrador remover                                              | Chaves em cifra de envelope; só administrador vê; uso só pelo id               |
| Tentativas de senha e de código (0.20)                                   | PostgreSQL ou Redis da empresa       | Até 1 dia depois de vencer o bloqueio                                    | Só resumo SHA-256 do usuário/IP, contagem e horários                           |
| Avisos de e-mail novo (0.20)                                             | Memória do servidor → navegador      | Instantes                                                                | Só o id da conta e o total da caixa; sem assunto, remetente ou texto           |
| Caixa da equipe: conta, quem participa (0.22)                            | PostgreSQL da empresa                | Até o administrador remover a caixa                                      | Senha em cifra de envelope amarrada à caixa; só quem participa usa             |
| Atendimento das conversas: status, responsável, quem respondeu (0.22)    | PostgreSQL da empresa                | Até remover a caixa                                                      | Conversa = SHA-256 do Message-ID; sem assunto, remetente ou texto              |
| Notas internas e menções (0.22)                                          | PostgreSQL da empresa                | Até quem escreveu apagar, ou remover a caixa                             | Só quem participa lê; o texto não vai para a trilha nem para os avisos         |
| Situação do cofre por navegador (0.22)                                   | PostgreSQL da empresa                | Some do relatório em 30 dias sem uso; apagada em 90                      | Id aleatório do navegador, nome do navegador/sistema, cofre ligado, bloqueio   |
| Pedidos ao servidor                                                      | Memória do processo durante o pedido | Segundos                                                                 | TLS; nada é gravado                                                            |
| Registro do servidor                                                     | Saída padrão do Docker               | Política de logs da empresa                                              | Só método, rota, status, tempo; trilha de segurança com IP                     |

O servidor do app **não tem banco de dados** nesta versão. Com o banco (R1), o inventário ganha
as tabelas de `server/db/schema.sql`, com isolamento por empresa (RLS) e segredos no cofre.

## Princípios (art. 6º) na prática

- **Finalidade e adequação:** ler, classificar e responder e-mails da empresa; integrações só
  leem o que é preciso para responder (cliente e imóvel/produto).
- **Necessidade (minimização):** nada no servidor; imagens externas bloqueadas; retenção de
  análises; integração com permissões só de leitura recomendadas.
- **Segurança e prevenção:** [controles.md](controles.md) e [auditoria-2026-10.md](auditoria-2026-10.md).
- **Transparência:** o app mostra na central de segurança o que guarda e onde.
- **Responsabilização:** testes de ataque na CI, auditoria por versão, registro de decisões (ADRs).

## Bases legais mais comuns (art. 7º) — a empresa decide

- Execução de contrato ou procedimentos preliminares (responder interessados e clientes).
- Legítimo interesse (organização da caixa, proteção contra fraude), com teste de balanceamento.
- Cumprimento de obrigação legal, quando houver.
- Dados sensíveis (art. 11) que cheguem por e-mail: evitar extrair ou reutilizar; tratar só para
  a finalidade do atendimento.

## Direitos do titular (art. 18)

| Pedido                            | Como atender com o Inspetor                                                               |
| --------------------------------- | ----------------------------------------------------------------------------------------- |
| Confirmação e acesso              | Buscar pelo e-mail ou nome; exportar a planilha CSV da pasta                              |
| Correção                          | No servidor de e-mail ou no CRM (fonte da verdade)                                        |
| Eliminação                        | Apagar a pasta ou as mensagens no app e no servidor de e-mail; “apagar tudo” no navegador |
| Informação sobre compartilhamento | Inventário acima                                                                          |

## Segurança e incidentes (arts. 46 a 49)

- Medidas técnicas: [controles.md](controles.md).
- Incidente que possa gerar risco ou dano relevante: comunicar a ANPD e os titulares em
  **3 dias úteis** a partir do conhecimento, e guardar o registro do incidente por **5 anos**,
  mesmo sem comunicação ([Resolução CD/ANPD nº 15/2024](https://klalaw.com.br/anpd-aprova-regulamento-comunicacao-incidente-seguranca/)).
  Passo a passo em [resposta-a-incidentes.md](resposta-a-incidentes.md).
- Encarregado (DPO): exigido da controladora, com as regras da Resolução CD/ANPD nº 18/2024;
  agentes de pequeno porte têm regime simplificado (Resolução CD/ANPD nº 2/2022).

## Modelo de RIPD (art. 38) para a empresa preencher

1. **Descrição:** uso do Inspetor para ler, classificar e responder e-mails de `<caixas>`;
   integrações com `<CRMs>`.
2. **Dados e titulares:** clientes, interessados, fornecedores; dados de contato, documentos e
   valores que chegam por e-mail; possíveis dados sensíveis.
3. **Necessidade e proporcionalidade:** o servidor não guarda dados; dados ficam nos navegadores
   da equipe, com cofre; retenção de `<N>` dias.
4. **Riscos:** acesso indevido ao computador; vazamento do código de acesso; phishing; erro de
   envio; servidor comprometido.
5. **Medidas:** cofre obrigatório na política interna, bloqueio automático de 15 min, listas de
   servidores permitidos, troca do código ao desligar pessoas, atualizações semanais, treinamento.
6. **Risco residual e aprovação:** `<encarregado>`, `<data>`.

## Para quem usa o Inspetor em outros segmentos

O mesmo raciocínio vale para quem vende pacotes de viagem, planos, produtos ou serviços: troque
“imóvel” por “produto” no inventário. Se o CRM guardar dados de saúde, financeiros ou de crianças,
o RIPD é obrigatório na prática e o cofre deve ser exigido.
