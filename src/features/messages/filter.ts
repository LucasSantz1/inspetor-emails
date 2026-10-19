import { RISK_LEVEL_ORDER, normalizeText } from '@/core';
import type { InspectedEmail } from '@/services/inspection';
import type { LevelFilter, SortMode } from '@/state/view-store';

const time = (e: InspectedEmail) => e.parsed.date?.getTime() ?? 0;
const severity = (e: InspectedEmail) => RISK_LEVEL_ORDER.indexOf(e.analysis.level);
const senderKey = (e: InspectedEmail) => normalizeText(e.parsed.from.name || e.parsed.from.address);

const COMPARATORS: Record<SortMode, (a: InspectedEmail, b: InspectedEmail) => number> = {
  risk: (a, b) => severity(a) - severity(b) || b.analysis.score - a.analysis.score || time(b) - time(a),
  newest: (a, b) => time(b) - time(a),
  oldest: (a, b) => time(a) - time(b),
  sender: (a, b) => senderKey(a).localeCompare(senderKey(b)) || time(b) - time(a),
};

export function filterAndSort(
  emails: readonly InspectedEmail[],
  { level, query, sort }: { level: LevelFilter; query: string; sort: SortMode },
): InspectedEmail[] {
  const terms = normalizeText(query).split(/\s+/).filter(Boolean);
  return emails
    .filter(
      (e) => (level === 'all' || e.analysis.level === level) && terms.every((t) => e.searchText.includes(t)),
    )
    .sort(COMPARATORS[sort]);
}
