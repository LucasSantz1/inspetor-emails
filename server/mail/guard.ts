import { lookup } from 'node:dns/promises';
import type { ServerEndpoint } from '../../src/shared/mail-api.js';
import { sameSecret } from '../security/access-gate.js';
import { isBlockedAddress } from '../security/ip-ranges.js';
import type { ServerConfig } from './config.js';
import { MailError } from './errors.js';

const IMAP_PORTS = new Set([993, 143]);
const SMTP_PORTS = new Set([465, 587, 25, 2525]);
const POP3_PORTS = new Set([995, 110]);

/**
 * Confere o código de acesso da equipe em tempo constante. O bloqueio por tentativas fica no
 * portão da aplicação (`server/security/access-gate.ts`), que roda antes desta checagem.
 */
export function checkAccess(config: ServerConfig, provided: string | undefined): void {
  if (!config.requireAccessCode && !config.accessCode) return;
  if (!config.accessCode) {
    throw new MailError(
      'ACCESS_DENIED',
      'O servidor não tem código de acesso configurado (variável APP_ACCESS_CODE).',
    );
  }
  // Compara os resumos SHA-256: tempo constante e sem revelar o tamanho do código.
  if (!provided || !sameSecret(provided, config.accessCode)) {
    throw new MailError('ACCESS_DENIED', 'Código de acesso inválido.');
  }
}

export function hostMatches(host: string, patterns: readonly string[]): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  return patterns.some((p) => (p.startsWith('*.') ? h.endsWith(p.slice(1)) || h === p.slice(2) : h === p));
}

/**
 * Endereços que nunca devem ser alcançados a partir do servidor (proteção contra SSRF).
 * A tabela completa e as formas de IPv4 dentro de IPv6 ficam em `server/security/ip-ranges.ts`.
 */
export function isPrivateAddress(ip: string): boolean {
  return isBlockedAddress(ip);
}

export interface ResolvedEndpoint {
  /** Endereço IP já validado (evita troca de DNS entre a checagem e a conexão). */
  readonly address: string;
  /** Nome original, usado para validar o certificado TLS (SNI). */
  readonly servername: string;
  readonly port: number;
  readonly secure: boolean;
  readonly user: string;
}

export async function resolveEndpoint(
  config: ServerConfig,
  endpoint: ServerEndpoint,
  kind: 'imap' | 'pop3' | 'smtp',
): Promise<ResolvedEndpoint> {
  const host = endpoint.host.toLowerCase();
  const ports = { imap: IMAP_PORTS, pop3: POP3_PORTS, smtp: SMTP_PORTS }[kind];
  if (!ports.has(endpoint.port) && !config.allowPrivateHosts) {
    throw new MailError(
      'HOST_NOT_ALLOWED',
      `Porta ${endpoint.port} não é permitida para ${kind.toUpperCase()}.`,
    );
  }
  if (config.allowedHosts.length && !hostMatches(host, config.allowedHosts)) {
    throw new MailError(
      'HOST_NOT_ALLOWED',
      `O servidor “${host}” não está na lista de servidores permitidos (MAIL_ALLOWED_HOSTS).`,
    );
  }
  let address: string;
  try {
    const results = await lookup(host, { all: true, verbatim: true });
    if (!results.length) throw new Error('sem endereço');
    if (!config.allowPrivateHosts && results.some((r) => isPrivateAddress(r.address))) {
      throw new MailError(
        'HOST_NOT_ALLOWED',
        `O servidor “${host}” aponta para uma rede interna e foi bloqueado.`,
      );
    }
    address = (results.find((r) => r.family === 4) ?? results[0]!).address;
  } catch (e) {
    if (e instanceof MailError) throw e;
    throw new MailError('CONNECTION_FAILED', `Servidor “${host}” não encontrado. Confira o endereço.`);
  }
  return { address, servername: host, port: endpoint.port, secure: endpoint.secure, user: endpoint.user };
}
