-- 0003 · Sprint 6: cargos com permissões (PLT-07) e senhas de e-mail no servidor (PLT-08).
--
--   * Contas de e-mail de cada pessoa ficam no servidor, com a senha em cifra de envelope:
--     a senha é cifrada com uma chave de dados própria (AES-256-GCM) e essa chave é cifrada com a
--     chave mestra (APP_MASTER_KEY), que fica fora do banco. `chave_id` diz qual mestra foi usada,
--     para a rotação (npm run chaves:rotacionar) recifrar só as chaves de dados.
--   * Cada conta é de uma pessoa: as consultas filtram por `usuario_id` além da empresa (RLS).
--   * A trilha de auditoria ganha índice por pessoa, para a tela de consulta.

CREATE TABLE contas_email (
  id                     uuid PRIMARY KEY,
  empresa_id             uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  usuario_id             uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  rotulo                 text NOT NULL CHECK (length(rotulo) BETWEEN 1 AND 120),
  nome_exibicao          text NOT NULL DEFAULT '' CHECK (length(nome_exibicao) <= 200),
  email                  citext NOT NULL,
  protocolo              text NOT NULL DEFAULT 'imap' CHECK (protocolo IN ('imap', 'pop3')),
  recebimento            jsonb NOT NULL,          -- { host, port, secure, user }
  envio                  jsonb NOT NULL,          -- { host, port, secure, user }
  aceitar_certificado_invalido boolean NOT NULL DEFAULT false,
  assinatura             jsonb,                   -- { text, withLogo }
  senha_cifrada          bytea NOT NULL,
  chave_dados_cifrada    bytea NOT NULL,
  chave_id               text NOT NULL,
  criado_em              timestamptz NOT NULL DEFAULT now(),
  atualizado_em          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contas_email_dono ON contas_email (empresa_id, usuario_id);

ALTER TABLE contas_email ENABLE ROW LEVEL SECURITY;
CREATE POLICY empresa_da_sessao ON contas_email
  USING (empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid)
  WITH CHECK (empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON contas_email TO inspetor_app;

CREATE INDEX auditoria_usuario_data ON auditoria (empresa_id, usuario_id, criado_em DESC);
