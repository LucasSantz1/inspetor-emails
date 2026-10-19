import { getHeader, getHeaders, type RawHeader } from '../mime/headers.js';
import type { AuthResults } from './types.js';

/** Lê resultados de SPF/DKIM/DMARC registrados pelo servidor de recebimento. */
export function readAuthResults(headers: readonly RawHeader[]): AuthResults {
  const results = getHeaders(headers, 'authentication-results').join(' ').toLowerCase();
  const pick = (key: string) => new RegExp(`\\b${key}\\s*=\\s*([a-z]+)`).exec(results)?.[1] ?? null;
  let spf = pick('spf');
  if (!spf) {
    spf =
      /^\s*(pass|fail|softfail|neutral|none|temperror|permerror)/.exec(
        getHeader(headers, 'received-spf').toLowerCase(),
      )?.[1] ?? null;
  }
  return { spf, dkim: pick('dkim'), dmarc: pick('dmarc') };
}

/** Veredito do filtro anti-spam do servidor (SpamAssassin e afins). */
export function readServerSpam(
  headers: readonly RawHeader[],
  subject: string,
): { flagged: boolean; score: number | null } {
  const status = getHeader(headers, 'x-spam-status');
  const flagged =
    /^yes/i.test(getHeader(headers, 'x-spam-flag').trim()) ||
    /^yes/i.test(status.trim()) ||
    /^\s*\*{3}\s*spam\s*\*{3}/i.test(subject);
  const fromStatus = /score=(-?\d+(?:\.\d+)?)/i.exec(status)?.[1];
  const fromHeader = parseFloat(getHeader(headers, 'x-spam-score'));
  const score =
    fromStatus !== undefined ? parseFloat(fromStatus) : Number.isNaN(fromHeader) ? null : fromHeader;
  return { flagged, score };
}

export function declaredDkimDomains(headers: readonly RawHeader[]): string[] {
  const domains = new Set<string>();
  for (const value of getHeaders(headers, 'dkim-signature')) {
    const d = /\bd=([^;\s]+)/i.exec(value)?.[1];
    if (d) domains.add(d.toLowerCase());
  }
  return [...domains];
}
