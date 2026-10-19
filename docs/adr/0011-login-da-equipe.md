# 0011 · Login da equipe no PostgreSQL, sem ORM e sem dependências nativas

- Status: aceita (versão 0.13.0, Sprint 5: PLT-05 e PLT-06; antecipa a SEC-08)
- Data: 2026-10-19

## Contexto

A R1 começa pelo login individual. O ADR-0003 escolheu PostgreSQL com Row-Level Security e
deixou a biblioteca de acesso para o refinamento. A imagem Docker instala dependências com
`--ignore-scripts` (cadeia de suprimentos), o que exclui módulos nativos.

## Decisão

- **Acesso ao banco:** driver `pg` com SQL escrito à mão e parametrizado, atrás de uma interface
  pequena (`server/db/db.ts`). Migrações em SQL puro, numeradas, aplicadas ao subir.
- **Isolamento:** o app conecta como dono das tabelas; consultas da empresa rodam com
  `SET LOCAL ROLE inspetor_app` e `app.empresa_id`. Só o login e a leitura da sessão rodam como
  dono, em funções pequenas do módulo `server/auth`.
- **Senhas:** scrypt do `node:crypto` (N=2¹⁷, r=8, p=1), parâmetros da OWASP para quem não usa
  Argon2id; o formato guarda os parâmetros para endurecer sem invalidar senhas.
- **Segundo fator:** TOTP implementado com `node:crypto` (RFC 6238), segredo cifrado com a chave
  mestra `APP_MASTER_KEY`, códigos de recuperação guardados por resumo.
- **Sessão:** token aleatório em cookie `__Host-` (`HttpOnly`, `Secure`, `SameSite=Strict`),
  resumo SHA-256 no banco, inatividade de 8 h e máximo de 7 dias.
- **Testes:** PGlite (PostgreSQL compilado para WebAssembly) roda as mesmas migrações nos testes,
  com RLS de verdade; conferido também num PostgreSQL 16 com usuário sem superpoderes.

## Consequências

- Nenhuma dependência nativa: a imagem continua com `--ignore-scripts`.
- SQL visível na revisão do pull request; sem camada mágica entre o código e o banco.
- Uma empresa por servidor (o e-mail é único na instalação). O plano hospedado (PLT-13, R4) muda
  essa unicidade para `(empresa, e-mail)`.
- O bloqueio por tentativas fica na memória do processo até a SEC-09 (Redis).

## Alternativas consideradas

- **Drizzle ORM / Kysely:** tipagem melhor, mas mais uma camada e mais dependências; reavaliar
  quando o número de tabelas crescer (PLT-08 em diante).
- **Argon2id (pacote `argon2`):** precisa de módulo nativo e scripts de instalação.
- **Sessão em JWT:** não dá para revogar na hora sem lista de bloqueio; o requisito de desativar
  e derrubar sessões imediatamente pede sessão no banco.
