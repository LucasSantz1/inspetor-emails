/**
 * Histórico de remetentes (SEG-05): quem já escreveu, quantas vezes, desde quando e para quem a
 * pessoa já escreveu. Cada pasta gera um resumo pequeno (guardado junto da análise, cifrado com o
 * cofre); o diretório é a soma dos resumos de todas as pastas deste navegador.
 *
 * Funções puras: sem rede e sem armazenamento.
 */
import { registrableDomain } from '../domain/domain.js';
import type { Analysis, RiskLevel } from '../analysis/types.js';
import type { ParsedEmail } from '../types.js';

/** Quantas mensagens recentes de cada remetente o resumo guarda (datas e assuntos). */
export const RECENT_PER_SENDER = 10;

export interface SenderMessage {
  /** Data da mensagem (ms) ou null quando não há data. */
  readonly date: number | null;
  readonly subject: string;
  readonly level: RiskLevel;
}

export interface SenderStats {
  /** Mensagens sem alerta (normais ou "atenção"): só elas contam como histórico de confiança. */
  readonly count: number;
  /** Mensagens marcadas como golpe, suspeito ou spam, ou que estavam na pasta de spam. */
  readonly flagged: number;
  readonly first: number | null;
  readonly last: number | null;
  /** Mensagens com SPF e DKIM aprovados pelo servidor de recebimento. */
  readonly authOk: number;
  /** As mais recentes primeiro. */
  readonly recent: readonly SenderMessage[];
}

export interface WroteToStats {
  readonly count: number;
  readonly last: number | null;
}

/** Resumo de uma pasta, ou de todas somadas (diretório). Chaves sempre em minúsculas. */
export interface SenderSummary {
  readonly from: Readonly<Record<string, SenderStats>>;
  /** Domínio registrável do remetente → quantas mensagens. */
  readonly domains: Readonly<Record<string, number>>;
  /** Endereços para quem a pessoa escreveu (pasta Enviados). */
  readonly wroteTo: Readonly<Record<string, WroteToStats>>;
}

export const EMPTY_SUMMARY: SenderSummary = { from: {}, domains: {}, wroteTo: {} };

const minDate = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.min(a, b));
const maxDate = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));
const byDateDesc = (a: SenderMessage, b: SenderMessage) => (b.date ?? 0) - (a.date ?? 0);

const authPassed = (a: Analysis) => a.auth.spf === 'pass' && a.auth.dkim === 'pass';

/** Só e-mails sem alerta viram histórico: um golpista que insiste não ganha confiança. */
export const isCleanLevel = (level: RiskLevel) => level === 'ok' || level === 'atencao';

/** Tipo da pasta para o resumo: enviados conta destinatários; spam conta tudo como alerta. */
export type FolderKind = 'normal' | 'sent' | 'junk';

export interface SummarizeInput {
  readonly parsed: ParsedEmail;
  readonly analysis: Analysis;
}

/**
 * Resume uma pasta. Na pasta de enviados, o remetente é a própria pessoa: contam os
 * destinatários (Para e Cópia), que passam a ser "pessoas para quem você já escreveu".
 */
export function summarizeFolder(
  emails: readonly SummarizeInput[],
  kind: FolderKind = 'normal',
): SenderSummary {
  const from: Record<string, SenderStats> = {};
  const domains: Record<string, number> = {};
  const wroteTo: Record<string, WroteToStats> = {};
  for (const { parsed, analysis } of emails) {
    if (!parsed.looksLikeEmail) continue;
    const date = parsed.date ? parsed.date.getTime() : null;
    if (kind === 'sent') {
      const recipients = new Set(
        [...parsed.to, ...parsed.cc].map((a) => a.address.toLowerCase()).filter(Boolean),
      );
      for (const address of recipients) {
        const prev = wroteTo[address];
        wroteTo[address] = { count: (prev?.count ?? 0) + 1, last: maxDate(prev?.last ?? null, date) };
      }
      continue;
    }
    const address = parsed.from.address.toLowerCase();
    if (!address) continue;
    const prev = from[address];
    const message: SenderMessage = { date, subject: parsed.subject, level: analysis.level };
    const clean = kind !== 'junk' && isCleanLevel(analysis.level);
    from[address] = {
      count: (prev?.count ?? 0) + (clean ? 1 : 0),
      flagged: (prev?.flagged ?? 0) + (clean ? 0 : 1),
      first: minDate(prev?.first ?? null, date),
      last: maxDate(prev?.last ?? null, date),
      authOk: (prev?.authOk ?? 0) + (authPassed(analysis) ? 1 : 0),
      recent: [...(prev?.recent ?? []), message].sort(byDateDesc).slice(0, RECENT_PER_SENDER),
    };
    const domain = registrableDomain(parsed.from.domain);
    if (domain) domains[domain] = (domains[domain] ?? 0) + 1;
  }
  return { from, domains, wroteTo };
}

/** Soma resumos de várias pastas. */
export function mergeSummaries(summaries: readonly SenderSummary[]): SenderSummary {
  const from: Record<string, SenderStats> = {};
  const domains: Record<string, number> = {};
  const wroteTo: Record<string, WroteToStats> = {};
  for (const s of summaries) {
    for (const [address, stats] of Object.entries(s.from)) {
      const prev = from[address];
      from[address] = prev
        ? {
            count: prev.count + stats.count,
            flagged: prev.flagged + stats.flagged,
            first: minDate(prev.first, stats.first),
            last: maxDate(prev.last, stats.last),
            authOk: prev.authOk + stats.authOk,
            recent: [...prev.recent, ...stats.recent].sort(byDateDesc).slice(0, RECENT_PER_SENDER),
          }
        : stats;
    }
    for (const [domain, n] of Object.entries(s.domains)) domains[domain] = (domains[domain] ?? 0) + n;
    for (const [address, stats] of Object.entries(s.wroteTo)) {
      const prev = wroteTo[address];
      wroteTo[address] = prev
        ? { count: prev.count + stats.count, last: maxDate(prev.last, stats.last) }
        : stats;
    }
  }
  return { from, domains, wroteTo };
}

/** O que se sabe do remetente de um e-mail, sem contar o próprio e-mail. */
export interface SenderHistory {
  readonly address: string;
  /** Outras mensagens sem alerta deste endereço guardadas neste navegador. */
  readonly previous: number;
  /** Outras mensagens deste endereço marcadas como golpe, suspeito ou spam. */
  readonly flaggedBefore: number;
  /** Outras mensagens do mesmo domínio (qualquer endereço). */
  readonly domainPrevious: number;
  /** Quantas vezes a pessoa escreveu para este endereço. */
  readonly wroteTo: number;
  readonly firstSeen: number | null;
  readonly lastSeen: number | null;
  /** Primeira vez: nenhum outro e-mail deste endereço e a pessoa nunca escreveu para ele. */
  readonly firstTime: boolean;
  /** Mensagens anteriores (as mais recentes primeiro), sem a atual. */
  readonly recent: readonly SenderMessage[];
}

/**
 * Histórico do remetente de um e-mail. `selfCounted`: o diretório já inclui este e-mail (a pasta
 * dele foi resumida), então ele é descontado uma vez.
 */
export function historyFor(
  directory: SenderSummary,
  email: ParsedEmail,
  level: RiskLevel,
  selfCounted = true,
): SenderHistory {
  const address = email.from.address.toLowerCase();
  const stats = address ? directory.from[address] : undefined;
  const date = email.date ? email.date.getTime() : null;
  const domain = registrableDomain(email.from.domain);
  const self = selfCounted && !!stats ? 1 : 0;
  const clean = isCleanLevel(level);
  const previous = Math.max(0, (stats?.count ?? 0) - (clean ? self : 0));
  const flaggedBefore = Math.max(0, (stats?.flagged ?? 0) - (clean ? 0 : self));
  const domainPrevious = Math.max(0, (domain ? (directory.domains[domain] ?? 0) : 0) - self);
  let skipped = !selfCounted;
  const recent = (stats?.recent ?? []).filter((m) => {
    if (!skipped && m.date === date && m.subject === email.subject) {
      skipped = true;
      return false;
    }
    return true;
  });
  const oldestRecent = recent.reduce<number | null>((acc, m) => minDate(acc, m.date), null);
  const firstSeen = !previous
    ? null
    : stats?.first === date && selfCounted
      ? oldestRecent
      : (stats?.first ?? null);
  const wroteTo = address ? (directory.wroteTo[address]?.count ?? 0) : 0;
  return {
    address,
    previous,
    flaggedBefore,
    domainPrevious,
    wroteTo,
    firstSeen,
    lastSeen: recent[0]?.date ?? null,
    firstTime: !!address && previous === 0 && flaggedBefore === 0 && wroteTo === 0,
    recent,
  };
}
