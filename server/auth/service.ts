/**
 * Login da equipe (PLT-05) sobre o PostgreSQL, simples como um webmail: usuário e senha.
 *
 * - O administrador cadastra cada pessoa (PLT-06) e passa uma senha temporária; no primeiro
 *   acesso a pessoa cria a dela, e só então o app libera o resto.
 * - Senha forte (regras em `src/shared/password-policy.ts`), guardada com scrypt.
 * - Segundo fator opcional por aplicativo (TOTP) com códigos de recuperação de uso único.
 * - Sessão: token aleatório no cookie (HttpOnly), só o resumo no banco; expira por inatividade e
 *   por tempo máximo; desativar a pessoa ou trocar a senha encerra as sessões na hora.
 * - Bloqueio: 5 senhas erradas para o mesmo usuário em 15 minutos bloqueiam aquele usuário por 15
 *   minutos; 20 tentativas erradas do mesmo IP também bloqueiam o IP.
 * - Toda ação importante vai para a trilha de auditoria (só inclusão).
 */
import { createHash, randomBytes } from 'node:crypto';
import { passwordProblem } from '../../src/shared/password-policy.js';
import type { Db, Queryable } from '../db/db.js';
import {
  DUMMY_HASH_PROMISE,
  hashPassword,
  needsRehash,
  newTemporaryPassword,
  newToken,
  openWithRing,
  sealWithKey,
  singleKeyring,
  type Keyring,
  tokenHash,
  verifyPassword,
} from './crypto.js';
import { newTotpSecret, otpauthUri, verifyTotp } from './totp.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

import {
  CARGOS,
  MENSAGEM_SEM_PERMISSAO,
  cargosGeridosPor,
  pode,
  type Cargo,
  type Permissao,
} from '../../src/shared/permissions.js';

export type { Cargo };
/** Cargos que o administrador escolhe ao cadastrar alguém. */
export const TEAM_ROLES: readonly Cargo[] = CARGOS;

export interface AuthConfig {
  readonly masterKey: Buffer;
  /** Chave mestra atual + anteriores (rotação). Sem ele, só a `masterKey`. */
  readonly keyring?: Keyring;
  readonly now?: () => number;
  /** Sessão cai depois deste tempo sem uso. Padrão: 8 horas. */
  readonly idleMs?: number;
  /** Tempo máximo de uma sessão. Padrão: 7 dias. */
  readonly maxMs?: number;
  /** Parâmetros do scrypt (os testes usam valores leves). */
  readonly passwordParams?: Parameters<typeof hashPassword>[1];
}

export interface SessionUser {
  readonly id: string;
  readonly empresaId: string;
  readonly empresaNome: string;
  readonly nome: string;
  readonly usuario: string;
  readonly email: string | null;
  readonly cargo: Cargo;
  readonly segundoFator: boolean;
  /** Entrou com senha temporária: só pode criar a própria senha (ou sair). */
  readonly trocarSenha: boolean;
  readonly sessionId: string;
}

export class AuthError extends Error {
  constructor(
    readonly code:
      | 'CREDENCIAIS'
      | 'SEGUNDO_FATOR'
      | 'BLOQUEADO'
      | 'SENHA_FRACA'
      | 'JA_CONFIGURADO'
      | 'EM_USO'
      | 'PROIBIDO'
      | 'NAO_ENCONTRADO'
      | 'INVALIDO',
    message: string,
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

interface UserRow {
  id: string;
  empresa_id: string;
  empresa_nome: string;
  nome: string;
  usuario: string;
  email: string | null;
  senha_hash: string;
  totp_cifrado: Buffer | null;
  totp_ultimo_passo: string | number;
  codigos_recuperacao: string[];
  cargo: Cargo;
  ativo: boolean;
  trocar_senha: boolean;
}

const USER_COLUMNS = `u.id, u.empresa_id, e.nome AS empresa_nome, u.nome, u.usuario::text AS usuario,
  u.email::text AS email, u.senha_hash, u.totp_cifrado, u.totp_ultimo_passo, u.codigos_recuperacao,
  u.cargo, u.ativo, u.trocar_senha`;

const toSessionUser = (u: UserRow, sessionId: string): SessionUser => ({
  id: u.id,
  empresaId: u.empresa_id,
  empresaNome: u.empresa_nome,
  nome: u.nome,
  usuario: u.usuario,
  email: u.email,
  cargo: u.cargo,
  segundoFator: !!u.totp_cifrado,
  trocarSenha: u.trocar_senha,
  sessionId,
});

const normalizeEmail = (email: string) => email.trim().toLowerCase();
const normalizeUser = (usuario: string) => usuario.normalize('NFKC').trim().toLowerCase();
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
/** Usuário novo: curto e sem espaço, fácil de digitar (ex.: "lucas", "ana.souza"). */
export const NEW_USER = /^[a-z0-9][a-z0-9._-]{2,39}$/;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const ts = (ms: number) => new Date(ms).toISOString();

/** Contador de falhas em memória (vale por processo; com várias réplicas, Redis na SEC-09). */
class Throttle {
  private readonly hits = new Map<string, { count: number; first: number; blockedUntil: number }>();
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly blockMs: number,
  ) {}
  blocked(key: string, now: number): number {
    const h = this.hits.get(key);
    return h && h.blockedUntil > now ? Math.ceil((h.blockedUntil - now) / 1000) : 0;
  }
  fail(key: string, now: number) {
    if (this.hits.size > 20_000) this.hits.clear();
    const h = this.hits.get(key);
    const entry = !h || now - h.first > this.windowMs ? { count: 0, first: now, blockedUntil: 0 } : h;
    entry.count++;
    if (entry.count >= this.max) entry.blockedUntil = now + this.blockMs;
    this.hits.set(key, entry);
  }
  clear(key: string) {
    this.hits.delete(key);
  }
}

export type AuthService = ReturnType<typeof createAuthService>;

export function createAuthService(db: Db, config: AuthConfig) {
  const now = config.now ?? Date.now;
  const idleMs = config.idleMs ?? 8 * HOUR;
  const maxMs = config.maxMs ?? 7 * DAY;
  const byUser = new Throttle(5, 15 * MIN, 15 * MIN);
  const byIp = new Throttle(20, 15 * MIN, 15 * MIN);
  const hash = (password: string) => hashPassword(password, config.passwordParams);
  const totpContext = (userId: string) => `totp:${userId}`;
  const ring = config.keyring ?? singleKeyring(config.masterKey);

  async function audit(
    q: Queryable,
    empresaId: string,
    usuarioId: string | null,
    acao: string,
    extra: { alvo?: string; detalhes?: Record<string, unknown>; ip?: string } = {},
  ) {
    await q.query(
      `INSERT INTO auditoria (empresa_id, usuario_id, acao, alvo, detalhes, ip, criado_em)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        empresaId,
        usuarioId,
        acao,
        extra.alvo ?? null,
        JSON.stringify(extra.detalhes ?? {}),
        extra.ip ?? null,
        ts(now()),
      ],
    );
  }

  async function createSession(q: Queryable, u: { id: string; empresa_id: string }, ip: string) {
    const token = newToken();
    const t = now();
    const { rows } = await q.query<{ id: string }>(
      `INSERT INTO sessoes (empresa_id, usuario_id, token_hash, criada_em, ultimo_uso, expira_em, ip)
       VALUES ($1, $2, $3, $4, $4, $5, $6) RETURNING id`,
      [u.empresa_id, u.id, tokenHash(token), ts(t), ts(t + maxMs), ip],
    );
    await q.query('UPDATE usuarios SET ultimo_acesso = $2 WHERE id = $1', [u.id, ts(t)]);
    return { token, sessionId: rows[0]!.id };
  }

  /** Pelo usuário; quem já tinha conta antes também entra pelo e-mail. */
  async function findUser(login: string): Promise<UserRow | undefined> {
    const { rows } = await db.asOwner.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM usuarios u JOIN empresas e ON e.id = u.empresa_id
        WHERE u.usuario = $1 OR u.email = $1
        ORDER BY (u.usuario = $1) DESC LIMIT 1`,
      [normalizeUser(login)],
    );
    return rows[0];
  }

  async function findUserById(id: string): Promise<UserRow | undefined> {
    const { rows } = await db.asOwner.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM usuarios u JOIN empresas e ON e.id = u.empresa_id WHERE u.id = $1`,
      [id],
    );
    return rows[0];
  }

  /** O índice único vale para a instalação toda; a RLS esconde as outras empresas. */
  async function userTakenElsewhere(usuario: string, email: string | null) {
    const { rows } = await db.asOwner.query(
      'SELECT 1 FROM usuarios WHERE usuario = $1 OR ($2::citext IS NOT NULL AND (email = $2::citext OR usuario = $2::citext))',
      [usuario, email],
    );
    return rows.length > 0;
  }

  function requirePermission(user: SessionUser, permissao: Permissao) {
    if (!pode(user.cargo, permissao)) throw new AuthError('PROIBIDO', MENSAGEM_SEM_PERMISSAO[permissao]);
  }

  /** Gestor só mexe em corretores e auditores; administrador, em todos. */
  async function requireManageable(q: Queryable, user: SessionUser, id: string) {
    requirePermission(user, 'equipe.gerir');
    const { rows } = await q.query<{ cargo: Cargo }>('SELECT cargo FROM usuarios WHERE id = $1', [id]);
    const target = rows[0];
    if (!target) throw new AuthError('NAO_ENCONTRADO', 'Pessoa não encontrada.');
    if (!cargosGeridosPor(user.cargo).includes(target.cargo))
      throw new AuthError('PROIBIDO', 'Gestores cuidam só de corretores e auditores.');
    return target;
  }

  function checkNewPassword(password: string, context: { email?: string; name?: string; user?: string }) {
    const problem = passwordProblem(password, context);
    if (problem) throw new AuthError('SENHA_FRACA', problem);
  }

  function makeRecoveryCodes() {
    const codes = Array.from({ length: 8 }, () => {
      const raw = randomBytes(5).toString('hex');
      return `${raw.slice(0, 5)}-${raw.slice(5)}`;
    });
    return { codes, hashes: codes.map(sha) };
  }

  return {
    /** A instalação ainda não tem ninguém (mostra a tela de primeiro acesso). */
    async needsSetup(): Promise<boolean> {
      const { rows } = await db.asOwner.query<{ n: string | number }>('SELECT count(*) AS n FROM usuarios');
      return Number(rows[0]!.n) === 0;
    },

    /** Primeiro acesso: cria a empresa e o primeiro administrador. */
    async setup(input: { empresa: string; nome: string; usuario: string; senha: string }, ip: string) {
      const usuario = normalizeUser(input.usuario);
      if (!NEW_USER.test(usuario))
        throw new AuthError(
          'INVALIDO',
          'Usuário: de 3 a 40 letras minúsculas, números, ponto, hífen ou sublinhado, sem espaço.',
        );
      checkNewPassword(input.senha, { user: usuario, name: input.nome });
      const senhaHash = await hash(input.senha);
      return db.ownerTx(async (q) => {
        await q.query('LOCK TABLE usuarios IN EXCLUSIVE MODE');
        const { rows: count } = await q.query<{ n: string | number }>('SELECT count(*) AS n FROM usuarios');
        if (Number(count[0]!.n) > 0)
          throw new AuthError('JA_CONFIGURADO', 'Esta instalação já tem administrador.');
        const { rows: emp } = await q.query<{ id: string }>(
          'INSERT INTO empresas (nome) VALUES ($1) RETURNING id',
          [input.empresa.trim().slice(0, 120) || 'Minha empresa'],
        );
        const empresaId = emp[0]!.id;
        const { rows: us } = await q.query<{ id: string }>(
          `INSERT INTO usuarios (empresa_id, nome, usuario, senha_hash, cargo) VALUES ($1, $2, $3, $4, 'admin') RETURNING id`,
          [empresaId, input.nome.trim().slice(0, 120), usuario, senhaHash],
        );
        const u = { id: us[0]!.id, empresa_id: empresaId };
        await audit(q, empresaId, u.id, 'instalacao.configurada', { ip });
        const session = await createSession(q, u, ip);
        return { token: session.token };
      });
    },

    async login(input: { usuario: string; senha: string; codigo?: string }, ip: string) {
      const t = now();
      const login = normalizeUser(input.usuario);
      const wait = Math.max(byIp.blocked(ip, t), byUser.blocked(login, t));
      if (wait) throw new AuthError('BLOQUEADO', 'Muitas tentativas erradas. Aguarde alguns minutos.', wait);

      const user = await findUser(login);
      const ok = user
        ? await verifyPassword(input.senha, user.senha_hash)
        : (await verifyPassword(input.senha, await DUMMY_HASH_PROMISE), false);
      if (!user || !ok || !user.ativo) {
        byIp.fail(ip, t);
        byUser.fail(login, t);
        if (user)
          await db.forCompany(user.empresa_id, (q) =>
            audit(q, user.empresa_id, user.id, 'login.falhou', { ip }),
          );
        throw new AuthError('CREDENCIAIS', 'Usuário ou senha incorretos.');
      }

      let usedStep: number | null = null;
      let usedRecovery: string | null = null;
      if (user.totp_cifrado) {
        const code = (input.codigo ?? '').trim();
        if (!code) throw new AuthError('SEGUNDO_FATOR', 'Digite o código de verificação do celular.');
        const secret = openWithRing(ring, user.totp_cifrado, totpContext(user.id));
        usedStep = verifyTotp(secret, code, t, Number(user.totp_ultimo_passo));
        if (usedStep === null) {
          const h = sha(code.toLowerCase());
          if (user.codigos_recuperacao.includes(h)) usedRecovery = h;
        }
        if (usedStep === null && !usedRecovery) {
          byIp.fail(ip, t);
          byUser.fail(login, t);
          await db.forCompany(user.empresa_id, (q) =>
            audit(q, user.empresa_id, user.id, 'login.segundo_fator_falhou', { ip }),
          );
          throw new AuthError('SEGUNDO_FATOR', 'Código inválido. Confira a hora do celular e tente de novo.');
        }
      }

      byUser.clear(login);
      const rehash = needsRehash(user.senha_hash) ? await hash(input.senha) : null;
      return db.forCompany(user.empresa_id, async (q) => {
        if (usedStep !== null)
          await q.query('UPDATE usuarios SET totp_ultimo_passo = $2 WHERE id = $1', [user.id, usedStep]);
        if (usedRecovery)
          await q.query(
            'UPDATE usuarios SET codigos_recuperacao = array_remove(codigos_recuperacao, $2) WHERE id = $1',
            [user.id, usedRecovery],
          );
        if (rehash) await q.query('UPDATE usuarios SET senha_hash = $2 WHERE id = $1', [user.id, rehash]);
        const session = await createSession(q, user, ip);
        await audit(q, user.empresa_id, user.id, usedRecovery ? 'login.codigo_recuperacao' : 'login.ok', {
          ip,
        });
        return { token: session.token, trocarSenha: user.trocar_senha };
      });
    },

    /** Pessoa da sessão, ou null (sem sessão, expirada, pessoa desativada). */
    async session(token: string | undefined): Promise<SessionUser | null> {
      if (!token || token.length > 200) return null;
      const t = now();
      const { rows } = await db.asOwner.query<
        UserRow & { sessao_id: string; ultimo_uso: Date; expira_em: Date }
      >(
        `SELECT ${USER_COLUMNS}, s.id AS sessao_id, s.ultimo_uso, s.expira_em
           FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id JOIN empresas e ON e.id = u.empresa_id
          WHERE s.token_hash = $1`,
        [tokenHash(token)],
      );
      const row = rows[0];
      if (!row) return null;
      const last = new Date(row.ultimo_uso).getTime();
      if (!row.ativo || new Date(row.expira_em).getTime() <= t || t - last > idleMs) {
        await db.asOwner.query('DELETE FROM sessoes WHERE id = $1', [row.sessao_id]);
        return null;
      }
      // Renova a inatividade no máximo uma vez por minuto (não escreve no banco a cada pedido).
      if (t - last > MIN)
        await db.asOwner.query('UPDATE sessoes SET ultimo_uso = $2 WHERE id = $1', [row.sessao_id, ts(t)]);
      return toSessionUser(row, row.sessao_id);
    },

    async logout(user: SessionUser, ip: string) {
      await db.forCompany(user.empresaId, async (q) => {
        await q.query('DELETE FROM sessoes WHERE id = $1', [user.sessionId]);
        await audit(q, user.empresaId, user.id, 'logout', { ip });
      });
    },

    async changePassword(user: SessionUser, atual: string, nova: string, ip: string) {
      const row = await findUserById(user.id);
      if (!row || !(await verifyPassword(atual, row.senha_hash)))
        throw new AuthError('CREDENCIAIS', 'A senha atual não confere.');
      if (atual === nova) throw new AuthError('SENHA_FRACA', 'A nova senha precisa ser diferente da atual.');
      checkNewPassword(nova, { email: user.email ?? undefined, user: user.usuario, name: user.nome });
      const senhaHash = await hash(nova);
      await db.forCompany(user.empresaId, async (q) => {
        await q.query(
          'UPDATE usuarios SET senha_hash = $2, senha_trocada_em = $3, trocar_senha = false WHERE id = $1',
          [user.id, senhaHash, ts(now())],
        );
        // Outras sessões (outro computador, celular perdido) caem; esta continua.
        await q.query('DELETE FROM sessoes WHERE usuario_id = $1 AND id <> $2', [user.id, user.sessionId]);
        await audit(q, user.empresaId, user.id, 'senha.trocada', { ip });
      });
    },

    /**
     * Primeiro acesso com a senha temporária: a pessoa cria a dela. Só vale enquanto a sessão está
     * marcada para trocar (acabou de entrar com a temporária), por isso não pede a atual de novo.
     */
    async firstPassword(user: SessionUser, nova: string, ip: string) {
      if (!user.trocarSenha) throw new AuthError('PROIBIDO', 'Use "Trocar senha" em Minha conta.');
      const row = await findUserById(user.id);
      if (row && (await verifyPassword(nova, row.senha_hash)))
        throw new AuthError('SENHA_FRACA', 'Crie uma senha diferente da temporária.');
      checkNewPassword(nova, { email: user.email ?? undefined, user: user.usuario, name: user.nome });
      const senhaHash = await hash(nova);
      await db.forCompany(user.empresaId, async (q) => {
        await q.query(
          'UPDATE usuarios SET senha_hash = $2, senha_trocada_em = $3, trocar_senha = false WHERE id = $1',
          [user.id, senhaHash, ts(now())],
        );
        await q.query('DELETE FROM sessoes WHERE usuario_id = $1 AND id <> $2', [user.id, user.sessionId]);
        await audit(q, user.empresaId, user.id, 'senha.criada_no_primeiro_acesso', { ip });
      });
    },

    /** Começa a ativação do segundo fator: devolve o segredo para o QR Code. */
    async totpStart(user: SessionUser) {
      const secret = newTotpSecret();
      await db.forCompany(user.empresaId, (q) =>
        q.query('UPDATE usuarios SET totp_pendente = $2 WHERE id = $1', [
          user.id,
          sealWithKey(ring.current, secret, totpContext(user.id)),
        ]),
      );
      return { secret, uri: otpauthUri(secret, user.usuario) };
    },

    /** Confirma com um código do aplicativo; devolve os códigos de recuperação (mostrados uma vez). */
    async totpConfirm(user: SessionUser, codigo: string, ip: string) {
      return db.forCompany(user.empresaId, async (q) => {
        const { rows } = await q.query<{ totp_pendente: Buffer | null }>(
          'SELECT totp_pendente FROM usuarios WHERE id = $1',
          [user.id],
        );
        const pending = rows[0]?.totp_pendente;
        if (!pending) throw new AuthError('INVALIDO', 'Comece a ativação de novo.');
        const secret = openWithRing(ring, pending, totpContext(user.id));
        const step = verifyTotp(secret, codigo, now());
        if (step === null)
          throw new AuthError('SEGUNDO_FATOR', 'Código inválido. Confira a hora do celular.');
        const { codes, hashes } = makeRecoveryCodes();
        await q.query(
          `UPDATE usuarios SET totp_cifrado = totp_pendente, totp_pendente = NULL, totp_ultimo_passo = $2,
             codigos_recuperacao = $3 WHERE id = $1`,
          [user.id, step, hashes],
        );
        await audit(q, user.empresaId, user.id, 'segundo_fator.ativado', { ip });
        return { recoveryCodes: codes };
      });
    },

    async totpDisable(user: SessionUser, senha: string, ip: string) {
      const row = await findUserById(user.id);
      if (!row || !(await verifyPassword(senha, row.senha_hash)))
        throw new AuthError('CREDENCIAIS', 'Senha incorreta.');
      await db.forCompany(user.empresaId, async (q) => {
        await q.query(
          `UPDATE usuarios SET totp_cifrado = NULL, totp_pendente = NULL, codigos_recuperacao = '{}' WHERE id = $1`,
          [user.id],
        );
        await audit(q, user.empresaId, user.id, 'segundo_fator.desativado', { ip });
      });
    },

    /* ---------- equipe: o administrador cadastra as pessoas ---------- */

    /** Cadastra a pessoa com uma senha temporária (mostrada uma vez ao administrador). */
    async createUser(
      user: SessionUser,
      input: { nome: string; usuario: string; cargo: Cargo; email?: string },
      ip: string,
    ) {
      requirePermission(user, 'equipe.gerir');
      if (!TEAM_ROLES.includes(input.cargo)) throw new AuthError('INVALIDO', 'Cargo inválido.');
      if (!cargosGeridosPor(user.cargo).includes(input.cargo))
        throw new AuthError('PROIBIDO', 'Gestores cadastram só corretores e auditores.');
      const usuario = normalizeUser(input.usuario);
      if (!NEW_USER.test(usuario))
        throw new AuthError(
          'INVALIDO',
          'Usuário: de 3 a 40 letras minúsculas, números, ponto, hífen ou sublinhado, sem espaço.',
        );
      const email = input.email ? normalizeEmail(input.email) : null;
      if (email && !EMAIL.test(email)) throw new AuthError('INVALIDO', 'E-mail inválido.');
      const nome = input.nome.trim().slice(0, 120);
      if (!nome) throw new AuthError('INVALIDO', 'Informe o nome.');
      const senha = newTemporaryPassword();
      const senhaHash = await hash(senha);
      const taken = () => new AuthError('EM_USO', 'Já existe uma pessoa com este usuário ou e-mail.');
      if (await userTakenElsewhere(usuario, email)) throw taken();
      const id = await db
        .forCompany(user.empresaId, async (q) => {
          const { rows } = await q.query<{ id: string }>(
            `INSERT INTO usuarios (empresa_id, nome, usuario, email, senha_hash, cargo, trocar_senha)
           VALUES ($1, $2, $3, $4, $5, $6, true) RETURNING id`,
            [user.empresaId, nome, usuario, email, senhaHash, input.cargo],
          );
          await audit(q, user.empresaId, user.id, 'pessoa.cadastrada', {
            alvo: rows[0]!.id,
            detalhes: { cargo: input.cargo },
            ip,
          });
          return rows[0]!.id;
        })
        .catch((e: unknown) => {
          // Duas pessoas cadastradas ao mesmo tempo com o mesmo usuário: o índice único decide.
          if ((e as { code?: string }).code === '23505') throw taken();
          throw e;
        });
      return { id, usuario, senhaTemporaria: senha };
    },

    /** Esqueceu a senha: o administrador gera outra temporária e as sessões da pessoa caem. */
    async resetPassword(user: SessionUser, id: string, ip: string) {
      requirePermission(user, 'equipe.gerir');
      if (id === user.id) throw new AuthError('PROIBIDO', 'Para trocar a sua senha, use "Minha conta".');
      const senha = newTemporaryPassword();
      const senhaHash = await hash(senha);
      const usuario = await db.forCompany(user.empresaId, async (q) => {
        await requireManageable(q, user, id);
        const { rows } = await q.query<{ usuario: string }>(
          `UPDATE usuarios SET senha_hash = $2, trocar_senha = true, senha_trocada_em = $3
            WHERE id = $1 RETURNING usuario::text AS usuario`,
          [id, senhaHash, ts(now())],
        );
        if (!rows[0]) throw new AuthError('NAO_ENCONTRADO', 'Pessoa não encontrada.');
        await q.query('DELETE FROM sessoes WHERE usuario_id = $1', [id]);
        await audit(q, user.empresaId, user.id, 'senha.redefinida_pelo_admin', { alvo: id, ip });
        return rows[0].usuario;
      });
      return { usuario, senhaTemporaria: senha };
    },

    /** Perdeu o celular sem os códigos de recuperação: o administrador desliga as duas etapas. */
    async resetTwoFactor(user: SessionUser, id: string, ip: string) {
      requirePermission(user, 'equipe.gerir');
      await db.forCompany(user.empresaId, async (q) => {
        await requireManageable(q, user, id);
        const { rows } = await q.query(
          `UPDATE usuarios SET totp_cifrado = NULL, totp_pendente = NULL, codigos_recuperacao = '{}'
            WHERE id = $1 RETURNING id`,
          [id],
        );
        if (!rows[0]) throw new AuthError('NAO_ENCONTRADO', 'Pessoa não encontrada.');
        await audit(q, user.empresaId, user.id, 'segundo_fator.removido_pelo_admin', { alvo: id, ip });
      });
    },

    async listUsers(user: SessionUser) {
      requirePermission(user, 'equipe.ver');
      return db.forCompany(user.empresaId, async (q) => {
        const { rows } = await q.query<{
          id: string;
          nome: string;
          usuario: string;
          email: string | null;
          cargo: Cargo;
          ativo: boolean;
          segundo_fator: boolean;
          trocar_senha: boolean;
          ultimo_acesso: Date | null;
        }>(
          `SELECT id, nome, usuario::text AS usuario, email::text AS email, cargo, ativo,
                  totp_cifrado IS NOT NULL AS segundo_fator, trocar_senha, ultimo_acesso
             FROM usuarios ORDER BY ativo DESC, nome`,
        );
        return rows.map((r) => ({
          id: r.id,
          nome: r.nome,
          usuario: r.usuario,
          email: r.email,
          aguardandoPrimeiroAcesso: r.trocar_senha,
          cargo: r.cargo,
          ativo: r.ativo,
          segundoFator: r.segundo_fator,
          ultimoAcesso: r.ultimo_acesso ? new Date(r.ultimo_acesso).getTime() : null,
        }));
      });
    },

    /** Desativar encerra todas as sessões da pessoa na hora. */
    async setActive(user: SessionUser, id: string, ativo: boolean, ip: string) {
      requirePermission(user, 'equipe.gerir');
      if (id === user.id && !ativo) throw new AuthError('PROIBIDO', 'Você não pode desativar a si mesmo.');
      await db.forCompany(user.empresaId, async (q) => {
        const target = await requireManageable(q, user, id);
        if (!ativo && target.cargo === 'admin') {
          const { rows: admins } = await q.query<{ n: string | number }>(
            `SELECT count(*) AS n FROM usuarios WHERE cargo = 'admin' AND ativo AND id <> $1`,
            [id],
          );
          if (Number(admins[0]!.n) === 0)
            throw new AuthError('PROIBIDO', 'A empresa precisa de pelo menos um administrador ativo.');
        }
        await q.query('UPDATE usuarios SET ativo = $2 WHERE id = $1', [id, ativo]);
        if (!ativo) await q.query('DELETE FROM sessoes WHERE usuario_id = $1', [id]);
        await audit(q, user.empresaId, user.id, ativo ? 'pessoa.reativada' : 'pessoa.desativada', {
          alvo: id,
          ip,
        });
      });
    },

    /** Muda o cargo (só administrador). Vale na hora: a sessão lê o cargo a cada pedido. */
    async setRole(user: SessionUser, id: string, cargo: Cargo, ip: string) {
      requirePermission(user, 'equipe.cargos');
      if (!TEAM_ROLES.includes(cargo)) throw new AuthError('INVALIDO', 'Cargo inválido.');
      if (id === user.id)
        throw new AuthError('PROIBIDO', 'Peça a outro administrador para mudar o seu cargo.');
      await db.forCompany(user.empresaId, async (q) => {
        const { rows } = await q.query<{ cargo: Cargo; ativo: boolean }>(
          'SELECT cargo, ativo FROM usuarios WHERE id = $1',
          [id],
        );
        const target = rows[0];
        if (!target) throw new AuthError('NAO_ENCONTRADO', 'Pessoa não encontrada.');
        if (target.cargo === cargo) return;
        await q.query('UPDATE usuarios SET cargo = $2 WHERE id = $1', [id, cargo]);
        await audit(q, user.empresaId, user.id, 'pessoa.cargo_alterado', {
          alvo: id,
          detalhes: { de: target.cargo, para: cargo },
          ip,
        });
      });
    },

    /** Registra uma ação na trilha (e-mail, CRM…). Nunca recebe conteúdo de mensagens. */
    async record(
      user: SessionUser,
      acao: string,
      extra: { alvo?: string; detalhes?: Record<string, unknown>; ip?: string } = {},
    ) {
      await db.forCompany(user.empresaId, (q) => audit(q, user.empresaId, user.id, acao, extra));
    },

    /** Trilha de auditoria: quem viu e fez o quê. Consultar também fica registrado. */
    async listAudit(
      user: SessionUser,
      filtro: { usuarioId?: string; acao?: string; limite?: number },
      ip: string,
    ) {
      requirePermission(user, 'auditoria.ver');
      const limite = Math.min(500, Math.max(1, Math.round(filtro.limite ?? 200)));
      return db.forCompany(user.empresaId, async (q) => {
        const params: unknown[] = [limite];
        const where: string[] = [];
        if (filtro.usuarioId) {
          params.push(filtro.usuarioId);
          where.push(`a.usuario_id = $${params.length}`);
        }
        if (filtro.acao) {
          // Começa com o texto pedido; % e _ valem como letras, não como curinga.
          params.push(`${filtro.acao.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
          where.push(`a.acao LIKE $${params.length} ESCAPE '\\'`);
        }
        const { rows } = await q.query<{
          id: string | number;
          acao: string;
          alvo: string | null;
          detalhes: Record<string, unknown> | string;
          ip: string | null;
          criado_em: Date;
          usuario_id: string | null;
          nome: string | null;
          alvo_nome: string | null;
        }>(
          `SELECT a.id, a.acao, a.alvo, a.detalhes, a.ip, a.criado_em, a.usuario_id, u.nome,
                  alvo_u.nome AS alvo_nome
             FROM auditoria a
             LEFT JOIN usuarios u ON u.id = a.usuario_id
             LEFT JOIN usuarios alvo_u ON alvo_u.id::text = a.alvo
            ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
            ORDER BY a.criado_em DESC, a.id DESC
            LIMIT $1`,
          params,
        );
        await audit(q, user.empresaId, user.id, 'auditoria.consultada', {
          detalhes: { filtro: { pessoa: !!filtro.usuarioId, acao: filtro.acao ?? null } },
          ip,
        });
        return rows.map((r) => ({
          id: String(r.id),
          acao: r.acao,
          quando: new Date(r.criado_em).getTime(),
          pessoaId: r.usuario_id,
          pessoa: r.nome,
          alvo: r.alvo_nome ?? r.alvo,
          detalhes:
            typeof r.detalhes === 'string' ? (JSON.parse(r.detalhes) as Record<string, unknown>) : r.detalhes,
          ip: r.ip,
        }));
      });
    },

    /** Para o cofre de contas de e-mail (mesma conexão e trilha). */
    internals: { db, ring, audit },
  };
}
