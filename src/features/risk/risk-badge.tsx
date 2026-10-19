import { RISK_LEVELS, type RiskLevel } from '@/core';
import { cn } from '@/lib/utils';
import { RISK_ICON, riskClass } from './risk-meta';

interface RiskBadgeProps {
  level: RiskLevel;
  score?: number;
  className?: string;
  size?: 'sm' | 'md';
}

/** Etiqueta de risco: sempre ícone + texto (a cor nunca é o único indicador). */
export function RiskBadge({ level, score, className, size = 'sm' }: RiskBadgeProps) {
  const Icon = RISK_ICON[level];
  return (
    <span
      className={cn(
        riskClass(level),
        'inline-flex items-center gap-1 rounded-md border border-(--c)/40 bg-(--cs) font-medium whitespace-nowrap text-(--ci)',
        size === 'sm' ? 'px-1.5 py-0.5 text-xs [&>svg]:size-3' : 'px-2 py-1 text-sm [&>svg]:size-4',
        className,
      )}
    >
      <Icon aria-hidden />
      {RISK_LEVELS[level].shortLabel}
      {score !== undefined && level !== 'ok' && <span className="tabular-nums opacity-80">· {score}</span>}
    </span>
  );
}
