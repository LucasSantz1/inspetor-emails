import { analyzeBatch, parseEmail } from '@/core';
import type { InspectedEmail } from '@/services/inspection';
import { buildEml, type EmlOptions } from './eml-builder';

/** Monta e-mails já lidos e analisados, como a interface recebe. */
export function inspectedFrom(list: readonly (EmlOptions & { fileName?: string })[]): InspectedEmail[] {
  const parsed = list.map((o, i) => parseEmail(buildEml(o), o.fileName ?? `${i}.eml`));
  const analyses = analyzeBatch(parsed);
  return parsed.map((p, i) => ({
    id: String(i),
    meta: {
      id: String(i),
      folderId: 'f',
      fileName: p.fileName,
      size: p.size,
      sha256: String(i),
      dedupeKey: `sha:${i}`,
      addedAt: i,
    },
    parsed: p,
    analysis: analyses[i]!,
    searchText: '',
  }));
}
