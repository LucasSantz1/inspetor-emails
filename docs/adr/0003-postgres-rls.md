# 0003 · PostgreSQL com Row-Level Security

- Status: proposta (entra na R1, histórias PLT-05 a PLT-07)
- Data: 2026-10-16

## Contexto

Login da equipe, caixa compartilhada e histórico de remetentes exigem dados no servidor. O plano
hospedado e grandes empresas exigem isolamento forte entre empresas.

## Decisão

PostgreSQL como banco único. Toda tabela tem a coluna da empresa e política de Row-Level Security;
a aplicação define a empresa da sessão em cada conexão. Migrações versionadas e reversíveis.

## Consequências

- Um erro de filtro na aplicação não vaza dados de outra empresa.
- Teste automático de isolamento entra na CI.

## Detalhes (atualizado em 2026-10-17)

- Esquema inicial: `server/db/schema.sql` (22 tabelas, testado no PostgreSQL 16), explicado em
  `docs/banco-de-dados.md`.
- Biblioteca recomendada: Drizzle ORM, com migrações em SQL revisadas no pull request; confirmar no
  refinamento da R1.
- Conteúdo bruto das mensagens fica fora do banco, em arquivos cifrados; o banco guarda metadados.
