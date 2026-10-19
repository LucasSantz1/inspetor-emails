/**
 * Rotas do login: `/api/auth/<operação>` (PLT-05, PLT-06).
 *
 * Tudo é POST com JSON do próprio site (a guarda de pedidos recusa outro site), menos `status`.
 * A sessão vai num cookie `__Host-` HttpOnly, Secure e SameSite=Strict: o JavaScript da página
 * não lê o token e outro site não consegue usá-lo.
 */
import type { IncomingMessage } from 'node:http';
import { z, ZodError } from 'zod';
import { sameSecret } from '../security/access-gate.js';
import { AuthError, INVITE_ROLES, type AuthService, type SessionUser } from './service.js';

export const SESSION_COOKIE = '__Host-inspetor_sessao';

export interface AuthResult {
  readonly status: number;
  readonly body: unknown;
  /** Cabeçalho Set-Cookie a enviar (login, saída). */
  readonly cookie?: string;
  readonly retryAfter?: number;
}

export function readSessionToken(req: IncomingMessage): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === SESSION_COOKIE) return part.slice(i + 1).trim() || undefined;
  }
  return undefined;
}

const cookieFor = (token: string, maxAgeSeconds: number) =>
  `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeSeconds}`;
export const CLEAR_COOKIE = `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

const text = (max: number) => z.string().trim().min(1).max(max);
const password = z.string().min(1).max(200);
const token = z.string().min(20).max(200);

const schemas = {
  setup: z.object({
    empresa: text(120),
    nome: text(120),
    email: text(254),
    senha: password,
    codigo: z.string().max(200),
  }),
  login: z.object({ email: text(254), senha: password, codigo: z.string().max(20).optional() }),
  senha: z.object({ atual: password, nova: password }),
  '2fa-confirmar': z.object({ codigo: z.string().max(20) }),
  '2fa-desativar': z.object({ senha: password }),
  'convite-criar': z.object({
    email: z.string().trim().max(254).optional().or(z.literal('')),
    cargo: z.enum(INVITE_ROLES as [string, ...string[]]),
    dias: z.number().int().min(1).max(7),
  }),
  'convite-revogar': z.object({ id: z.string().uuid() }),
  'convite-info': z.object({ token }),
  'convite-aceitar': z.object({ token, nome: text(120), email: text(254), senha: password }),
  'equipe-ativo': z.object({ id: z.string().uuid(), ativo: z.boolean() }),
} as const;

const publicUser = (u: SessionUser) => ({
  id: u.id,
  nome: u.nome,
  email: u.email,
  cargo: u.cargo,
  empresa: u.empresaNome,
  segundoFator: u.segundoFator,
});

const ok = (data: unknown, extra: Partial<AuthResult> = {}): AuthResult => ({
  status: 200,
  body: { ok: true, data },
  ...extra,
});
const fail = (
  status: number,
  code: string,
  message: string,
  extra: Partial<AuthResult> = {},
): AuthResult => ({
  status,
  body: { ok: false, error: { code, message } },
  ...extra,
});

const STATUS: Record<AuthError['code'], number> = {
  CREDENCIAIS: 401,
  SEGUNDO_FATOR: 401,
  BLOQUEADO: 429,
  SENHA_FRACA: 400,
  JA_CONFIGURADO: 409,
  CONVITE_INVALIDO: 410,
  EMAIL_EM_USO: 409,
  PROIBIDO: 403,
  NAO_ENCONTRADO: 404,
  INVALIDO: 400,
};

export interface AuthRequest {
  readonly op: string;
  readonly method: string;
  readonly body: unknown;
  readonly token: string | undefined;
  readonly ip: string;
  /** Código de acesso da instalação (APP_ACCESS_CODE): exigido para criar o primeiro administrador. */
  readonly setupCode: string | null;
  readonly sessionMaxSeconds: number;
}

export async function handleAuthRequest(auth: AuthService, req: AuthRequest): Promise<AuthResult> {
  const { op, method, body, ip } = req;
  try {
    if (op === 'status') {
      if (method !== 'GET') return fail(405, 'BAD_REQUEST', 'Use GET.');
      const user = await auth.session(req.token);
      return ok({
        mode: 'login',
        needsSetup: user ? false : await auth.needsSetup(),
        user: user && publicUser(user),
      });
    }
    if (method !== 'POST') return fail(405, 'BAD_REQUEST', 'Use POST.');
    const login = (token: string) =>
      ok({ entrou: true }, { cookie: cookieFor(token, req.sessionMaxSeconds) });

    switch (op) {
      case 'setup': {
        const input = schemas.setup.parse(body);
        if (!req.setupCode || !sameSecret(input.codigo, req.setupCode))
          return fail(403, 'ACCESS_DENIED', 'Código de acesso da instalação incorreto (APP_ACCESS_CODE).');
        return login((await auth.setup(input, ip)).token);
      }
      case 'login':
        return login((await auth.login(schemas.login.parse(body), ip)).token);
      case 'convite-info': {
        const info = await auth.inviteInfo(schemas['convite-info'].parse(body).token);
        return info
          ? ok(info)
          : fail(410, 'CONVITE_INVALIDO', 'Convite inválido, usado ou vencido. Peça um novo.');
      }
      case 'convite-aceitar': {
        const { token, ...input } = schemas['convite-aceitar'].parse(body);
        return login((await auth.acceptInvite(token, input, ip)).token);
      }
    }

    // Daqui em diante, só com sessão.
    const user = await auth.session(req.token);
    if (!user)
      return fail(401, 'LOGIN_REQUIRED', 'Sua sessão terminou. Entre de novo.', { cookie: CLEAR_COOKIE });
    switch (op) {
      case 'logout':
        await auth.logout(user, ip);
        return ok({ saiu: true }, { cookie: CLEAR_COOKIE });
      case 'senha': {
        const { atual, nova } = schemas.senha.parse(body);
        await auth.changePassword(user, atual, nova, ip);
        return ok({ trocada: true });
      }
      case '2fa-iniciar':
        return ok(await auth.totpStart(user));
      case '2fa-confirmar':
        return ok(await auth.totpConfirm(user, schemas['2fa-confirmar'].parse(body).codigo, ip));
      case '2fa-desativar':
        await auth.totpDisable(user, schemas['2fa-desativar'].parse(body).senha, ip);
        return ok({ desativado: true });
      case 'convite-criar': {
        const input = schemas['convite-criar'].parse(body);
        const invite = await auth.createInvite(
          user,
          { email: input.email || undefined, cargo: input.cargo as 'admin' | 'corretor', dias: input.dias },
          ip,
        );
        return ok(invite);
      }
      case 'convites':
        return ok(await auth.listInvites(user));
      case 'convite-revogar':
        await auth.revokeInvite(user, schemas['convite-revogar'].parse(body).id, ip);
        return ok({ revogado: true });
      case 'equipe':
        return ok(await auth.listUsers(user));
      case 'equipe-ativo': {
        const { id, ativo } = schemas['equipe-ativo'].parse(body);
        await auth.setActive(user, id, ativo, ip);
        return ok({ ativo });
      }
      default:
        return fail(404, 'NOT_FOUND', 'Operação de login desconhecida.');
    }
  } catch (error) {
    if (error instanceof AuthError)
      return fail(
        STATUS[error.code],
        error.code,
        error.message,
        error.retryAfter ? { retryAfter: error.retryAfter } : {},
      );
    if (error instanceof ZodError) return fail(400, 'BAD_REQUEST', 'Dados inválidos.');
    throw error;
  }
}
