# 0013 · Cargos com permissões no servidor e senhas de e-mail com cifra de envelope

- Status: aceita (versão 0.19.0, Sprint 6: PLT-07 e PLT-08); detalha o ADR-0005 (cofre de senhas)
- Data: 2026-10-23

## Contexto

Com o login da equipe (0.13/0.14), cada pessoa entra com usuário e senha, mas todo mundo podia
tudo, e as senhas dos e-mails continuavam no navegador de cada um. A R1 pede cargos que limitem o
que cada pessoa faz, uma trilha de "quem viu e fez o quê" e as senhas no servidor, para o tempo
real (PLT-09) funcionar sem o navegador aberto.

## Decisão

**Cargos (PLT-07).** Quatro cargos fixos — administrador, gestor, corretor, auditor — e uma tabela
de permissões única em `src/shared/permissions.ts`, usada pelo servidor (decide) e pela tela (só
esconde). Cada rota da API de e-mail e de CRM tem a permissão que exige; o servidor confere antes
de qualquer coisa e registra a tentativa negada. Gestor cadastra e cuida só de corretores e
auditores; só administrador muda cargos, nunca o próprio. O cargo é lido do banco a cada pedido:
a mudança vale na hora.

**Trilha de auditoria.** A tabela `auditoria` (só inclusão para o papel do app) passa a receber
também e-mails abertos, enviados e organizados, consultas e cadastros no CRM, contas de e-mail
conectadas e tentativas negadas. Só metadados — quantidades, pasta, provedor —; nunca assunto,
texto, endereços ou anexos (LGPD, minimização). Consultar a trilha também fica registrado. A
sincronização de 3 em 3 minutos não é registrada (é rotina, sem conteúdo aberto).

**Senhas no servidor (PLT-08).** Tabela `contas_email` por pessoa, com RLS. A senha é cifrada com
uma chave de dados aleatória (AES-256-GCM), e a chave de dados com a chave mestra
(`APP_MASTER_KEY`, fora do banco): cifra de envelope. O contexto da cifra (`conta-email:<id>:<pessoa>`)
amarra a senha à conta e à dona. O navegador guarda só o id; nos pedidos manda `contaServidor` e o
servidor monta a conexão inteira com o que está no banco — assim uma sessão roubada não consegue
mandar a senha guardada para outro servidor. Mudar servidor, porta, usuário ou e-mail exige digitar
a senha de novo. A senha nunca volta ao navegador. Contas que estavam no navegador sobem sozinhas
na próxima abertura, e as contas aparecem em qualquer aparelho em que a pessoa entrar.

**Rotação.** Cada dado cifrado guarda o identificador da chave mestra (`chave_id`). Com a nova em
`APP_MASTER_KEY` e a antiga em `APP_MASTER_KEY_ANTERIOR`, o app abre os dois; `npm run
chaves:rotacionar` recifra só as chaves de dados (e o segundo fator) com a nova. Depois, a antiga
sai do `.env`.

## Consequências

- Sem login da equipe (Vercel, código de acesso), nada muda: as senhas seguem no navegador.
- Perder a `APP_MASTER_KEY` obriga a digitar de novo as senhas dos e-mails e refazer o segundo
  fator. Por isso a orientação de guardar uma cópia no cofre da empresa.
- Um KMS externo (Vault, KMS de nuvem) pode entrar no lugar da variável de ambiente sem mudar o
  formato: só a origem da chave mestra muda.
