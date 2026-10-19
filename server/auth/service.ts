/**
 * Login da equipe (PLT-05) e convites (PLT-06), sobre o PostgreSQL.
 *
 * - Senha forte (regras em `src/shared/password-policy.ts`), guardada com scrypt.
 * - Segundo fator opcional por aplicativo (TOTP) com códigos de recuperação de uso único.
 * - Sessão: token aleatório no cookie (HttpOnly), só o resumo no banco; expira por inatividade e
 *   por tempo máximo; desativar a pessoa ou trocar a senha encerra as sessões na hora.
 * - Bloqueio: 5 senhas erradas para o mesmo e-mail em 15 minutos bloqueiam aquele e-mail por 15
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
  newToken,
  openWithKey,
  sealWithKey,
  tokenHash,
  verifyPassword,
} from './crypto.js';
import { newTotpSecret, otpauthUri, verifyTotp } from './totp.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export type Cargo = 'admin' | 'gestor' | 'corretor' | 'auditor';
export const INVITE_ROLES: readonly Cargo[] = ['admin', 'corretor'];

export interface AuthConfig {
  readonly masterKey: Buffer;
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
  readonly email: string;
  readonly cargo: Cargo;
  readonly segundoFator: boolean;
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
      | 'CONVITE_INVALIDO'
      | 'EMAIL_EM_USO'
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
  email: string;
  senha_hash: string;
  totp_cifrado: Buffer | null;
  totp_ultimo_passo: string | number;
  codigos_recuperacao: string[];
  cargo: Cargo;
  ativo: boolean;
}

const USER_COLUMNS = `u.id, u.empresa_id, e.nome AS empresa_nome, u.nome, u.email::text AS email, u.senha_hash,
  u.totp_cifrado, u.totp_ultimo_passo, u.codigos_recuperacao, u.cargo, u.ativo`;

const toSessionUser = (u: UserRow, sessionId: string): SessionUser => ({
  id: u.id,
  empresaId: u.empresa_id,
  empresaNome: u.empresa_nome,
  nome: u.nome,
  email: u.email,
  cargo: u.cargo,
  segundoFator: !!u.totp_cifrado,
  sessionId,
});

const normalizeEmail = (email: string) => email.trim().toLowerCase();
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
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
  const byEmail = new Throttle(5, 15 * MIN, 15 * MIN);
  const byIp = new Throttle(20, 15 * MIN, 15 * MIN);
  const hash = (password: string) => hashPassword(password, config.passwordParams);
  const totpContext = (userId: string) => `totp:${userId}`;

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

  async function findUserByEmail(email: string): Promise<UserRow | undefined> {
    const { rows } = await db.asOwner.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM usuarios u JOIN empresas e ON e.id = u.empresa_id WHERE u.email = $1`,
      [normalizeEmail(email)],
    );
    return rows[0];
  }

  function requireAdmin(user: SessionUser) {
    if (user.cargo !== 'admin') throw new AuthError('PROIBIDO', 'Só administradores podem fazer isso.');
  }

  function checkNewPassword(password: string, context: { email?: string; name?: string }) {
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
    async setup(input: { empresa: string; nome: string; email: string; senha: string }, ip: string) {
      const email = normalizeEmail(input.email);
      if (!EMAIL.test(email)) throw new AuthError('INVALIDO', 'E-mail inválido.');
      checkNewPassword(input.senha, { email, name: input.nome });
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
          `INSERT INTO usuarios (empresa_id, nome, email, senha_hash, cargo) VALUES ($1, $2, $3, $4, 'admin') RETURNING id`,
          [empresaId, input.nome.trim().slice(0, 120), email, senhaHash],
        );
        const u = { id: us[0]!.id, empresa_id: empresaId };
        await audit(q, empresaId, u.id, 'instalacao.configurada', { ip });
        const session = await createSession(q, u, ip);
        return { token: session.token };
      });
    },

    async login(input: { email: string; senha: string; codigo?: string }, ip: string) {
      const t = now();
      const email = normalizeEmail(input.email);
      const wait = Math.max(byIp.blocked(ip, t), byEmail.blocked(email, t));
      if (wait) throw new AuthError('BLOQUEADO', 'Muitas tentativas erradas. Aguarde alguns minutos.', wait);

      const user = await findUserByEmail(email);
      const ok = user
        ? await verifyPassword(input.senha, user.senha_hash)
        : (await verifyPassword(input.senha, await DUMMY_HASH_PROMISE), false);
      if (!user || !ok || !user.ativo) {
        byIp.fail(ip, t);
        byEmail.fail(email, t);
        if (user)
          await db.forCompany(user.empresa_id, (q) =>
            audit(q, user.empresa_id, user.id, 'login.falhou', { ip }),
          );
        throw new AuthError('CREDENCIAIS', 'E-mail ou senha incorretos.');
      }

      let usedStep: number | null = null;
      let usedRecovery: string | null = null;
      if (user.totp_cifrado) {
        const code = (input.codigo ?? '').trim();
        if (!code) throw new AuthError('SEGUNDO_FATOR', 'Digite o código do aplicativo autenticador.');
        const secret = openWithKey(config.masterKey, user.totp_cifrado, totpContext(user.id));
        usedStep = verifyTotp(secret, code, t, Number(user.totp_ultimo_passo));
        if (usedStep === null) {
          const h = sha(code.toLowerCase());
          if (user.codigos_recuperacao.includes(h)) usedRecovery = h;
        }
        if (usedStep === null && !usedRecovery) {
          byIp.fail(ip, t);
          byEmail.fail(email, t);
          await db.forCompany(user.empresa_id, (q) =>
            audit(q, user.empresa_id, user.id, 'login.segundo_fator_falhou', { ip }),
          );
          throw new AuthError('SEGUNDO_FATOR', 'Código inválido. Confira a hora do celular e tente de novo.');
        }
      }

      byEmail.clear(email);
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
        return { token: session.token };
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
      const row = await findUserByEmail(user.email);
      if (!row || !(await verifyPassword(atual, row.senha_hash)))
        throw new AuthError('CREDENCIAIS', 'A senha atual não confere.');
      checkNewPassword(nova, { email: user.email, name: user.nome });
      const senhaHash = await hash(nova);
      await db.forCompany(user.empresaId, async (q) => {
        await q.query('UPDATE usuarios SET senha_hash = $2, senha_trocada_em = $3 WHERE id = $1', [
          user.id,
          senhaHash,
          ts(now()),
        ]);
        // Outras sessões (outro computador, celular perdido) caem; esta continua.
        await q.query('DELETE FROM sessoes WHERE usuario_id = $1 AND id <> $2', [user.id, user.sessionId]);
        await audit(q, user.empresaId, user.id, 'senha.trocada', { ip });
      });
    },

    /** Começa a ativação do segundo fator: devolve o segredo para o QR Code. */
    async totpStart(user: SessionUser) {
      const secret = newTotpSecret();
      await db.forCompany(user.empresaId, (q) =>
        q.query('UPDATE usuarios SET totp_pendente = $2 WHERE id = $1', [
          user.id,
          sealWithKey(config.masterKey, secret, totpContext(user.id)),
        ]),
      );
      return { secret, uri: otpauthUri(secret, user.email) };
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
        const secret = openWithKey(config.masterKey, pending, totpContext(user.id));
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
      const row = await findUserByEmail(user.email);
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

    /* ---------- equipe (PLT-06) ---------- */

    async createInvite(user: SessionUser, input: { email?: string; cargo: Cargo; dias: number }, ip: string) {
      requireAdmin(user);
      if (!INVITE_ROLES.includes(input.cargo)) throw new AuthError('INVALIDO', 'Cargo inválido.');
      const email = input.email ? normalizeEmail(input.email) : null;
      if (email && !EMAIL.test(email)) throw new AuthError('INVALIDO', 'E-mail inválido.');
      if (email && (await findUserByEmail(email)))
        throw new AuthError('EMAIL_EM_USO', 'Já existe uma pessoa com este e-mail.');
      const dias = Math.min(7, Math.max(1, Math.round(input.dias)));
      const token = newToken();
      const expiraEm = now() + dias * DAY;
      const id = await db.forCompany(user.empresaId, async (q) => {
        const { rows } = await q.query<{ id: string }>(
          `INSERT INTO convites (empresa_id, email, cargo, token_hash, criado_por, criado_em, expira_em)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [user.empresaId, email, input.cargo, tokenHash(token), user.id, ts(now()), ts(expiraEm)],
        );
        await audit(q, user.empresaId, user.id, 'convite.criado', {
          alvo: rows[0]!.id,
          detalhes: { cargo: input.cargo, dias, comEmail: !!email },
          ip,
        });
        return rows[0]!.id;
      });
      return { id, token, expiraEm };
    },

    async listInvites(user: SessionUser) {
      requireAdmin(user);
      return db.forCompany(user.empresaId, async (q) => {
        const { rows } = await q.query<{
          id: string;
          email: string | null;
          cargo: Cargo;
          criado_em: Date;
          expira_em: Date;
          usado_em: Date | null;
          revogado_em: Date | null;
        }>(
          `SELECT id, email::text AS email, cargo, criado_em, expira_em, usado_em, revogado_em
             FROM convites ORDER BY criado_em DESC LIMIT 50`,
        );
        const t = now();
        return rows.map((r) => ({
          id: r.id,
          email: r.email,
          cargo: r.cargo,
          criadoEm: new Date(r.criado_em).getTime(),
          expiraEm: new Date(r.expira_em).getTime(),
          situacao: r.revogado_em
            ? ('revogado' as const)
            : r.usado_em
              ? ('usado' as const)
              : new Date(r.expira_em).getTime() <= t
                ? ('expirado' as const)
                : ('pendente' as const),
        }));
      });
    },

    async revokeInvite(user: SessionUser, id: string, ip: string) {
      requireAdmin(user);
      await db.forCompany(user.empresaId, async (q) => {
        await q.query(
          'UPDATE convites SET revogado_em = $2 WHERE id = $1 AND usado_em IS NULL AND revogado_em IS NULL',
          [id, ts(now())],
        );
        await audit(q, user.empresaId, user.id, 'convite.revogado', { alvo: id, ip });
      });
    },

    /** O que a tela do convite mostra antes de aceitar. */
    async inviteInfo(token: string) {
      const { rows } = await db.asOwner.query<{
        email: string | null;
        cargo: Cargo;
        empresa: string;
        expira_em: Date;
      }>(
        `SELECT c.email::text AS email, c.cargo, e.nome AS empresa, c.expira_em
           FROM convites c JOIN empresas e ON e.id = c.empresa_id
          WHERE c.token_hash = $1 AND c.usado_em IS NULL AND c.revogado_em IS NULL AND c.expira_em > $2`,
        [tokenHash(token), ts(now())],
      );
      const r = rows[0];
      return r
        ? { email: r.email, cargo: r.cargo, empresa: r.empresa, expiraEm: new Date(r.expira_em).getTime() }
        : null;
    },

    async acceptInvite(token: string, input: { nome: string; email: string; senha: string }, ip: string) {
      const email = normalizeEmail(input.email);
      if (!EMAIL.test(email)) throw new AuthError('INVALIDO', 'E-mail inválido.');
      checkNewPassword(input.senha, { email, name: input.nome });
      const senhaHash = await hash(input.senha);
      return db.ownerTx(async (q) => {
        const { rows } = await q.query<{
          id: string;
          empresa_id: string;
          email: string | null;
          cargo: Cargo;
        }>(
          `SELECT id, empresa_id, email::text AS email, cargo FROM convites
            WHERE token_hash = $1 AND usado_em IS NULL AND revogado_em IS NULL AND expira_em > $2
            FOR UPDATE`,
          [tokenHash(token), ts(now())],
        );
        const invite = rows[0];
        if (!invite)
          throw new AuthError('CONVITE_INVALIDO', 'Convite inválido, usado ou vencido. Peça um novo.');
        if (invite.email && invite.email !== email)
          throw new AuthError('CONVITE_INVALIDO', 'Este convite é para outro e-mail.');
        const { rows: exists } = await q.query('SELECT 1 FROM usuarios WHERE email = $1', [email]);
        if (exists.length) throw new AuthError('EMAIL_EM_USO', 'Já existe uma pessoa com este e-mail.');
        const { rows: us } = await q.query<{ id: string }>(
          `INSERT INTO usuarios (empresa_id, nome, email, senha_hash, cargo) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [invite.empresa_id, input.nome.trim().slice(0, 120), email, senhaHash, invite.cargo],
        );
        const u = { id: us[0]!.id, empresa_id: invite.empresa_id };
        await q.query('UPDATE convites SET usado_em = $2, usado_por = $3 WHERE id = $1', [
          invite.id,
          ts(now()),
          u.id,
        ]);
        await audit(q, invite.empresa_id, u.id, 'convite.aceito', { alvo: invite.id, ip });
        const session = await createSession(q, u, ip);
        return { token: session.token };
      });
    },

    async listUsers(user: SessionUser) {
      requireAdmin(user);
      return db.forCompany(user.empresaId, async (q) => {
        const { rows } = await q.query<{
          id: string;
          nome: string;
          email: string;
          cargo: Cargo;
          ativo: boolean;
          segundo_fator: boolean;
          ultimo_acesso: Date | null;
        }>(
          `SELECT id, nome, email::text AS email, cargo, ativo, totp_cifrado IS NOT NULL AS segundo_fator, ultimo_acesso
             FROM usuarios ORDER BY ativo DESC, nome`,
        );
        return rows.map((r) => ({
          id: r.id,
          nome: r.nome,
          email: r.email,
          cargo: r.cargo,
          ativo: r.ativo,
          segundoFator: r.segundo_fator,
          ultimoAcesso: r.ultimo_acesso ? new Date(r.ultimo_acesso).getTime() : null,
        }));
      });
    },

    /** Desativar encerra todas as sessões da pessoa na hora. */
    async setActive(user: SessionUser, id: string, ativo: boolean, ip: string) {
      requireAdmin(user);
      if (id === user.id && !ativo) throw new AuthError('PROIBIDO', 'Você não pode desativar a si mesmo.');
      await db.forCompany(user.empresaId, async (q) => {
        const { rows } = await q.query<{ cargo: Cargo; ativo: boolean }>(
          'SELECT cargo, ativo FROM usuarios WHERE id = $1',
          [id],
        );
        const target = rows[0];
        if (!target) throw new AuthError('NAO_ENCONTRADO', 'Pessoa não encontrada.');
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
  };
}
