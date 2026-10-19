/**
 * Erros com contexto e sem dados pessoais (PLT-04), usados pelo servidor e pelo navegador.
 *
 * Cada erro inesperado ganha um código curto (ex.: E-7F3A2C9B) que aparece para a pessoa e no
 * registro. Quem dá suporte procura o código no registro e vê o que aconteceu, sem precisar
 * pedir print, e-mail ou senha.
 */

/** Código curto para a pessoa informar ao suporte. `prefix`: E = servidor, C = navegador. */
export function createErrorRef(prefix: 'E' | 'C'): string {
  const bytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(bytes);
  return `${prefix}-${[...bytes]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;
}

const MAX_MESSAGE = 240;

/**
 * Tira de uma mensagem de erro tudo o que pode ser dado pessoal ou segredo: e-mails, endereços,
 * IPs, números longos (CPF, telefone, conta), textos entre aspas e sequências que parecem chave.
 */
export function scrubMessage(message: unknown): string {
  let text = typeof message === 'string' ? message : message instanceof Error ? message.message : '';
  text = text
    .replace(
      /\b(senha|password|passwd|pass|token|api[_-]?key|key|chave|secret|segredo|c[oó]digo|code|auth\w*)\s*[=:]\s*\S+/gi,
      '$1=<oculto>',
    )
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<e-mail>')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '<endereço>')
    .replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '<ip>')
    .replace(/(["'«“])[^"'»”]{2,}(["'»”])/g, '$1…$2')
    .replace(/\b[A-Za-z0-9+/_=-]{24,}\b/g, '<dado>')
    .replace(/\d[\d.\-/ ]{5,}\d/g, '<número>')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > MAX_MESSAGE ? `${text.slice(0, MAX_MESSAGE)}…` : text;
}

/** Só arquivo, linha e coluna das primeiras chamadas (sem endereço completo do site). */
export function scrubStack(stack: unknown, frames = 6): string[] {
  if (typeof stack !== 'string') return [];
  return stack
    .split('\n')
    .slice(1)
    .map((line) => {
      const m = /([^/\\\s()]+\.(?:m?[jt]sx?)(?:\?[^:)]*)?):(\d+):(\d+)/.exec(line);
      const fn = /at (?:async )?([\w$.<>]+) \(/.exec(line)?.[1];
      return m ? `${fn ? `${fn} ` : ''}${m[1]!.replace(/\?.*$/, '')}:${m[2]}:${m[3]}` : '';
    })
    .filter(Boolean)
    .slice(0, frames);
}

export interface ErrorReport {
  readonly ref: string;
  readonly onde: string;
  /** Classe do erro (TypeError, MailError…). */
  readonly classe: string;
  readonly codigo?: string;
  readonly mensagem: string;
  readonly pilha: readonly string[];
}

/** Monta o registro do erro, já sem dados pessoais. */
export function buildErrorReport(ref: string, onde: string, error: unknown, codigo?: string): ErrorReport {
  const e = error instanceof Error ? error : null;
  return {
    ref,
    onde: scrubMessage(onde),
    classe: e?.name ?? typeof error,
    ...(codigo ? { codigo } : {}),
    mensagem: scrubMessage(e?.message ?? (typeof error === 'string' ? error : '')),
    pilha: scrubStack(e?.stack),
  };
}
