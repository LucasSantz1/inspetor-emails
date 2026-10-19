import { formatAddress, stripSubjectPrefixes } from '@/core';
import { formatDateTime } from '@/lib/format';
import type { InspectedEmail } from '@/services/inspection';

export type ComposeMode = 'new' | 'reply' | 'replyAll' | 'forward';

export interface ComposeAttachment {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly size: number;
  readonly base64: string;
}

export interface ComposeDraft {
  readonly mode: ComposeMode;
  readonly accountId: string | null;
  readonly to: string;
  readonly cc: string;
  readonly bcc: string;
  readonly subject: string;
  readonly body: string;
  readonly attachments: readonly ComposeAttachment[];
  readonly inReplyTo?: string;
  readonly references?: readonly string[];
  /** Texto da assinatura que está no corpo (PRD-10), para trocar ao mudar de conta e achar na hora de enviar. */
  readonly signature?: string;
  /** Classificação da mensagem original — usada para alertar antes de responder a um golpe. */
  readonly originalLevel?: InspectedEmail['analysis']['level'];
}

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

/** "a@x.com, Fulano <b@y.com>; c@z.com" → lista de endereços; devolve também os inválidos. */
export function parseRecipients(value: string): { valid: string[]; invalid: string[] } {
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const raw of value.split(/[,;\n]+/)) {
    const part = raw.trim();
    if (!part) continue;
    const address = /<([^>]+)>/.exec(part)?.[1]?.trim() ?? part;
    (EMAIL_RE.test(address) ? valid : invalid).push(part);
  }
  return { valid, invalid };
}

export const emptyDraft = (accountId: string | null): ComposeDraft => ({
  mode: 'new',
  accountId,
  to: '',
  cc: '',
  bcc: '',
  subject: '',
  body: '',
  attachments: [],
});

function quote(email: InspectedEmail): string {
  const p = email.parsed;
  const header = `Em ${formatDateTime(p.date)}, ${formatAddress(p.from) || 'remetente'} escreveu:`;
  const body = p.text
    .split(/\r?\n/)
    .map((l) => `> ${l}`)
    .join('\n');
  return `\n\n${header}\n${body}`;
}

function forwardBlock(email: InspectedEmail): string {
  const p = email.parsed;
  return [
    '',
    '',
    '---------- Mensagem encaminhada ----------',
    `De: ${formatAddress(p.from)}`,
    `Data: ${formatDateTime(p.date)}`,
    `Assunto: ${p.subject}`,
    `Para: ${p.to.map(formatAddress).join(', ')}`,
    '',
    p.text,
  ].join('\n');
}

const withPrefix = (prefix: string, subject: string) => `${prefix} ${stripSubjectPrefixes(subject)}`.trim();

/** Rascunho de resposta/encaminhamento a partir de um e-mail recebido. */
export function draftFrom(
  email: InspectedEmail,
  mode: Exclude<ComposeMode, 'new'>,
  accountId: string,
  ownAddress: string,
): ComposeDraft {
  const p = email.parsed;
  const replyTarget = p.replyTo[0] ?? p.from;
  const refs = [
    ...p.headers
      .filter((h) => h.name === 'references')
      .flatMap((h) => h.value.split(/\s+/))
      .filter(Boolean),
    p.messageId,
  ].filter(Boolean);
  const me = ownAddress.toLowerCase();
  const others = [...p.to, ...p.cc].filter(
    (a) => a.address && a.address.toLowerCase() !== me && a.address !== replyTarget.address,
  );
  const base = { accountId, bcc: '', attachments: [], originalLevel: email.analysis.level } as const;

  if (mode === 'forward') {
    return {
      ...base,
      mode,
      to: '',
      cc: '',
      subject: withPrefix('Enc:', p.subject),
      body: forwardBlock(email),
    };
  }
  return {
    ...base,
    mode,
    to: formatAddress(replyTarget),
    cc: mode === 'replyAll' ? others.map(formatAddress).join(', ') : '',
    subject: withPrefix('Re:', p.subject),
    body: quote(email),
    inReplyTo: p.messageId || undefined,
    references: refs.length ? refs : undefined,
  };
}

export async function fileToAttachment(file: File): Promise<ComposeAttachment> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return {
    id: crypto.randomUUID(),
    name: file.name,
    type: file.type || 'application/octet-stream',
    size: file.size,
    base64: btoa(bin),
  };
}

/**
 * Onde inserir um bloco (ex.: imóvel do CRM) quando a pessoa ainda não posicionou o cursor:
 * logo antes do texto citado da resposta/encaminhamento, ou no fim da mensagem.
 */
export function defaultInsertPoint(body: string): number {
  // Antes da assinatura ("-- "), se houver; senão antes da citação.
  const quoted = /\n\n(-- \n|Em .+ escreveu:|---------- Mensagem encaminhada ----------)/.exec(body);
  if (!quoted) return body.length;
  // Volta sobre as quebras de linha extras antes da citação.
  let at = quoted.index;
  while (at > 0 && body[at - 1] === '\n') at--;
  return at;
}

/* ---------- assinatura (PRD-10) ---------- */

/** Separador padrão de assinatura ("-- " numa linha), reconhecido pelos programas de e-mail. */
export const signatureBlock = (text: string) => `\n\n-- \n${text.trim()}`;

/** Põe a assinatura antes do texto citado (ou no fim, numa mensagem nova). */
export function insertSignature(body: string, text: string): string {
  if (!text.trim()) return body;
  const at = defaultInsertPoint(body);
  return body.slice(0, at) + signatureBlock(text) + body.slice(at);
}

/** Troca a assinatura de uma conta pela de outra (ao mudar o "De"). */
export function replaceSignature(body: string, oldText: string | undefined, newText: string): string {
  if (oldText?.trim()) {
    const block = signatureBlock(oldText);
    const i = body.indexOf(block);
    if (i >= 0)
      return newText.trim()
        ? body.slice(0, i) + signatureBlock(newText) + body.slice(i + block.length)
        : body.slice(0, i) + body.slice(i + block.length);
  }
  return newText.trim() ? insertSignature(body, newText) : body;
}

/** Onde a assinatura está no texto (para a logo entrar logo abaixo). null se a pessoa apagou. */
export function locateSignature(
  body: string,
  text: string | undefined,
): { start: number; end: number } | null {
  if (!text?.trim()) return null;
  const block = signatureBlock(text);
  const i = body.indexOf(block);
  return i < 0 ? null : { start: i, end: i + block.length };
}
