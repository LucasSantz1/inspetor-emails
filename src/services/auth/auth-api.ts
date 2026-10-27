/**
 * Cliente do login da equipe (`/api/auth/*`). O token da sessão nunca passa por aqui: ele fica
 * num cookie HttpOnly que o navegador envia sozinho.
 */
import { MailApiError } from '@/services/mail/api-client';

import type { Cargo, Permissao } from '@/shared/permissions';
import type { ServerEndpoint } from '@/shared/mail-api';
import type {
  ComplianceRow,
  ConversationState,
  ConversationStatus,
  Note,
  PendingMention,
  SharedInboxInput,
  StoredSharedInbox,
  VaultPolicy,
} from '@/shared/team-api';
import type { ThemeManifest } from '@/themes';

export type { Cargo, Permissao };

export interface AuthUser {
  readonly id: string;
  readonly nome: string;
  readonly usuario: string;
  readonly email: string | null;
  readonly cargo: Cargo;
  readonly empresa: string;
  readonly segundoFator: boolean;
  /** Entrou com a senha temporária: precisa criar a própria antes de usar o app. */
  readonly trocarSenha: boolean;
  /** O que o cargo permite (a tela esconde o resto; o servidor confere em cada pedido). */
  readonly permissoes?: readonly Permissao[];
}

/** Um registro da trilha de auditoria. */
export interface AuditEntry {
  readonly id: string;
  readonly acao: string;
  readonly quando: number;
  readonly pessoaId: string | null;
  readonly pessoa: string | null;
  readonly alvo: string | null;
  readonly detalhes: Record<string, unknown>;
  readonly ip: string | null;
}

/** Conta de e-mail guardada no servidor (sem a senha). */
export interface StoredMailAccount {
  readonly id: string;
  readonly rotulo: string;
  readonly nomeExibicao: string;
  readonly email: string;
  readonly protocol: 'imap' | 'pop3';
  readonly imap: ServerEndpoint;
  readonly smtp: ServerEndpoint;
  readonly allowInvalidCertificate: boolean;
  readonly signature: { text: string; withLogo: boolean } | null;
  readonly atualizadoEm: number;
}

export type StoredMailAccountInput = Omit<StoredMailAccount, 'id' | 'atualizadoEm'> & {
  readonly id?: string;
  readonly password?: string;
};

/**
 * Por que o login da equipe (Equipe, Trilha de auditoria, Minha conta) está desligado:
 * - `sem-banco`: o servidor não tem `DATABASE_URL`;
 * - `banco-indisponivel`: tem, mas não conseguiu conectar (o detalhe diz o erro, sem a senha);
 * - `sem-servidor`: o site está sem o servidor do app (ex.: só os arquivos) ou ele não respondeu.
 */
export type LoginOffReason = 'sem-banco' | 'banco-indisponivel' | 'sem-servidor';

export type AuthStatus =
  | { readonly mode: 'codigo'; readonly motivo?: LoginOffReason; readonly detalhe?: string }
  | { readonly mode: 'login'; readonly needsSetup: boolean; readonly user: AuthUser | null };

export interface TeamMember {
  readonly id: string;
  readonly nome: string;
  readonly usuario: string;
  readonly email: string | null;
  readonly cargo: Cargo;
  readonly ativo: boolean;
  readonly segundoFator: boolean;
  readonly aguardandoPrimeiroAcesso: boolean;
  readonly ultimoAcesso: number | null;
}

/** Usuário e senha temporária para passar à pessoa (aparecem uma vez só). */
export interface TemporaryAccess {
  readonly usuario: string;
  readonly senhaTemporaria: string;
}

/** Integração de CRM da empresa (INT-05), como o servidor devolve: sem os segredos. */
export interface StoredCrmIntegration {
  readonly id: string;
  readonly provider: string;
  readonly label: string;
  readonly settings: Record<string, string>;
  readonly secretKeys: string[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface StoredCrmIntegrationInput {
  readonly id?: string;
  readonly provider: string;
  readonly label: string;
  readonly settings: Readonly<Record<string, string>>;
  readonly secrets?: Readonly<Record<string, string>>;
  readonly clearSecrets?: readonly string[];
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
      return { mode: 'codigo', motivo: 'sem-servidor' };
    }
  },
  setup: (input: { empresa: string; nome: string; usuario: string; senha: string; codigo: string }) =>
    call<{ entrou: true }>('setup', input),
  login: (input: { usuario: string; senha: string; codigo?: string }) =>
    call<{ entrou: true }>('login', input),
  logout: () => call<{ saiu: true }>('logout', {}),
  firstPassword: (nova: string) => call('senha-inicial', { nova }),
  changePassword: (atual: string, nova: string) => call('senha', { atual, nova }),
  totpStart: () => call<{ secret: string; uri: string }>('2fa-iniciar', {}),
  totpConfirm: (codigo: string) => call<{ recoveryCodes: string[] }>('2fa-confirmar', { codigo }),
  totpDisable: (senha: string) => call('2fa-desativar', { senha }),
  team: () => call<TeamMember[]>('equipe', {}),
  addPerson: (input: { nome: string; usuario: string; cargo: Cargo; email?: string }) =>
    call<TemporaryAccess & { id: string }>('equipe-criar', input),
  resetPassword: (id: string) => call<TemporaryAccess>('equipe-senha', { id }),
  resetTwoFactor: (id: string) => call('equipe-2fa', { id }),
  setActive: (id: string, ativo: boolean) => call('equipe-ativo', { id, ativo }),
  setRole: (id: string, cargo: Cargo) => call('equipe-cargo', { id, cargo }),
  audit: (filtro: { usuarioId?: string; acao?: string; limite?: number } = {}) =>
    call<AuditEntry[]>('auditoria', filtro),
  mailAccounts: () => call<StoredMailAccount[]>('contas-email', {}),
  saveMailAccount: (input: StoredMailAccountInput) => call<{ id: string }>('conta-email-salvar', input),
  removeMailAccount: (id: string) => call('conta-email-remover', { id }),
  crmIntegrations: () => call<StoredCrmIntegration[]>('integracoes-crm', {}),
  saveCrmIntegration: (input: StoredCrmIntegrationInput) =>
    call<StoredCrmIntegration>('integracao-crm-salvar', input),
  removeCrmIntegration: (id: string) => call('integracao-crm-remover', { id }),
  revealCrmSecret: (id: string, campo: string) =>
    call<{ valor: string | null }>('integracao-crm-chave', { id, campo }),

  // Caixa da equipe (PRD-02) e notas (PRD-03)
  sharedInboxes: () => call<StoredSharedInbox[]>('caixas', {}),
  saveSharedInbox: (input: SharedInboxInput) => call<{ id: string }>('caixa-salvar', input),
  removeSharedInbox: (id: string) => call('caixa-remover', { id }),
  conversations: (caixa: string) => call<ConversationState[]>('conversas', { caixa }),
  updateConversation: (
    caixa: string,
    chave: string,
    patch: { status?: ConversationStatus; responsavelId?: string | null },
  ) => call<ConversationState>('conversa', { caixa, chave, ...patch }),
  replying: (caixa: string, chave: string, ativo: boolean) =>
    call<ConversationState>('conversa-respondendo', { caixa, chave, ativo }),
  notes: (caixa: string, chave: string) => call<Note[]>('notas', { caixa, chave }),
  addNote: (caixa: string, chave: string, texto: string) => call<Note>('nota-criar', { caixa, chave, texto }),
  removeNote: (id: string) => call('nota-apagar', { id }),
  mentions: () => call<PendingMention[]>('mencoes', {}),

  // Empresa: tema (PLT-16) e política do cofre (SEC-10)
  company: () =>
    call<{ tema: ThemeManifest | null; temaAtualizadoEm: number | null; politica: VaultPolicy }>(
      'empresa',
      {},
    ),
  setCompanyTheme: (tema: ThemeManifest | null) =>
    call<{ tema: ThemeManifest | null }>('empresa-tema', { tema }),
  setVaultPolicy: (p: { exigirCofre: boolean; bloqueioMaxMin: number | null }) =>
    call<VaultPolicy>('empresa-politica', p),
  reportVault: (r: { dispositivo: string; navegador: string; cofre: boolean; bloqueioMin: number }) =>
    call<{ cumpre: boolean; politica: VaultPolicy }>('cofre-situacao', r),
  vaultCompliance: () => call<{ politica: VaultPolicy; pessoas: ComplianceRow[] }>('cofre-relatorio', {}),
};

/** Sugestão de usuário a partir do nome: "Ana Souza" → "ana.souza". */
export function suggestUsername(nome: string): string {
  const parts = nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '';
  const name = parts.length > 1 ? `${parts[0]}.${parts[parts.length - 1]}` : parts[0]!;
  return name.slice(0, 40);
}
