import { RISK_LEVEL_ORDER, RISK_LEVELS } from '@/core';
import type { LevelCounts } from '@/storage';
import { cn } from '@/lib/utils';
import { riskColor } from './risk-meta';

/** Barra fina empilhada com a proporção de cada nível (usada na barra lateral). */
export function LevelBar({ counts, className }: { counts: LevelCounts; className?: string }) {
  const total = RISK_LEVEL_ORDER.reduce((n, l) => n + (counts[l] ?? 0), 0);
  if (!total) return null;
  const label = RISK_LEVEL_ORDER.filter((l) => counts[l])
    .map((l) => `${counts[l]} ${RISK_LEVELS[l].shortLabel.toLowerCase()}`)
    .join(', ');
  return (
    <div
      className={cn('flex h-1.5 w-full gap-px overflow-hidden rounded-full', className)}
      role="img"
      aria-label={label}
    >
      {RISK_LEVEL_ORDER.map((l) =>
        counts[l] ? (
          <span key={l} style={{ flexGrow: counts[l], background: riskColor(l) }} className="h-full" />
        ) : null,
      )}
    </div>
  );
}
