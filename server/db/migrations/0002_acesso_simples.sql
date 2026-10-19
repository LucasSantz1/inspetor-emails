-- 0002 · Acesso simples, como um webmail: usuário e senha.
--
--   * Cada pessoa entra com um nome de usuário (ex.: "lucas") e a senha. O administrador cadastra
--     a pessoa e passa uma senha temporária; no primeiro acesso ela cria a própria senha.
--   * O e-mail da pessoa deixa de ser obrigatório para o login (a conta de e-mail é conectada
--     depois, dentro do app).
--   * Saem os convites por link.

ALTER TABLE usuarios ADD COLUMN usuario citext;
-- Quem já existia entra com o mesmo e-mail de antes (continua valendo como usuário).
UPDATE usuarios SET usuario = lower(email::text) WHERE usuario IS NULL;
ALTER TABLE usuarios ALTER COLUMN usuario SET NOT NULL;
ALTER TABLE usuarios ADD CONSTRAINT usuarios_usuario_formato
  CHECK (usuario ~ '^[a-z0-9][a-z0-9._@-]{1,253}$');
CREATE UNIQUE INDEX usuarios_usuario ON usuarios (usuario);

ALTER TABLE usuarios ALTER COLUMN email DROP NOT NULL;

-- Senha temporária (dada pelo administrador): o app só libera depois que a pessoa cria a dela.
ALTER TABLE usuarios ADD COLUMN trocar_senha boolean NOT NULL DEFAULT false;

DROP TABLE convites;
