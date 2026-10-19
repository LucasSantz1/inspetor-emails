import { RISK_LEVEL_ORDER, RULE_LABELS, hostToUnicode, registrableDomain, type RiskLevel } from '@/core';
import { dayKey, dayLabel } from '@/lib/format';
import type { InspectedEmail } from '@/services/inspection';

export type LevelRecord = Record<RiskLevel, number>;
const emptyLevels = (): LevelRecord => ({ golpe: 0, suspeito: 0, spam: 0, atencao: 0, ok: 0 });

export interface DayBucket extends LevelRecord {
  readonly key: string;
  readonly label: string;
  readonly total: number;
}

export interface SenderBucket extends LevelRecord {
  readonly domain: string;
  readonly total: number;
}

export interface SignalBucket {
  readonly ruleId: string;
  readonly label: string;
  readonly count: number;
}

export interface FolderOverview {
  readonly total: number;
  readonly levels: LevelRecord;
  readonly flagged: number;
  readonly byDay: DayBucket[];
  readonly undatedCount: number;
  readonly topSenders: SenderBucket[];
  readonly topSignals: SignalBucket[];
  readonly idnSenders: number;
  readonly withAttachments: number;
}

const MAX_SENDERS = 8;
const MAX_SIGNALS = 8;
export const OTHERS_LABEL = 'Outros';

/** Agregações para o painel — função pura, fácil de testar e de estender. */
export function buildOverview(emails: readonly InspectedEmail[]): FolderOverview {
  const levels = emptyLevels();
  const days = new Map<string, LevelRecord>();
  const senders = new Map<string, LevelRecord>();
  const signals = new Map<string, number>();
  let undatedCount = 0;
  let idnSenders = 0;
  let withAttachments = 0;

  for (const { parsed, analysis } of emails) {
    const level = analysis.level;
    levels[level]++;
    if (parsed.date) {
      const key = dayKey(parsed.date);
      const rec = days.get(key) ?? emptyLevels();
      rec[level]++;
      days.set(key, rec);
    } else {
      undatedCount++;
    }
    const domain = parsed.from.domain
      ? hostToUnicode(registrableDomain(parsed.from.domain))
      : '(sem remetente)';
    const s = senders.get(domain) ?? emptyLevels();
    s[level]++;
    senders.set(domain, s);
    for (const ruleId of new Set(analysis.signals.filter((x) => x.points > 0).map((x) => x.ruleId))) {
      signals.set(ruleId, (signals.get(ruleId) ?? 0) + 1);
    }
    if (parsed.fromDomain.isIdn) idnSenders++;
    if (parsed.attachments.length) withAttachments++;
  }

  const sum = (r: LevelRecord) => RISK_LEVEL_ORDER.reduce((n, l) => n + r[l], 0);
  const byDay = [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, r]) => ({ key, label: dayLabel(key), ...r, total: sum(r) }));

  const sortedSenders = [...senders.entries()]
    .map(([domain, r]) => ({ domain, ...r, total: sum(r) }))
    .sort((a, b) => b.total - a.total || a.domain.localeCompare(b.domain));
  const topSenders = sortedSenders.slice(0, MAX_SENDERS);
  const rest = sortedSenders.slice(MAX_SENDERS);
  if (rest.length) {
    const other = emptyLevels();
    for (const r of rest) for (const l of RISK_LEVEL_ORDER) other[l] += r[l];
    topSenders.push({ domain: `${OTHERS_LABEL} (${rest.length} domínios)`, ...other, total: sum(other) });
  }

  const topSignals = [...signals.entries()]
    .map(([ruleId, count]) => ({ ruleId, label: RULE_LABELS[ruleId] ?? ruleId, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, MAX_SIGNALS);

  return {
    total: emails.length,
    levels,
    flagged: levels.golpe + levels.suspeito + levels.spam,
    byDay,
    undatedCount,
    topSenders,
    topSignals,
    idnSenders,
    withAttachments,
  };
}
