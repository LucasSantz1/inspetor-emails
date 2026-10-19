# Login da equipe

A partir da versão 0.13, cada pessoa pode entrar no Inspetor com **e-mail e senha próprios**, com
**segundo fator** opcional pelo celular. O administrador **convida** pessoas por link e **desativa**
quem sai da empresa, e o acesso cai na hora. É o primeiro passo da R1: os dados de quem entra
(pessoas, sessões, convites e trilha de auditoria) passam a ficar no PostgreSQL da empresa.

> Sem banco configurado, nada muda: o app segue no modo "código de acesso da equipe".

## O que muda para quem usa

| Antes (código de acesso)                      | Com o login da equipe                                                 |
| --------------------------------------------- | --------------------------------------------------------------------- |
| Um código igual para todos                    | E-mail e senha de cada pessoa; segundo fator opcional (recomendado)   |
| Para tirar alguém, troca-se o código de todos | O administrador desativa a pessoa e as sessões dela caem na hora      |
| Não se sabe quem fez o quê                    | Trilha de auditoria: entradas, erros de senha, convites, desativações |
| —                                             | A sessão termina após 8 horas sem uso e, no máximo, depois de 7 dias  |

Os e-mails, as contas e as análises continuam no navegador de cada pessoa (com o cofre, cifrados)
até as próximas histórias da R1 (senhas no servidor e tempo real, PLT-08 e PLT-09). Se outra
pessoa entrar no mesmo navegador, o app pede para apagar os dados da anterior antes de seguir.

## Como ligar (servidor próprio com Docker)

1. No `.env`, preencha:

   ```bash
   POSTGRES_PASSWORD=<frase longa: openssl rand -base64 24>
   DATABASE_URL=postgres://inspetor:<a mesma senha>@db:5432/inspetor
   APP_MASTER_KEY=<openssl rand -base64 32>
   ```

   Guarde uma cópia da `APP_MASTER_KEY` fora do servidor (cofre de senhas da empresa). Ela cifra
   o segundo fator: sem ela, todos precisam ativá-lo de novo.

2. Suba com o banco: `docker compose --profile equipe up -d`. O servidor aplica as migrações
   sozinho ao subir (`npm run db:migrate` faz o mesmo à mão).
3. Abra o site. Na tela **Primeiro acesso**, crie o administrador informando o
   `APP_ACCESS_CODE` do `.env` (só quem instalou o sabe).
4. Em **Equipe** (ícone de pessoas, embaixo à esquerda), gere um convite e mande o link para a
   pessoa por um canal de confiança. O link vale de 1 a 7 dias e serve uma vez.

O banco não publica porta para fora: só o app o acessa, pela rede interna do Docker.

## Segurança

- **Senha:** pelo menos 12 caracteres, recusa as mais comuns e as que contêm o nome ou o e-mail
  (OWASP ASVS 5.0 V6). Guardada com scrypt (N=2¹⁷), nunca em texto.
- **Segundo fator:** aplicativo autenticador (Google ou Microsoft Authenticator, Authy, 1Password,
  Bitwarden), padrão TOTP. Código usado não vale de novo. Oito códigos de recuperação de uso
  único para quem perde o celular. O segredo fica cifrado com a chave mestra (AES-256-GCM).
- **Sessão:** cookie `__Host-` com `HttpOnly`, `Secure` e `SameSite=Strict`: o JavaScript da
  página não lê o token e outro site não consegue usá-lo. No banco fica só o resumo SHA-256.
- **Força bruta:** 5 senhas erradas para o mesmo e-mail em 15 minutos bloqueiam o e-mail por 15
  minutos; 20 erros do mesmo IP bloqueiam o IP. A mensagem de erro não revela se o e-mail existe.
- **Convite:** o token vai depois do `#` do link, parte que o navegador não envia ao servidor nem
  aparece em registros de acesso. Pode ser restrito a um e-mail e cancelado a qualquer momento.
- **Isolamento:** toda consulta da empresa roda com Row-Level Security do PostgreSQL, num papel
  sem permissão de apagar ou alterar a trilha de auditoria.
- **Trocar a senha** encerra as sessões nos outros aparelhos.

## Perguntas frequentes

**Esqueci a senha.** Peça ao administrador para desativar o acesso antigo e mandar um convite novo
(redefinição por e-mail entra numa próxima versão).

**Perdi o celular do segundo fator.** Entre com um dos códigos de recuperação e ative o segundo
fator de novo em **Minha conta**.

**Funciona na Vercel?** O login da equipe é para o servidor próprio (ele precisa do PostgreSQL da
empresa). Na Vercel, o app segue no modo código de acesso.

**O usuário do banco não é superusuário.** Crie antes as extensões `pgcrypto` e `citext` no banco
(`CREATE EXTENSION`) e dê ao usuário a permissão de criar papéis (`CREATEROLE`). No Docker do
projeto isso já vem pronto.
