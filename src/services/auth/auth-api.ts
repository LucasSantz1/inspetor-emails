/**
 * Cliente do login da equipe (`/api/auth/*`). O token da sessão nunca passa por aqui: ele fica
 * num cookie HttpOnly que o navegador envia sozinho.
 */
import { MailApiError } from '@/services/mail/api-client';

export type Cargo = 'admin' | 'gestor' | 'corretor' | 'auditor';

export interface AuthUser {
  readonly id: string;
  readonly nome: string;
  readonly email: string;
  readonly cargo: Cargo;
  readonly empresa: string;
  readonly segundoFator: boolean;
}

export type AuthStatus =
  | { readonly mode: 'codigo' }
  | { readonly mode: 'login'; readonly needsSetup: boolean; readonly user: AuthUser | null };

export interface TeamMember {
  readonly id: string;
  readonly nome: string;
  readonly email: string;
  readonly cargo: Cargo;
  readonly ativo: boolean;
  readonly segundoFator: boolean;
  readonly ultimoAcesso: number | null;
}

export interface InviteSummary {
  readonly id: string;
  readonly email: string | null;
  readonly cargo: Cargo;
  readonly criadoEm: number;
  readonly expiraEm: number;
  readonly situacao: 'pendente' | 'usado' | 'expirado' | 'revogado';
}

export class AuthApiError extends MailApiError {}

async function call<T>(op: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/auth/${op}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch {
    throw new AuthApiError('NETWORK', 'Sem conexão com o servidor do app.');
  }
  let payload: { ok: boolean; data?: T; error?: { code: string; message: string } } | null = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!payload) throw new AuthApiError('UNAVAILABLE', 'O servidor do app não respondeu.');
  if (!payload.ok)
    throw new AuthApiError(
      (payload.error?.code ?? 'INTERNAL') as never,
      payload.error?.message ?? 'Erro no servidor.',
    );
  return payload.data as T;
}

export const authApi = {
  /** Sem servidor (site estático) ou servidor antigo: modo código de acesso. */
  async status(): Promise<AuthStatus> {
    try {
      return await call<AuthStatus>('status');
    } catch {
      return { mode: 'codigo' };
    }
  },
  setup: (input: { empresa: string; nome: string; email: string; senha: string; codigo: string }) =>
    call<{ entrou: true }>('setup', input),
  login: (input: { email: string; senha: string; codigo?: string }) => call<{ entrou: true }>('login', input),
  logout: () => call<{ saiu: true }>('logout', {}),
  changePassword: (atual: string, nova: string) => call('senha', { atual, nova }),
  totpStart: () => call<{ secret: string; uri: string }>('2fa-iniciar', {}),
  totpConfirm: (codigo: string) => call<{ recoveryCodes: string[] }>('2fa-confirmar', { codigo }),
  totpDisable: (senha: string) => call('2fa-desativar', { senha }),
  team: () => call<TeamMember[]>('equipe', {}),
  setActive: (id: string, ativo: boolean) => call('equipe-ativo', { id, ativo }),
  invites: () => call<InviteSummary[]>('convites', {}),
  createInvite: (input: { email?: string; cargo: Cargo; dias: number }) =>
    call<{ id: string; token: string; expiraEm: number }>('convite-criar', input),
  revokeInvite: (id: string) => call('convite-revogar', { id }),
  inviteInfo: (token: string) =>
    call<{ email: string | null; cargo: Cargo; empresa: string; expiraEm: number }>('convite-info', {
      token,
    }),
  acceptInvite: (input: { token: string; nome: string; email: string; senha: string }) =>
    call<{ entrou: true }>('convite-aceitar', input),
};

/** Link de convite: o token vai depois do `#`, que o navegador não envia ao servidor nem aos registros. */
export const inviteLink = (token: string, origin = location.origin) => `${origin}/#convite=${token}`;

export function inviteTokenFromHash(hash = location.hash): string | null {
  const m = /^#convite=([\w-]{20,200})$/.exec(hash);
  return m ? m[1]! : null;
}
