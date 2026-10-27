import type { AccountForRequest, IncomingProtocol } from '@/shared/mail-api';
import { accountRepository, type MailAccount } from '@/storage';

/**
 * Monta os dados de conexão só no momento da chamada. Conta guardada no servidor (login da
 * equipe): vai só o id e a senha nunca passa pelo navegador. Senão, a senha é decifrada do cofre
 * deste navegador.
 */
export async function connectionFor(account: MailAccount): Promise<AccountForRequest> {
  if (account.serverId) return { contaServidor: account.serverId };
  if (account.sharedId) return { caixaServidor: account.sharedId };
  return {
    email: account.email,
    protocol: protocolOf(account),
    imap: account.imap,
    smtp: account.smtp,
    password: await accountRepository.readPassword(account),
    allowInvalidCertificate: account.allowInvalidCertificate,
  };
}

/** Contas salvas antes do suporte a POP3 não têm o campo: são IMAP. */
export const protocolOf = (account: Pick<MailAccount, 'protocol'> | undefined): IncomingProtocol =>
  account?.protocol ?? 'imap';

export const isSeen = (flags: readonly string[] | undefined) => !!flags?.includes('\\Seen');

/** Sugestão de servidores a partir do e-mail (padrão de hospedagens cPanel). */
export function guessServers(email: string) {
  const domain = email.split('@')[1]?.trim().toLowerCase() ?? '';
  const host = domain ? `mail.${domain}` : '';
  return {
    imap: { host, port: 993, secure: true },
    smtp: { host, port: 465, secure: true },
  };
}
