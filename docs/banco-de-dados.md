# Banco de dados

Como o Inspetor de E-mails passa a usar um banco de dados, o que muda para a equipe e como instalar.
O esquema inicial está em [`server/db/schema.sql`](../server/db/schema.sql) e foi testado no
PostgreSQL 16. A decisão está registrada no [ADR-0003](adr/0003-postgres-rls.md).

## Hoje e depois

|                                                                | Hoje (até a R0)                         | Com banco (a partir da R1)                              |
| -------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------- |
| Onde ficam mensagens e análises                                | No navegador de cada pessoa (IndexedDB) | No servidor da empresa (PostgreSQL + arquivos cifrados) |
| Senha da conta de e-mail                                       | Cifrada no navegador                    | Cifrada no servidor (cofre, ADR-0005)                   |
| Login                                                          | Só o código de acesso da equipe         | Cada pessoa com login próprio (pronto na 0.13) e cargo  |
| Trocar de computador                                           | Começa do zero                          | Abre tudo igual em qualquer aparelho                    |
| Caixa compartilhada, leads, painel do gestor, e-mail marketing | Impossível                              | Possível: todos leem os mesmos dados                    |
| Tempo real                                                     | Só com o app aberto, a cada 3 minutos   | O worker recebe na hora, mesmo com o app fechado        |

O banco é o que transforma o Inspetor de ferramenta pessoal em sistema da equipe. Quase todas as
funcionalidades das releases R1 a R4 dependem dele.

## O que vai para onde

| Dado                                                           | Onde fica                                              | Por quê                                                           |
| -------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------- |
| Empresas, usuários, cargos, sessões                            | PostgreSQL                                             | Dados pequenos, consultados o tempo todo                          |
| Contas de e-mail (servidor, protocolo IMAP/POP3)               | PostgreSQL, senha cifrada                              | O worker precisa delas para o tempo real                          |
| Metadados das mensagens (remetente, assunto, data, marcadores) | PostgreSQL                                             | Lista, busca, conversas e painéis                                 |
| Conteúdo bruto das mensagens e anexos                          | Arquivos cifrados (pasta no servidor ou S3 compatível) | É o que mais ocupa espaço; não pesa no banco nem no backup diário |
| Análise de risco                                               | PostgreSQL (`analises`)                                | Pronta na hora de abrir; refeita quando as regras mudam           |
| Histórico de remetentes, notas, leads                          | PostgreSQL                                             | Base do selo de confiança, da caixa da equipe e do painel         |
| Contatos, listas, campanhas, créditos de disparo               | PostgreSQL                                             | E-mail marketing (épico E8)                                       |
| Trilha de auditoria                                            | PostgreSQL, só inclusão                                | Prova de quem fez o quê, exigida por grandes empresas             |
| Tema da empresa (logo, cores)                                  | PostgreSQL (`temas`)                                   | O administrador define uma vez e vale para toda a equipe          |
| Fila de tarefas e limite de pedidos                            | Redis                                                  | Dados de curta duração, não precisam de backup                    |

## Modelo de dados (resumo)

```mermaid
erDiagram
  empresas ||--o{ usuarios : tem
  empresas ||--o{ contas_email : tem
  contas_email ||--o{ pastas : tem
  pastas ||--o{ mensagens : guarda
  mensagens ||--o| analises : "tem análise"
  conversas ||--o{ mensagens : agrupa
  conversas ||--o{ notas : tem
  usuarios ||--o{ conversas : "é responsável"
  conversas ||--o| leads : "vira lead"
  leads ||--o| contatos : "vira contato"
  contatos }o--o{ listas : "está em"
  listas ||--o{ campanhas : recebe
  campanhas ||--o{ envios : gera
  empresas ||--o{ creditos_movimentos : "saldo de disparos"
  empresas ||--o{ auditoria : registra
```

São 23 tabelas no rascunho (a 23ª, `integracoes_crm`, guarda as conexões com CRM da empresa, com as chaves no cofre).

Já criadas até a 0.22.0 (migrações em `server/db/migrations`): `empresas`, `usuarios`, `sessoes`,
`auditoria`, `contas_email`, `tentativas`, `integracoes_crm` e, da Sprint 8,
`caixas_compartilhadas`, `caixas_membros`, `conversas`, `notas`, `notas_mencoes`, `temas_empresa`,
`politicas_empresa` e `cofre_situacao` ([ADR-0015](adr/0015-caixa-da-equipe-tema-e-politica.md)). A
`conversas` de hoje guarda só o atendimento (status, responsável, quem respondeu), identificada pelo
SHA-256 do Message-ID; as mensagens continuam no servidor de e-mail e no navegador. As ligações que fazem as funcionalidades conversarem:

- **mensagem → conversa → lead → contato → campanha:** o lead que chegou pelo ZAP vira contato do
  e-mail marketing (com a base legal registrada), e o painel mostra quanto aquela campanha trouxe.
- **mensagem → remetente:** cada e-mail novo atualiza o histórico, que alimenta "primeira vez que
  escreve" e o selo de confiança.
- **mensagem → feedback do detector:** o botão "isto é golpe" vira caso no conjunto rotulado e melhora a
  precisão medida.

## Como o app fala com o banco

1. **Conexão:** variável `DATABASE_URL` (por exemplo
   `postgres://inspetor:SENHA@db:5432/inspetor`), com um conjunto de conexões reaproveitadas (pool).
2. **Biblioteca:** driver `pg` com SQL parametrizado escrito à mão, atrás de `server/db/db.ts`
   (decidido no [ADR-0011](adr/0011-login-da-equipe.md); Drizzle ou Kysely podem entrar quando o
   número de tabelas crescer). Nos testes, o PGlite roda as mesmas migrações.
3. **Migrações:** versionadas no repositório (`server/db/migrations/0001_login.sql` em diante),
   aplicadas pelo servidor ao subir ou por `npm run db:migrate`. A primeira (0.13) cria empresas,
   pessoas, sessões e auditoria; a `0002` (0.14) troca o e-mail pelo usuário no login e tira os
   convites — guia em [login-da-equipe.md](login-da-equipe.md).
4. **Empresa da sessão:** cada pedido abre uma transação e executa `SET LOCAL ROLE inspetor_app`
   e `SET LOCAL app.empresa_id = '<id da empresa do usuário>'`. A Row-Level Security do PostgreSQL só
   deixa ver as linhas daquela empresa, mesmo que o código esqueça um filtro.
5. **Mesmo contrato no navegador:** o front-end já usa interfaces de armazenamento
   (`FolderRepository`, `AccountRepository` em `src/storage/types.ts`). Hoje a implementação é o
   IndexedDB; com o banco, entra uma implementação que chama a API do servidor. As telas não mudam.

Exemplo de como fica uma consulta no servidor (ilustrativo):

```ts
await db.transaction(async (tx) => {
  await tx.execute(sql`SET LOCAL app.empresa_id = ${usuario.empresaId}`);
  return tx
    .select()
    .from(mensagens)
    .where(eq(mensagens.pastaId, pastaId))
    .orderBy(desc(mensagens.recebidaEm))
    .limit(50);
});
```

## Instalar com Docker

O `docker-compose.yml` já traz o PostgreSQL e o Redis comentados. Na R1:

1. Descomente os serviços `db` e `redis` e os volumes `db_data` e `redis_data`.
2. No `.env`, defina `POSTGRES_PASSWORD` (frase longa) e
   `DATABASE_URL=postgres://inspetor:${POSTGRES_PASSWORD}@db:5432/inspetor`.
3. `docker compose up -d`. O banco **não** publica porta para fora: só o app o acessa, pela rede interna
   do Docker.

Para olhar o banco na mão: `docker compose exec db psql -U inspetor inspetor`.

## Segurança

- **Dois usuários no banco:** um dono, usado só pelas migrações, e um do app, sem permissão para mudar
  tabelas nem para apagar a auditoria (`REVOKE UPDATE, DELETE ON auditoria FROM app`).
- **Isolamento por empresa:** Row-Level Security em toda tabela com `empresa_id`, com teste automático
  de vazamento na CI.
- **Cifra:** senhas de e-mail com cifra de envelope; conteúdo bruto em arquivos cifrados; disco do
  servidor cifrado como recomendação.
- **Dinheiro em centavos inteiros** e saldo de créditos calculado pela soma dos movimentos, nunca
  editado direto.

## Backup e restauração

| O quê                  | Como                                                 | Frequência                   |
| ---------------------- | ---------------------------------------------------- | ---------------------------- |
| Banco                  | `pg_dump` cifrado, guardado fora do servidor         | Diário, 30 dias de histórico |
| Arquivos das mensagens | Cópia incremental cifrada (restic ou o próprio S3)   | Diário                       |
| Teste de restauração   | Restaurar num servidor de teste e conferir contagens | Mensal, automático (OPS-02)  |

Meta: perder no máximo 24 horas de dados e voltar em até 4 horas. Para grandes empresas, a R4 adiciona
réplica do banco e cópia contínua do log (perda de minutos).

Comandos básicos:

```bash
# backup
docker compose exec -T db pg_dump -U inspetor -Fc inspetor > backup-$(date +%F).dump
# restauração num banco vazio
docker compose exec -T db pg_restore -U inspetor -d inspetor --clean < backup-AAAA-MM-DD.dump
```

## Quanto espaço reservar

Exemplo para dimensionar (troque pelos seus números): 10 pessoas recebendo 200 e-mails por dia cada, com
média de 75 KB por mensagem, dão cerca de 150 MB por dia, ou 55 GB por ano, quase tudo em anexos. O banco
em si fica pequeno (poucos GB); quem cresce é a pasta de arquivos.

Por isso:

- comece com 80 GB de disco se for guardar mais de um ano, ou use armazenamento S3 compatível;
- defina um prazo de retenção (por exemplo, apagar anexos de golpes depois de 90 dias), que também é
  exigência da LGPD.

## Migração do navegador para o servidor

1. A pessoa entra com o login novo.
2. O app oferece "Enviar meus dados para o servidor": pastas, análises e contas vão para o banco, com
   conferência de contagem.
3. Depois disso, o navegador vira só cache. Por 30 dias dá para voltar atrás.
4. Quem não quiser continua no modo local, que segue existindo no plano Comunidade.

## Próximos passos

| História | O que entrega                               |
| -------- | ------------------------------------------- |
| PLT-05   | Login e banco: migrações, usuários, sessões |
| PLT-07   | Cargos e trilha de auditoria                |
| PLT-08   | Cofre de senhas                             |
| PLT-10   | Fila no Redis e análise em segundo plano    |
| MKT-01   | Contatos e listas com base legal da LGPD    |
