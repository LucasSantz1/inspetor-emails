import type { CrmErrorCode } from '@/shared/crm-api';
import type {
  ClientMailRequest,
  MailApiResult,
  MailErrorCode,
  MailOperation,
  MailResponses,
} from '@/shared/mail-api';

const ACCESS_CODE_KEY = 'inspetor:codigo-acesso';
const REQUEST_TIMEOUT_MS = 75_000;

export type ClientErrorCode = MailErrorCode | CrmErrorCode | 'UNAVAILABLE' | 'NETWORK';

/** Erro vindo da API de e-mail, com mensagem pronta para exibir. */
export class MailApiError extends Error {
  constructor(
    readonly code: ClientErrorCode,
    message: string,
    /** Código do erro no registro do servidor, quando houver. */
    readonly ref?: string,
  ) {
    super(message);
    this.name = 'MailApiError';
  }
}

export function getAccessCode(): string {
  try {
    return localStorage.getItem(ACCESS_CODE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setAccessCode(code: string): void {
  try {
    localStorage.setItem(ACCESS_CODE_KEY, code.trim());
  } catch {
    /* armazenamento indisponível */
  }
}

export type Fetcher = typeof fetch;

const sessionListeners = new Set<() => void>();
/** Avisa quando o servidor responde que a sessão terminou (login da equipe). */
export function onSessionExpired(listener: () => void): () => void {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
}

/** Cliente fino e tipado das funções /api/mail/*. */
export function callMail<Op extends MailOperation>(
  op: Op,
  body: ClientMailRequest<Op>,
  fetcher: Fetcher = fetch,
): Promise<MailResponses[Op]> {
  return callApi<MailResponses[Op]>(`/api/mail/${op}`, body, fetcher);
}

/** POST em uma rota da API do app (/api/mail/* ou /api/crm/*), com erro já traduzido. */
/**
 * `inspect` vê a resposta inteira (também a de erro) antes do resultado: o CRM usa para pegar o
 * token renovado no meio do pedido (`renovado`).
 */
export async function callApi<T>(
  path: string,
  body: unknown,
  fetcher: Fetcher = fetch,
  inspect?: (payload: Record<string, unknown>) => void,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetcher(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-access-code': getAccessCode() },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (e) {
    throw new MailApiError(
      'NETWORK',
      (e as Error)?.name === 'AbortError'
        ? 'O servidor demorou demais para responder. Tente de novo.'
        : 'Sem conexão com o servidor do app. Verifique sua internet.',
    );
  } finally {
    clearTimeout(timer);
  }

  let payload: MailApiResult<T> | null = null;
  try {
    payload = (await response.json()) as MailApiResult<T>;
  } catch {
    payload = null;
  }
  if (inspect && payload && typeof payload === 'object') {
    try {
      inspect(payload as unknown as Record<string, unknown>);
    } catch {
      /* quem inspeciona não derruba a resposta */
    }
  }
  if (!payload || typeof payload !== 'object' || !('ok' in payload)) {
    if (response.status === 413)
      throw new MailApiError('PAYLOAD_TOO_LARGE', 'Conteúdo grande demais para enviar.');
    throw new MailApiError(
      'UNAVAILABLE',
      'As funções do servidor não estão disponíveis neste endereço. Elas funcionam no servidor próprio (Docker ou “npm start”), na Vercel ou com “npm run dev”.',
    );
  }
  if (!payload.ok) {
    const { code, message, ref } = payload.error;
    if (code === 'LOGIN_REQUIRED') sessionListeners.forEach((l) => l());
    // O código leva o suporte direto ao registro do erro no servidor (PLT-04).
    throw new MailApiError(code, ref ? `${message} Código para o suporte: ${ref}.` : message, ref);
  }
  return payload.data;
}
