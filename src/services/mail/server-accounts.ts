/**
 * PLT-08 no navegador: com o login da equipe, as contas de e-mail ficam no servidor (senha cifrada
 * lá) e este navegador guarda só o id. Assim a mesma pessoa encontra as contas em outro aparelho e
 * a senha não fica no navegador.
 */
import { authApi, type StoredMailAccount, type StoredMailAccountInput } from '@/services/auth/auth-api';
import type { MailAccount, MailAccountInput } from '@/storage';
import { useAuthStore } from '@/state/auth-store';

/** Login da equipe ligado e alguém dentro: as contas vão para o servidor. */
export function serverAccountsEnabled(): boolean {
  const s = useAuthStore.getState();
  return s.mode === 'login' && !!s.user && !s.user.trocarSenha;
}

type AccountFields = Pick<
  MailAccount,
  'label' | 'displayName' | 'email' | 'protocol' | 'imap' | 'smtp' | 'allowInvalidCertificate' | 'signature'
>;

export function toServerInput(
  a: AccountFields,
  extra: { id?: string; password?: string } = {},
): StoredMailAccountInput {
  return {
    ...(extra.id ? { id: extra.id } : {}),
    rotulo: a.label,
    nomeExibicao: a.displayName,
    email: a.email,
    protocol: a.protocol ?? 'imap',
    imap: a.imap,
    smtp: a.smtp,
    allowInvalidCertificate: a.allowInvalidCertificate,
    signature: a.signature ?? null,
    ...(extra.password ? { password: extra.password } : {}),
  };
}

export function localInputOf(a: MailAccount, serverId: string): MailAccountInput {
  return {
    label: a.label,
    displayName: a.displayName,
    email: a.email,
    protocol: a.protocol,
    imap: a.imap,
    smtp: a.smtp,
    allowInvalidCertificate: a.allowInvalidCertificate,
    ...(a.signature ? { signature: a.signature } : {}),
    serverId,
  };
}

export function localInputFromServer(s: StoredMailAccount): MailAccountInput {
  return {
    label: s.rotulo,
    displayName: s.nomeExibicao,
    email: s.email,
    protocol: s.protocol,
    imap: s.imap,
    smtp: s.smtp,
    allowInvalidCertificate: s.allowInvalidCertificate,
    ...(s.signature ? { signature: s.signature } : {}),
    serverId: s.id,
  };
}

export { authApi as serverAccountsApi };
