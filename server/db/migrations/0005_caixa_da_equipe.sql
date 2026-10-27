-- 0005 · Sprint 8: caixa da equipe (PRD-02, PRD-03), tema da empresa (PLT-16) e política do cofre (SEC-10).
--
--   * `caixas_compartilhadas`: uma conta de e-mail da empresa (ex.: contato@) usada por várias
--     pessoas. A senha fica em cifra de envelope, como as contas pessoais, mas amarrada à caixa e à
--     empresa (não a uma pessoa). Só quem está em `caixas_membros` abre a caixa.
--   * `conversas`: o que a equipe combinou sobre cada conversa (status, responsável, quem respondeu
--     e quem está respondendo agora). Os e-mails continuam no servidor de e-mail; a conversa é
--     identificada por um resumo SHA-256 do Message-ID da primeira mensagem (`chave`), sem guardar
--     assunto, remetente nem texto.
--   * `notas` e `notas_mencoes`: notas internas (nunca vão para o cliente) e as menções a colegas.
--   * `temas_empresa`: o tema escolhido pelo administrador vale para toda a equipe.
--   * `politicas_empresa` e `cofre_situacao`: o administrador pode exigir o cofre e um tempo máximo
--     de bloqueio; cada navegador informa se cumpre, para o relatório.

CREATE TABLE caixas_compartilhadas (
  id                     uuid PRIMARY KEY,
  empresa_id             uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  rotulo                 text NOT NULL CHECK (length(rotulo) BETWEEN 1 AND 120),
  nome_exibicao          text NOT NULL DEFAULT '' CHECK (length(nome_exibicao) <= 200),
  email                  citext NOT NULL,
  recebimento            jsonb NOT NULL,          -- { host, port, secure, user } (IMAP)
  envio                  jsonb NOT NULL,          -- { host, port, secure, user }
  aceitar_certificado_invalido boolean NOT NULL DEFAULT false,
  assinatura             jsonb,
  senha_cifrada          bytea NOT NULL,
  chave_dados_cifrada    bytea NOT NULL,
  chave_id               text NOT NULL,
  criado_por             uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em              timestamptz NOT NULL DEFAULT now(),
  atualizado_em          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX caixas_compartilhadas_empresa ON caixas_compartilhadas (empresa_id);

CREATE TABLE caixas_membros (
  caixa_id    uuid NOT NULL REFERENCES caixas_compartilhadas(id) ON DELETE CASCADE,
  usuario_id  uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  empresa_id  uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  PRIMARY KEY (caixa_id, usuario_id)
);
CREATE INDEX caixas_membros_usuario ON caixas_membros (usuario_id);

CREATE TABLE conversas (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id           uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  caixa_id             uuid NOT NULL REFERENCES caixas_compartilhadas(id) ON DELETE CASCADE,
  chave                text NOT NULL CHECK (chave ~ '^[0-9a-f]{64}$'),
  status               text NOT NULL DEFAULT 'novo' CHECK (status IN ('novo', 'andamento', 'resolvido')),
  status_em            timestamptz,
  status_por           uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  responsavel_id       uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  ultima_resposta_em   timestamptz,
  ultima_resposta_por  uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  respondendo_por      uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  respondendo_ate      timestamptz,
  criado_em            timestamptz NOT NULL DEFAULT now(),
  atualizado_em        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (caixa_id, chave)
);
CREATE INDEX conversas_caixa_atualizado ON conversas (caixa_id, atualizado_em DESC);

CREATE TABLE notas (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id   uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  conversa_id  uuid NOT NULL REFERENCES conversas(id) ON DELETE CASCADE,
  autor_id     uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  texto        text NOT NULL CHECK (length(texto) BETWEEN 1 AND 4000),
  criado_em    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notas_conversa ON notas (conversa_id, criado_em);

CREATE TABLE notas_mencoes (
  nota_id     uuid NOT NULL REFERENCES notas(id) ON DELETE CASCADE,
  usuario_id  uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  empresa_id  uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  lida_em     timestamptz,
  PRIMARY KEY (nota_id, usuario_id)
);
CREATE INDEX notas_mencoes_pendentes ON notas_mencoes (usuario_id) WHERE lida_em IS NULL;

CREATE TABLE temas_empresa (
  empresa_id      uuid PRIMARY KEY REFERENCES empresas(id) ON DELETE CASCADE,
  tema            jsonb NOT NULL,
  atualizado_por  uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  atualizado_em   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE politicas_empresa (
  empresa_id        uuid PRIMARY KEY REFERENCES empresas(id) ON DELETE CASCADE,
  exigir_cofre      boolean NOT NULL DEFAULT false,
  bloqueio_max_min  integer CHECK (bloqueio_max_min BETWEEN 1 AND 240),
  atualizado_por    uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  atualizado_em     timestamptz NOT NULL DEFAULT now()
);

-- Um registro por navegador de cada pessoa (o navegador gera o próprio id, sem dado pessoal).
CREATE TABLE cofre_situacao (
  usuario_id    uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  dispositivo   text NOT NULL CHECK (dispositivo ~ '^[A-Za-z0-9_-]{8,64}$'),
  empresa_id    uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  navegador     text NOT NULL DEFAULT '' CHECK (length(navegador) <= 60),
  cofre         boolean NOT NULL,
  bloqueio_min  integer CHECK (bloqueio_min BETWEEN 0 AND 1440),
  informado_em  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (usuario_id, dispositivo)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['caixas_compartilhadas', 'caixas_membros', 'conversas', 'notas',
                           'notas_mencoes', 'temas_empresa', 'politicas_empresa', 'cofre_situacao']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY empresa_da_sessao ON %I
      USING (empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid)
      WITH CHECK (empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid)$p$, t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO inspetor_app', t);
  END LOOP;
END $$;
