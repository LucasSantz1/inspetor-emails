-- 0004 · Sprint 7: limite de tentativas entre réplicas (SEC-09) e CRM da empresa (INT-05).
--
--   * `tentativas`: falhas de senha e de código de acesso, contadas no banco para que todas as
--     réplicas vejam o mesmo bloqueio. A chave é um resumo SHA-256 (nunca o IP nem o usuário).
--     É da instalação, não de uma empresa: só o dono das tabelas lê e escreve (sem RLS, sem acesso
--     para o papel do app).
--   * `integracoes_crm`: o administrador configura o CRM uma vez e a equipe toda usa. Chaves e tokens
--     em cifra de envelope, como as senhas de e-mail (chave de dados própria, cifrada pela chave
--     mestra APP_MASTER_KEY, que fica fora do banco). `chaves` lista quais segredos estão
--     preenchidos, para a tela mostrar "salvo" sem o valor.

CREATE TABLE tentativas (
  chave          text PRIMARY KEY CHECK (length(chave) <= 64),
  contagem       integer NOT NULL DEFAULT 0,
  inicio         timestamptz NOT NULL,
  bloqueado_ate  timestamptz
);
CREATE INDEX tentativas_inicio ON tentativas (inicio);
REVOKE ALL ON tentativas FROM PUBLIC;

CREATE TABLE integracoes_crm (
  id                   uuid PRIMARY KEY,
  empresa_id           uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  provedor             text NOT NULL CHECK (provedor ~ '^[a-z0-9-]{1,40}$'),
  rotulo               text NOT NULL CHECK (length(rotulo) BETWEEN 1 AND 120),
  configuracao         jsonb NOT NULL DEFAULT '{}',
  chaves               text[] NOT NULL DEFAULT '{}',
  segredos_cifrados    bytea,
  chave_dados_cifrada  bytea,
  chave_id             text,
  criado_por           uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em            timestamptz NOT NULL DEFAULT now(),
  atualizado_em        timestamptz NOT NULL DEFAULT now(),
  CHECK ((segredos_cifrados IS NULL) = (chave_dados_cifrada IS NULL)
         AND (segredos_cifrados IS NULL) = (chave_id IS NULL))
);
CREATE INDEX integracoes_crm_empresa ON integracoes_crm (empresa_id);

ALTER TABLE integracoes_crm ENABLE ROW LEVEL SECURITY;
CREATE POLICY empresa_da_sessao ON integracoes_crm
  USING (empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid)
  WITH CHECK (empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON integracoes_crm TO inspetor_app;
