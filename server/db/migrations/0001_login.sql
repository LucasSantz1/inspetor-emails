-- 0001 · Login da equipe (PLT-05, PLT-06): empresas, pessoas, sessões, convites e auditoria.
--
-- Regras:
--   * O app conecta como dono das tabelas, mas toda consulta de dados da empresa roda com
--     `SET LOCAL ROLE inspetor_app` e `SET LOCAL app.empresa_id`: a Row-Level Security só
--     deixa ver as linhas da empresa da sessão, mesmo que o código esqueça um filtro.
--   * Login e leitura da sessão (antes de saber a empresa) rodam como dono, em funções
--     pequenas do módulo `server/auth`.
--   * Segredos nunca em texto: senha com scrypt, segundo fator cifrado com a chave mestra,
--     sessões e convites guardados só pelo resumo SHA-256 do token.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inspetor_app') THEN
    CREATE ROLE inspetor_app NOLOGIN;
  END IF;
END
$$;
-- O usuário do app (dono das tabelas) precisa poder assumir o papel restrito (SET ROLE).
GRANT inspetor_app TO CURRENT_USER;

CREATE TABLE empresas (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome       text NOT NULL CHECK (length(nome) BETWEEN 1 AND 120),
  criado_em  timestamptz NOT NULL DEFAULT now()
);

CREATE TYPE cargo AS ENUM ('admin', 'gestor', 'corretor', 'auditor');

CREATE TABLE usuarios (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id       uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nome             text NOT NULL CHECK (length(nome) BETWEEN 1 AND 120),
  email            citext NOT NULL,
  senha_hash       text NOT NULL,
  totp_cifrado     bytea,            -- segundo fator ativo (segredo cifrado)
  totp_pendente    bytea,            -- segredo gerado, aguardando confirmação
  totp_ultimo_passo bigint NOT NULL DEFAULT -1,  -- último código aceito (não vale de novo)
  codigos_recuperacao text[] NOT NULL DEFAULT '{}',  -- resumos SHA-256, uso único
  cargo            cargo NOT NULL DEFAULT 'corretor',
  ativo            boolean NOT NULL DEFAULT true,
  senha_trocada_em timestamptz NOT NULL DEFAULT now(),
  criado_em        timestamptz NOT NULL DEFAULT now(),
  ultimo_acesso    timestamptz
);
-- Instalação de uma empresa por servidor: o e-mail identifica a pessoa no login.
CREATE UNIQUE INDEX usuarios_email ON usuarios (email);
CREATE INDEX usuarios_empresa ON usuarios (empresa_id);

CREATE TABLE sessoes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id  uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  usuario_id  uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  token_hash  bytea NOT NULL UNIQUE,
  criada_em   timestamptz NOT NULL DEFAULT now(),
  ultimo_uso  timestamptz NOT NULL DEFAULT now(),
  expira_em   timestamptz NOT NULL,
  ip          text
);
CREATE INDEX sessoes_usuario ON sessoes (usuario_id);

CREATE TABLE convites (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id   uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  email        citext,                    -- opcional: o convite só vale para este e-mail
  cargo        cargo NOT NULL DEFAULT 'corretor',
  token_hash   bytea NOT NULL UNIQUE,
  criado_por   uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em    timestamptz NOT NULL DEFAULT now(),
  expira_em    timestamptz NOT NULL,
  usado_em     timestamptz,
  usado_por    uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  revogado_em  timestamptz
);
CREATE INDEX convites_empresa ON convites (empresa_id, criado_em DESC);

-- Só inclusão: o papel do app não pode alterar nem apagar a trilha.
CREATE TABLE auditoria (
  id          bigserial PRIMARY KEY,
  empresa_id  uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  usuario_id  uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  acao        text NOT NULL,
  alvo        text,
  detalhes    jsonb NOT NULL DEFAULT '{}',
  ip          text,
  criado_em   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auditoria_empresa_data ON auditoria (empresa_id, criado_em DESC);

-- ---------- Row-Level Security ----------
ALTER TABLE empresas  ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuarios  ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessoes   ENABLE ROW LEVEL SECURITY;
ALTER TABLE convites  ENABLE ROW LEVEL SECURITY;
ALTER TABLE auditoria ENABLE ROW LEVEL SECURITY;

CREATE POLICY empresa_da_sessao ON empresas
  USING (id = nullif(current_setting('app.empresa_id', true), '')::uuid);
CREATE POLICY empresa_da_sessao ON usuarios
  USING (empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid)
  WITH CHECK (empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid);
CREATE POLICY empresa_da_sessao ON sessoes
  USING (empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid)
  WITH CHECK (empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid);
CREATE POLICY empresa_da_sessao ON convites
  USING (empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid)
  WITH CHECK (empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid);
CREATE POLICY empresa_da_sessao ON auditoria
  USING (empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid)
  WITH CHECK (empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid);

GRANT USAGE ON SCHEMA public TO inspetor_app;
GRANT SELECT ON empresas TO inspetor_app;
GRANT SELECT, INSERT, UPDATE ON usuarios, convites TO inspetor_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON sessoes TO inspetor_app;
GRANT SELECT, INSERT ON auditoria TO inspetor_app;
GRANT USAGE ON SEQUENCE auditoria_id_seq TO inspetor_app;
