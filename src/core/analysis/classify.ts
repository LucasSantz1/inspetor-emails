import type { RiskLevel, Signal } from './types.js';

/** Limiares de classificação — centralizados para facilitar calibração futura. */
export const THRESHOLDS = {
  scamPhishingPoints: 50,
  scamPhishingWithTotal: { phishing: 30, total: 45 },
  suspiciousPhishingPoints: 20,
  suspiciousTotal: 45,
  spamPoints: 12,
  attentionTotal: 12,
  maxScore: 100,
} as const;

export interface ScoreBreakdown {
  readonly total: number;
  readonly phishing: number;
  readonly spam: number;
}

export function scoreSignals(signals: readonly Signal[]): ScoreBreakdown {
  let total = 0;
  let phishing = 0;
  let spam = 0;
  for (const s of signals) {
    total += s.points;
    if (s.category === 'phishing') phishing += s.points;
    if (s.category === 'spam') spam += s.points;
  }
  return { total, phishing, spam };
}

export function classify(breakdown: ScoreBreakdown, serverFlaggedSpam: boolean): RiskLevel {
  const t = THRESHOLDS;
  const { total, phishing, spam } = breakdown;
  if (
    phishing >= t.scamPhishingPoints ||
    (phishing >= t.scamPhishingWithTotal.phishing && total >= t.scamPhishingWithTotal.total)
  ) {
    return 'golpe';
  }
  // Muitos pontos de spam (filtro do servidor, campanha, domínio descartável) não tornam a mensagem
  // suspeita de fraude: só pontos de golpe e de cautela levam a "suspeito".
  if (phishing >= t.suspiciousPhishingPoints || total - spam >= t.suspiciousTotal) return 'suspeito';
  if (serverFlaggedSpam || spam >= t.spamPoints) return 'spam';
  if (total >= t.attentionTotal) return 'atencao';
  return 'ok';
}
