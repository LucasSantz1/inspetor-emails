import { RISK_LEVEL_ORDER, RISK_LEVELS, type RiskLevel } from '@/core';
import { RISK_ICON, riskClass } from '@/features/risk/risk-meta';
import { cn } from '@/lib/utils';

/** Legenda dos níveis com ícone + rótulo (identidade nunca só pela cor). */
export function RiskLegend({
  levels = RISK_LEVEL_ORDER,
  className,
}: {
  levels?: readonly RiskLevel[];
  className?: string;
}) {
  return (
    <ul className={cn('text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs', className)}>
      {levels.map((l) => {
        const Icon = RISK_ICON[l];
        return (
          <li key={l} className={cn(riskClass(l), 'flex items-center gap-1.5')}>
            <span className="size-2.5 rounded-[3px] bg-(--c)" aria-hidden />
            <Icon className="size-3 text-(--ci)" aria-hidden />
            {RISK_LEVELS[l].shortLabel}
          </li>
        );
      })}
    </ul>
  );
}
