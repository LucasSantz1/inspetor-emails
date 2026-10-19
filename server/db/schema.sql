-- =====================================================================================
-- Inspetor de E-mails · esquema inicial do PostgreSQL (RASCUNHO para a release R1)
--
-- Ainda não é executado pelo app: serve de base para o refinamento das histórias PLT-05 a
-- PLT-10 e do épico E8 (e-mail marketing). Guia completo: docs/banco-de-dados.md.
--
-- Regras do esquema:
--   * Toda tabela de dados de cliente tem `empresa_id` e política de Row-Level Security (RLS):
--     o app executa `SET LOCAL app.empresa_id = '<uuid>'` em cada transação.
--   * Senhas de e-mail nunca ficam em texto: só cifradas (cifra de envelope, ADR-0005).
--   * O conteúdo bruto das mensagens fica no armazenamento de arquivos (cifrado); aqui só
--     metadados e a referência (`bruto_ref`).
--   * Valores em dinheiro em centavos (inteiros), nunca em ponto flutuante.
-- =====================================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;  -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS citext;    -- e-mails sem diferenciar maiúsculas

-- ---------- Empresas, pessoas e acesso -------------------------------------------------

CREATE TABLE empresas (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome        text NOT NULL,
  plano       text NOT NULL DEFAULT 'comunidade',  -- comunidade | equipe | profissional
  criado_em   timestamptz NOT NULL DEFAULT now()
);

CREATE TYPE cargo AS ENUM ('admin', 'gestor', 'corretor', 'auditor');

CREATE TABLE usuarios (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id    uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nome          text NOT NULL,
  email         citext NOT NULL,
  senha_hash    text,                 -- argon2id; nulo quando entra só por SSO (R4)
  totp_cifrado  bytea,                -- segundo fator opcional
  cargo         cargo NOT NULL DEFAULT 'corretor',
  ativo         boolean NOT NULL DEFAULT true,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, email)
);

CREATE TABLE sessoes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id  uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  usuario_id  uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  criada_em   timestamptz NOT NULL DEFAULT now(),
  expira_em   timestamptz NOT NULL,
  ip          inet
);

-- Trilha de auditoria: só inclusão (o usuário do app não tem UPDATE nem DELETE nela).
CREATE TABLE auditoria (
  id          bigserial PRIMARY KEY,
  empresa_id  uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  usuario_id  uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  acao        text NOT NULL,          -- ex.: mensagem.lida, mensagem.movida, campanha.enviada
  alvo        text,
  detalhes    jsonb NOT NULL DEFAULT '{}',
  ip          inet,
  criado_em   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auditoria_empresa_data ON auditoria (empresa_id, criado_em DESC);

-- ---------- Contas de e-mail, pastas e mensagens --------------------------------------

CREATE TYPE protocolo_recebimento AS ENUM ('imap', 'pop3');

CREATE TABLE contas_email (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id         uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  rotulo             text NOT NULL,
  email              citext NOT NULL,
  protocolo          protocolo_recebimento NOT NULL DEFAULT 'imap',
  servidor_entrada   jsonb NOT NULL,   -- {host, port, secure, user}
  servidor_saida     jsonb NOT NULL,
  senha_cifrada      bytea NOT NULL,   -- AES-256-GCM com a chave de dados abaixo
  chave_dados_cifrada bytea NOT NULL,  -- chave de dados cifrada pela chave mestra (fora do banco)
  compartilhada      boolean NOT NULL DEFAULT false,  -- caixa da equipe (contato@)
  criado_em          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, email)
);

CREATE TABLE pastas (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id    uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  conta_id      uuid NOT NULL REFERENCES contas_email(id) ON DELETE CASCADE,
  caminho       text NOT NULL,         -- "INBOX", "INBOX.Junk"; POP3 tem só "INBOX"
  uso_especial  text,                  -- inbox | junk | trash | sent | ...
  uid_validity  text,
  ultima_sync   timestamptz,
  UNIQUE (conta_id, caminho)
);

CREATE TABLE conversas (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id      uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  assunto         text NOT NULL,
  responsavel_id  uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  status          text NOT NULL DEFAULT 'novo',  -- novo | em_andamento | resolvido
  atualizada_em   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mensagens (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id    uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  pasta_id      uuid NOT NULL REFERENCES pastas(id) ON DELETE CASCADE,
  conversa_id   uuid REFERENCES conversas(id) ON DELETE SET NULL,
  uid           bigint NOT NULL,         -- UID do IMAP ou identificador derivado do UIDL (POP3)
  message_id    text,
  remetente     citext,
  assunto       text,
  data_envio    timestamptz,
  tamanho       integer NOT NULL DEFAULT 0,
  marcadores    text[] NOT NULL DEFAULT '{}',
  sha256        char(64) NOT NULL,
  bruto_ref     text NOT NULL,           -- chave no armazenamento de arquivos cifrado
  recebida_em   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pasta_id, uid)
);
CREATE INDEX mensagens_conversa ON mensagens (conversa_id);
CREATE INDEX mensagens_remetente ON mensagens (empresa_id, remetente);

-- Análise derivada da mensagem bruta; refeita quando as regras mudam (versao_regras).
CREATE TABLE analises (
  mensagem_id    uuid PRIMARY KEY REFERENCES mensagens(id) ON DELETE CASCADE,
  empresa_id     uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  versao_regras  text NOT NULL,
  nivel          text NOT NULL,          -- golpe | suspeito | spam | atencao | normal
  pontuacao      integer NOT NULL,
  sinais         jsonb NOT NULL,
  analisada_em   timestamptz NOT NULL DEFAULT now()
);

-- Histórico do remetente e selo de confiança (SEG-05, SEG-06).
CREATE TABLE remetentes (
  empresa_id      uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  endereco        citext NOT NULL,
  dominio         citext NOT NULL,
  primeira_vez    timestamptz NOT NULL,
  ultima_vez      timestamptz NOT NULL,
  total           integer NOT NULL DEFAULT 1,
  nota_confianca  smallint,              -- 0 a 100
  PRIMARY KEY (empresa_id, endereco)
);

CREATE TABLE notas (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id   uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  conversa_id  uuid NOT NULL REFERENCES conversas(id) ON DELETE CASCADE,
  autor_id     uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  texto        text NOT NULL,
  criada_em    timestamptz NOT NULL DEFAULT now()
);

-- "Isto é golpe" / "não é golpe": alimenta o conjunto rotulado e a precisão (SEG-01).
CREATE TABLE feedback_detector (
  id           bigserial PRIMARY KEY,
  empresa_id   uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  mensagem_id  uuid NOT NULL REFERENCES mensagens(id) ON DELETE CASCADE,
  usuario_id   uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  rotulo       text NOT NULL,            -- golpe | legitimo
  criado_em    timestamptz NOT NULL DEFAULT now()
);

-- Tema da empresa (ADR-0008): o administrador define e vale para toda a equipe.
CREATE TABLE temas (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id  uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  manifesto   jsonb NOT NULL,          -- arquivo do tema (formato 1), validado pelo app
  padrao      boolean NOT NULL DEFAULT false,
  criado_por  uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX temas_um_padrao ON temas (empresa_id) WHERE padrao;

-- ---------- Integrações com CRM (ADR-0009) ----------------------------------------------

CREATE TABLE integracoes_crm (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id          uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  provedor            text NOT NULL,      -- id do catálogo: vista, hubspot, feed-xml, custom…
  nome                text NOT NULL,
  config              jsonb NOT NULL DEFAULT '{}',  -- campos comuns (endereços), nunca chaves
  segredos_cifrados   bytea,              -- chaves/tokens em JSON, cifra de envelope (ADR-0005)
  chave_dados_cifrada bytea,
  ativa               boolean NOT NULL DEFAULT true,
  criado_por          uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em           timestamptz NOT NULL DEFAULT now(),
  atualizado_em       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX integracoes_crm_empresa ON integracoes_crm (empresa_id) WHERE ativa;

-- ---------- Comercial ------------------------------------------------------------------

CREATE TABLE leads (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id            uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  conversa_id           uuid REFERENCES conversas(id) ON DELETE SET NULL,
  portal                text NOT NULL,   -- zap | vivareal | olx | imovelweb | site | outro
  imovel_ref            text,
  primeira_resposta_em  timestamptz,
  criado_em             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX leads_empresa_data ON leads (empresa_id, criado_em DESC);

-- ---------- E-mail marketing (épico E8) ------------------------------------------------

CREATE TYPE base_legal AS ENUM ('consentimento', 'legitimo_interesse');

CREATE TABLE contatos (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id        uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  email             citext NOT NULL,
  nome              text,
  origem            text NOT NULL,       -- formulário do site, portal, importação, lead…
  base_legal        base_legal NOT NULL,
  consentido_em     timestamptz,
  prova             jsonb NOT NULL DEFAULT '{}',  -- texto aceito, página, IP, data
  lead_id           uuid REFERENCES leads(id) ON DELETE SET NULL,
  descadastrado_em  timestamptz,
  criado_em         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, email)
);

CREATE TABLE listas (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id  uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nome        text NOT NULL
);

CREATE TABLE lista_contatos (
  lista_id    uuid NOT NULL REFERENCES listas(id) ON DELETE CASCADE,
  contato_id  uuid NOT NULL REFERENCES contatos(id) ON DELETE CASCADE,
  PRIMARY KEY (lista_id, contato_id)
);

-- Nunca enviar para estes endereços: descadastro, devolução permanente ou reclamação de spam.
CREATE TABLE supressoes (
  empresa_id  uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  email       citext NOT NULL,
  motivo      text NOT NULL,             -- descadastro | devolucao | reclamacao | manual
  criado_em   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, email)
);

-- Por onde a campanha sai: SMTP próprio (pouco volume), Amazon SES ou Brevo por API.
CREATE TABLE provedores_envio (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id       uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  tipo             text NOT NULL,        -- smtp | ses | brevo
  config_cifrada   bytea NOT NULL,
  dominio_envio    citext NOT NULL,      -- ex.: news.suaimobiliaria.com.br
  limite_por_hora  integer NOT NULL DEFAULT 200,
  dominio_ok_em    timestamptz           -- SPF, DKIM e DMARC conferidos
);

CREATE TABLE campanhas (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id         uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nome               text NOT NULL,
  assunto            text NOT NULL,
  corpo_html         text NOT NULL,
  corpo_texto        text NOT NULL,
  remetente          citext NOT NULL,
  lista_id           uuid REFERENCES listas(id) ON DELETE SET NULL,
  provedor_id        uuid REFERENCES provedores_envio(id) ON DELETE SET NULL,
  status             text NOT NULL DEFAULT 'rascunho',  -- rascunho | agendada | enviando | enviada | cancelada
  agendada_para      timestamptz,
  criada_por         uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  disparos_previstos integer NOT NULL DEFAULT 0,
  criada_em          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE envios (
  id            bigserial PRIMARY KEY,
  empresa_id    uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  campanha_id   uuid NOT NULL REFERENCES campanhas(id) ON DELETE CASCADE,
  contato_id    uuid NOT NULL REFERENCES contatos(id) ON DELETE CASCADE,
  status        text NOT NULL DEFAULT 'fila',  -- fila | enviado | entregue | aberto | clicado | devolvido | reclamacao | erro
  provedor_ref  text,                    -- id da mensagem no provedor (para devoluções)
  enviado_em    timestamptz,
  UNIQUE (campanha_id, contato_id)       -- nunca o mesmo contato duas vezes na mesma campanha
);
CREATE INDEX envios_status ON envios (campanha_id, status);

-- Créditos de disparo: o saldo é a soma dos movimentos (nunca um campo editável).
CREATE TABLE creditos_movimentos (
  id              bigserial PRIMARY KEY,
  empresa_id      uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  tipo            text NOT NULL,         -- franquia | compra | consumo | estorno | bonus
  quantidade      integer NOT NULL,      -- positivo entra, negativo sai (1 crédito = 1 e-mail)
  valor_centavos  integer NOT NULL DEFAULT 0,
  campanha_id     uuid REFERENCES campanhas(id) ON DELETE SET NULL,
  criado_em       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX creditos_empresa ON creditos_movimentos (empresa_id, criado_em DESC);

-- ---------- Isolamento entre empresas (Row-Level Security) ----------------------------
-- Repetir para cada tabela com empresa_id. Exemplo:
ALTER TABLE mensagens ENABLE ROW LEVEL SECURITY;
CREATE POLICY mensagens_da_empresa ON mensagens
  USING (empresa_id = current_setting('app.empresa_id')::uuid);
