# Login da equipe

Entrar no Inspetor é como entrar num webmail: **usuário e senha**. Quem quiser liga a
**verificação em duas etapas** (um código do celular além da senha). O administrador cadastra
cada pessoa, passa um usuário e uma senha temporária, e **desativa** quem sai da empresa, com o
acesso caindo na hora.

> Sem banco configurado, nada muda: o app segue no modo "código de acesso da equipe".

## Para quem usa

1. Receba do administrador o endereço do site, o seu **usuário** e uma **senha temporária**.
2. Entre com eles. Na primeira vez, o app pede para você **criar a sua senha** (pelo menos 12
   caracteres; dica: três ou quatro palavras que só você junta). A temporária deixa de valer.
3. Opcional: em **Configurações → Minha conta** (engrenagem, embaixo à esquerda), ligue a **verificação em
   duas etapas**. Leia o QR Code com um aplicativo autenticador (Google ou Microsoft
   Authenticator, Authy) e guarde os oito códigos de recuperação.

**Esqueci a senha.** Fale com o administrador: ele gera uma nova senha temporária e você cria a
sua de novo no próximo acesso.

**Perdi o celular.** Entre com um dos códigos de recuperação. Sem eles, o administrador desliga a
verificação em duas etapas da sua conta e você liga de novo.

## Para o administrador

Em **Configurações → Equipe** (engrenagem, embaixo à esquerda):

- **Adicionar pessoa:** nome, usuário (o app sugere, ex.: `ana.souza`) e cargo. Aparecem o
  usuário e a senha temporária, uma vez só, com o botão **Copiar**. Passe por um canal de
  confiança (pessoalmente, WhatsApp da empresa).
- No menu **⋯** de cada pessoa: **Gerar nova senha** (esqueceu a senha; as sessões dela caem),
  **Desligar duas etapas** (perdeu o celular) e **Desativar** / **Reativar**.
- A lista mostra quem ainda não fez o primeiro acesso, quem usa duas etapas e o último acesso.

| Antes (código de acesso)                      | Com o login da equipe                                                  |
| --------------------------------------------- | ---------------------------------------------------------------------- |
| Um código igual para todos                    | Usuário e senha de cada pessoa; duas etapas opcional                   |
| Para tirar alguém, troca-se o código de todos | O administrador desativa a pessoa e as sessões dela caem na hora       |
| Não se sabe quem fez o quê                    | Trilha de auditoria: entradas, erros de senha, cadastros, desativações |
| —                                             | A sessão termina após 8 horas sem uso e, no máximo, depois de 7 dias   |

Os e-mails e as análises continuam no navegador de cada pessoa (com o cofre, cifrados); as contas
de e-mail e as senhas ficam no servidor (veja abaixo). Se outra pessoa entrar no mesmo navegador, o
app pede para apagar os dados da anterior antes de seguir.

## E-mail novo na hora

Com o login da equipe, o servidor fica ouvindo a **Caixa de Entrada** de cada conta (IMAP IDLE) enquanto
a pessoa está com o app aberto, e avisa a tela quando chega e-mail: a pasta se atualiza sozinha e o
cabeçalho mostra **ao vivo**. O aviso não leva assunto, remetente nem texto; a tela busca o resto
como sempre. Se a conexão cair, o servidor reconecta sozinho (o cabeçalho mostra "reconectando…") e,
de qualquer jeito, a pasta aberta se atualiza a cada 3 minutos. Contas POP3 seguem só com a
atualização periódica.

## CRM da empresa

O administrador (ou o gestor) conecta o CRM uma vez, em **Configurações → Integrações**, e a equipe
toda usa sem ver as chaves. Quem quiser ainda conecta um CRM só para si, neste navegador. Detalhes em [integracoes-crm.md](integracoes-crm.md#crm-da-empresa-com-o-login-da-equipe).

## Cargos

Cada pessoa tem um cargo. O servidor confere o cargo em cada pedido; a tela só esconde o que a
pessoa não pode usar.

| Cargo         | Para quem                   | O que pode                                                                                                           |
| ------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Administrador | dono, TI                    | Tudo, inclusive mudar cargos, o CRM e as caixas da empresa, o tema e a política do cofre                             |
| Gestor        | quem coordena a equipe      | E-mail e CRM (inclusive o da empresa); caixas da equipe; cuida de corretores e auditores; trilha; relatório do cofre |
| Corretor      | quem atende os clientes     | E-mail e CRM do dia a dia; atende a caixa da equipe (status, responsável, notas)                                     |
| Auditor       | conferência, jurídico, LGPD | Só consulta: lê e-mails, notas e a trilha; não envia, não move, não grava no CRM                                     |

Caixa da equipe (contato@), notas internas, tema da empresa e política do cofre:
[caixa-da-equipe.md](caixa-da-equipe.md).

Para mudar o cargo de alguém: **Configurações → Equipe →** menu **⋯** da pessoa **→ Mudar cargo**
(só administrador). Vale na hora.

## Trilha de auditoria

Em **Configurações → Trilha de auditoria** (administrador, gestor e auditor): quem entrou, errou a
senha, abriu e enviou e-mails, organizou mensagens, consultou ou cadastrou clientes no CRM,
conectou contas, mudou cargos e tentou algo que o cargo não permite. Filtros por tipo e pessoa e
exportação em planilha (CSV). A trilha guarda só metadados — nunca assunto, texto, endereços ou
anexos — e não pode ser apagada pelo app. Quem consulta a trilha também fica registrado.

## Senhas dos e-mails no servidor

Com o login da equipe, as contas de e-mail de cada pessoa ficam no servidor e a senha é guardada
com **cifra de envelope**: uma chave própria para cada senha, cifrada pela chave mestra
(`APP_MASTER_KEY`), que fica fora do banco. O navegador guarda só uma referência; a senha nunca
volta para ele. Na prática:

- quem já tinha contas conectadas não precisa fazer nada: na próxima abertura, as senhas sobem
  sozinhas e somem do navegador;
- entrando em outro computador, as contas já aparecem;
- para mudar o servidor ou o usuário de uma conta, é preciso digitar a senha do e-mail de novo.

As chaves do CRM da empresa usam a mesma cifra e entram na mesma rotação.

**Trocar a chave mestra (rotação):**

1. Gere a nova: `openssl rand -base64 32`.
2. No `.env`: a nova em `APP_MASTER_KEY` e a antiga em `APP_MASTER_KEY_ANTERIOR`.
3. Reinicie e rode `docker compose exec app npm run chaves:rotacionar`.
4. Confira o acesso, apague `APP_MASTER_KEY_ANTERIOR` e guarde a nova no cofre da empresa.

## Como ligar (servidor próprio com Docker)

1. No `.env`, preencha:

   ```bash
   POSTGRES_PASSWORD=<frase longa: openssl rand -base64 24>
   DATABASE_URL=postgres://inspetor:<a mesma senha>@db:5432/inspetor
   APP_MASTER_KEY=<openssl rand -base64 32>
   ```

   Guarde uma cópia da `APP_MASTER_KEY` fora do servidor (cofre de senhas da empresa). Ela cifra
   a verificação em duas etapas: sem ela, todos precisam ligá-la de novo.

2. Suba com o banco: `docker compose --profile equipe up -d`. O servidor aplica as migrações
   sozinho ao subir (`npm run db:migrate` faz o mesmo à mão).
3. Abra o site. Na tela **Configurar o Inspetor** (só aparece uma vez), crie o administrador
   informando o `APP_ACCESS_CODE` do `.env`: prova que é quem instalou.
4. Cadastre a equipe em **Configurações → Equipe**.

O banco não publica porta para fora: só o app o acessa, pela rede interna do Docker.

**Atualizando da 0.13:** quem já tinha acesso entra com o **e-mail** no campo "Usuário" e a mesma
senha de antes. Os convites por link deixam de existir (a migração `0002_acesso_simples` os
apaga).

## Segurança

- **Senha:** pelo menos 12 caracteres, recusa as mais comuns e as que contêm o usuário, o nome ou
  o e-mail (OWASP ASVS 5.0 V6). Guardada com scrypt (N=2¹⁷), nunca em texto.
- **Senha temporária:** 12 caracteres sorteados (≈59 bits), sem letras que se confundem
  (`abcd-efgh-jkmn`). Enquanto a pessoa não cria a dela, a sessão só serve para isso: e-mail, CRM,
  equipe e duas etapas respondem `403 TROCAR_SENHA`. Não vai para a trilha de auditoria.
- **Verificação em duas etapas:** aplicativo autenticador, padrão TOTP. Código usado não vale de
  novo. Oito códigos de recuperação de uso único. O segredo fica cifrado com a chave mestra
  (AES-256-GCM).
- **Sessão:** cookie `__Host-` com `HttpOnly`, `Secure` e `SameSite=Strict`: o JavaScript da
  página não lê o token e outro site não consegue usá-lo. No banco fica só o resumo SHA-256.
- **Força bruta:** 5 senhas erradas para o mesmo usuário em 15 minutos bloqueiam o usuário por
  15 minutos; 20 erros do mesmo IP bloqueiam o IP. A mensagem de erro não revela se o usuário
  existe. O contador fica no banco (ou no Redis, com `REDIS_URL`): errar em réplicas diferentes soma
  do mesmo jeito, e o banco guarda só um resumo (SHA-256) do usuário e do IP.
- **Isolamento:** toda consulta da empresa roda com Row-Level Security do PostgreSQL, num papel
  sem permissão de apagar ou alterar a trilha de auditoria.
- **Trocar a senha** encerra as sessões nos outros aparelhos; **gerar nova senha** (administrador)
  encerra todas as sessões da pessoa.

## Perguntas frequentes

**Não aparece "Equipe" nem "Trilha de auditoria" ativas (aparecem como "desligado").** O servidor está
no modo código de acesso: falta o banco. Abra `/api/health` e veja o campo `login`:
`sem-banco` = falta `DATABASE_URL` (no `.env`, ou no `.env.local` para o `npm run dev`);
`banco-indisponivel` = a variável existe, mas o PostgreSQL não respondeu (a própria tela de
configurações mostra o erro). Com o banco ligado, a tela **Configurar o Inspetor** aparece para criar o
administrador.

**Funciona na Vercel?** O login da equipe é para o servidor próprio (ele precisa do PostgreSQL da
empresa). Na Vercel, o app segue no modo código de acesso.

**O usuário do banco não é superusuário.** Crie antes as extensões `pgcrypto` e `citext` no banco
(`CREATE EXTENSION`) e dê ao usuário a permissão de criar papéis (`CREATEROLE`). No Docker do
projeto isso já vem pronto.
