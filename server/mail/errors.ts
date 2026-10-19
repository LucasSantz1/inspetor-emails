import type { MailErrorCode } from '../../src/shared/mail-api.js';

const STATUS: Record<MailErrorCode, number> = {
  ACCESS_DENIED: 401,
  LOGIN_REQUIRED: 401,
  TROCAR_SENHA: 403,
  BAD_REQUEST: 400,
  HOST_NOT_ALLOWED: 403,
  AUTH_FAILED: 422,
  CONNECTION_FAILED: 502,
  TLS_FAILED: 502,
  TIMEOUT: 504,
  MAILBOX_NOT_FOUND: 404,
  SEND_FAILED: 502,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  NOT_FOUND: 404,
  INTERNAL: 500,
};

/** Erro com código estável (o front-end traduz para a mensagem certa). */
export class MailError extends Error {
  constructor(
    readonly code: MailErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'MailError';
  }
  get status(): number {
    return STATUS[this.code];
  }
}

interface ErrorLike {
  code?: string;
  message?: string;
  authenticationFailed?: boolean;
  responseCode?: number;
  responseText?: string;
  serverResponseCode?: string;
  response?: string;
}

const TLS_CODES = new Set([
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'ERR_SSL_WRONG_VERSION_NUMBER',
]);

/**
 * Converte erros do imapflow/nodemailer/Node em `MailError` com mensagens em português.
 * Nunca inclui a senha nem dados da conta na mensagem.
 */
export function toMailError(error: unknown, context: 'imap' | 'pop3' | 'smtp'): MailError {
  if (error instanceof MailError) return error;
  const e = (error ?? {}) as ErrorLike;
  const server = {
    imap: 'servidor de recebimento (IMAP)',
    pop3: 'servidor de recebimento (POP3)',
    smtp: 'servidor de envio (SMTP)',
  }[context];
  const code = e.code ?? '';
  if (
    e.authenticationFailed ||
    code === 'EAUTH' ||
    e.serverResponseCode === 'AUTHENTICATIONFAILED' ||
    e.responseCode === 535
  ) {
    return new MailError('AUTH_FAILED', `Usuário ou senha recusados pelo ${server}.`);
  }
  if (TLS_CODES.has(code) || /certificate|self.signed|wrong version number/i.test(e.message ?? '')) {
    return new MailError(
      'TLS_FAILED',
      `O certificado de segurança do ${server} não é válido para esse endereço. Confira o nome do servidor ou a porta/segurança.`,
    );
  }
  if (
    code === 'ETIMEDOUT' ||
    code === 'ETIMEOUT' ||
    code === 'CONNECT_TIMEOUT' ||
    code === 'GREETING_TIMEOUT' ||
    /timed? ?out/i.test(e.message ?? '')
  ) {
    return new MailError('TIMEOUT', `O ${server} demorou demais para responder.`);
  }
  if (
    [
      'ECONNREFUSED',
      'ENOTFOUND',
      'EAI_AGAIN',
      'ECONNRESET',
      'EHOSTUNREACH',
      'ECONNECTION',
      'ESOCKET',
      'NoConnection',
    ].includes(code)
  ) {
    return new MailError(
      'CONNECTION_FAILED',
      `Não foi possível conectar ao ${server}. Confira endereço e porta.`,
    );
  }
  if (context === 'smtp' && (code === 'EENVELOPE' || code === 'EMESSAGE')) {
    return new MailError(
      'SEND_FAILED',
      `O ${server} recusou a mensagem: ${e.response ?? e.message ?? 'motivo não informado'}`.slice(0, 400),
    );
  }
  return new MailError(
    context === 'smtp' ? 'SEND_FAILED' : 'INTERNAL',
    `Falha no ${server}: ${(e.responseText ?? e.message ?? 'erro desconhecido').slice(0, 300)}`,
  );
}
