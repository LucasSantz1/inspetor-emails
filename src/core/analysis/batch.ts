import { registrableDomain } from '../domain/domain.js';
import { getHeader } from '../mime/headers.js';
import type { ParsedEmail } from '../types.js';
import { analyzeEmail, type AnalyzeOptions } from './engine.js';
import { normalizeText, stripSubjectPrefixes } from './text.js';
import type { Analysis, BatchContext } from './types.js';

const MIN_SUBJECT_KEY = 12;
const MIN_BODY_KEY = 30;
const BODY_KEY_LENGTH = 160;
const MIN_ATTACHMENT_BYTES = 2000;

/** "Impressão digital" tolerante a números variáveis (protocolos, códigos). */
function fingerprint(value: string): string {
  return normalizeText(value)
    .replace(/\d+/g, '#')
    .replace(/[^a-z#]+/g, ' ')
    .trim();
}

/** Resposta ou encaminhamento: o assunto repetido é da conversa, não de uma campanha. */
function isReply(email: ParsedEmail): boolean {
  return (
    !!getHeader(email.headers, 'in-reply-to') ||
    !!getHeader(email.headers, 'references') ||
    /^\s*(re|res|enc|fw|fwd|encaminhado|resp)\s*:/i.test(email.subject)
  );
}

function fingerprintsOf(email: ParsedEmail): string[] {
  const keys: string[] = [];
  const subject = fingerprint(stripSubjectPrefixes(email.subject));
  if (subject.length >= MIN_SUBJECT_KEY && !isReply(email)) keys.push('assunto:' + subject);
  const body = fingerprint(email.text).slice(0, BODY_KEY_LENGTH);
  if (body.length >= MIN_BODY_KEY) keys.push('texto:' + body);
  for (const a of email.attachments) {
    if (!a.mimeType.startsWith('image/') && a.name.length >= 5 && a.size > MIN_ATTACHMENT_BYTES) {
      keys.push(`anexo:${a.name.toLowerCase()}|${a.size}`);
    }
  }
  return keys;
}

/**
 * Detecta campanhas: a mesma mensagem chegando de domínios diferentes.
 * Devolve, para cada e-mail (mesma ordem), quantos domínios distintos participam.
 */
export function buildBatchContexts(emails: readonly ParsedEmail[]): BatchContext[] {
  const groups = new Map<string, Map<string, number[]>>();
  emails.forEach((email, index) => {
    if (!email.looksLikeEmail) return;
    const org = registrableDomain(email.from.domain);
    for (const key of fingerprintsOf(email)) {
      let byDomain = groups.get(key);
      if (!byDomain) groups.set(key, (byDomain = new Map()));
      const list = byDomain.get(org) ?? [];
      list.push(index);
      byDomain.set(org, list);
    }
  });

  const campaignDomains = new Array<number>(emails.length).fill(0);
  for (const byDomain of groups.values()) {
    if (byDomain.size < 2) continue;
    for (const indexes of byDomain.values()) {
      for (const i of indexes) campaignDomains[i] = Math.max(campaignDomains[i] ?? 0, byDomain.size);
    }
  }
  return campaignDomains.map((n) => ({ campaignDomains: n }));
}

/** Analisa um conjunto de e-mails considerando o contexto do lote (campanhas repetidas). */
export function analyzeBatch(
  emails: readonly ParsedEmail[],
  options: Omit<AnalyzeOptions, 'batch'> = {},
): Analysis[] {
  const contexts = buildBatchContexts(emails);
  return emails.map((email, i) => analyzeEmail(email, { ...options, batch: contexts[i] }));
}
