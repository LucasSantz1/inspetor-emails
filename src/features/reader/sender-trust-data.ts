/** Histórico e nota do remetente (SEG-05, SEG-06), separados dos componentes. */
import { useMemo } from 'react';
import {
  EMPTY_SUMMARY,
  historyFor,
  trustScore,
  type SenderHistory,
  type SenderSummary,
  type TrustScore,
} from '@/core';
import type { InspectedEmail } from '@/services/inspection';
import { useFoldersStore } from '@/state/folders-store';

export interface SenderTrust {
  readonly history: SenderHistory;
  readonly trust: TrustScore;
}

/** Calcula histórico e nota a partir do diretório; null enquanto o diretório não foi montado. */
export function senderTrustOf(directory: SenderSummary, email: InspectedEmail): SenderTrust | null {
  if (directory === EMPTY_SUMMARY || !email.parsed.from.address) return null;
  const history = historyFor(directory, email.parsed, email.analysis.level);
  return { history, trust: trustScore(email.analysis, history) };
}

export function useSenderTrust(email: InspectedEmail): SenderTrust | null {
  const directory = useFoldersStore((s) => s.senderDirectory);
  return useMemo(() => senderTrustOf(directory, email), [directory, email]);
}

const fmtMonth = (t: number) =>
  new Date(t).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric', timeZone: 'America/Sao_Paulo' });

/** Resumo de uma linha: selo, primeira vez ou quantas vezes escreveu. */
export function senderHeadline({ history, trust }: SenderTrust): string {
  if (trust.seal) return 'Remetente conhecido';
  if (history.firstTime)
    return history.domainPrevious > 0 ? 'Primeira vez deste endereço' : 'Primeira vez que escreve';
  if (history.previous > 0) {
    const since = history.firstSeen ? ` desde ${fmtMonth(history.firstSeen)}` : '';
    return `Já escreveu ${history.previous === 1 ? '1 vez' : `${history.previous} vezes`}${since}`;
  }
  if (history.flaggedBefore > 0) return 'Já mandou e-mails com alerta';
  return 'Você já escreveu para ele';
}
