import type { CrmErrorCode } from '../../src/shared/crm-api.js';

const STATUS: Record<CrmErrorCode, number> = {
  ACCESS_DENIED: 401,
  BAD_REQUEST: 400,
  HOST_NOT_ALLOWED: 403,
  AUTH_FAILED: 422,
  CONNECTION_FAILED: 502,
  TIMEOUT: 504,
  BAD_RESPONSE: 502,
  NOT_SUPPORTED: 400,
  RATE_LIMITED: 429,
  PAYLOAD_TOO_LARGE: 413,
  INTERNAL: 500,
};

/**
 * Erro das integrações, com mensagem em português pronta para a tela.
 * Nunca inclui chaves, tokens ou o endereço completo (que pode conter a chave).
 */
export class CrmError extends Error {
  constructor(
    readonly code: CrmErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CrmError';
  }
  get status(): number {
    return STATUS[this.code];
  }
}
