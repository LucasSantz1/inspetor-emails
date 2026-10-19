import { RISK_LEVELS, type RiskLevel } from '@/core';

interface Row {
  name?: string | number;
  value?: number | string | (number | string)[];
  dataKey?: string | number | ((obj: unknown) => unknown);
  color?: string;
  payload?: unknown;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: Row[];
  label?: string | number;
  /** Rótulo do total (omitido se houver só uma série). */
  totalLabel?: string;
  hideZero?: boolean;
}

/** Tooltip no estilo shadcn: título, uma linha por série e total. */
export function ChartTooltip({
  active,
  payload,
  label,
  totalLabel = 'Total',
  hideZero = true,
}: ChartTooltipProps) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter((p) => !hideZero || Number(p.value) > 0);
  const total = rows.reduce((n, p) => n + Number(p.value ?? 0), 0);
  return (
    <div className="bg-popover text-popover-foreground min-w-40 rounded-lg border px-3 py-2 text-xs shadow-md">
      {label !== undefined && <p className="mb-1.5 font-medium">{label}</p>}
      <ul className="space-y-1">
        {[...rows].reverse().map((p) => {
          const key = String(p.dataKey ?? p.name);
          const name = key in RISK_LEVELS ? RISK_LEVELS[key as RiskLevel].shortLabel : String(p.name ?? key);
          return (
            <li key={key} className="flex items-center gap-2">
              <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: p.color }} aria-hidden />
              <span className="text-muted-foreground flex-1">{name}</span>
              <span className="font-mono font-medium tabular-nums">
                {Number(p.value).toLocaleString('pt-BR')}
              </span>
            </li>
          );
        })}
      </ul>
      {rows.length > 1 && (
        <p className="mt-1.5 flex justify-between border-t pt-1.5 font-medium">
          <span>{totalLabel}</span>
          <span className="font-mono tabular-nums">{total.toLocaleString('pt-BR')}</span>
        </p>
      )}
    </div>
  );
}
