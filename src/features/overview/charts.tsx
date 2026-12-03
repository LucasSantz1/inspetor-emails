import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { RISK_LEVEL_ORDER, RISK_LEVELS, type RiskLevel } from '@/core';
import { RISK_ICON, riskClass, riskColor } from '@/features/risk/risk-meta';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatPercent } from '@/lib/format';
import { useMediaQuery } from '@/lib/use-media-query';
import { cn } from '@/lib/utils';
import type { DayBucket, FolderOverview, SenderBucket, SignalBucket } from './aggregate';
import { ChartCard } from './chart-card';
import { ChartTooltip } from './chart-tooltip';
import { RiskLegend } from './risk-legend';

/** Empilhamento de baixo para cima: o mais grave fica no topo, mais visível. */
const STACK_ORDER: RiskLevel[] = [...RISK_LEVEL_ORDER].reverse();
const AXIS_TICK = { fill: 'var(--muted-foreground)', fontSize: 12 };
const GRID_STROKE = 'var(--border)';
const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/** Rótulo de eixo em uma única linha (o padrão do Recharts quebra textos longos). */
function SingleLineTick({
  x,
  y,
  payload,
  maxChars,
}: {
  x?: number;
  y?: number;
  payload?: { value: string };
  maxChars: number;
}) {
  const value = String(payload?.value ?? '');
  return (
    <text x={x} y={y} dy={4} textAnchor="end" fill="var(--muted-foreground)" fontSize={12}>
      <title>{value}</title>
      {truncate(value, maxChars)}
    </text>
  );
}

/* ---------- Distribuição ---------- */

export function DistributionChart({
  overview,
  onSelect,
}: {
  overview: FolderOverview;
  onSelect(level: RiskLevel): void;
}) {
  const data = RISK_LEVEL_ORDER.map((l) => ({
    level: l,
    name: RISK_LEVELS[l].shortLabel,
    value: overview.levels[l],
  })).filter((d) => d.value > 0);
  const table = (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Classificação</TableHead>
          <TableHead className="text-right">E-mails</TableHead>
          <TableHead className="text-right">%</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {RISK_LEVEL_ORDER.map((l) => (
          <TableRow key={l}>
            <TableCell>{RISK_LEVELS[l].label}</TableCell>
            <TableCell className="text-right tabular-nums">{overview.levels[l]}</TableCell>
            <TableCell className="text-right tabular-nums">
              {formatPercent(overview.levels[l], overview.total)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
  return (
    <ChartCard
      title="Distribuição por classificação"
      description="Clique em uma categoria para ver os e-mails."
      table={table}
    >
      <div className="flex flex-col items-center gap-6 sm:flex-row">
        <div className="relative size-48 shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={data}
                dataKey="value"
                nameKey="name"
                innerRadius="62%"
                outerRadius="100%"
                paddingAngle={data.length > 1 ? 2 : 0}
                stroke="var(--card)"
                strokeWidth={2}
                isAnimationActive={false}
                onClick={(_setor, indice) => {
                  const level = data[indice]?.level;
                  if (level) onSelect(level);
                }}
                className="cursor-pointer outline-none"
              >
                {data.map((d) => (
                  <Cell key={d.level} fill={riskColor(d.level)} />
                ))}
              </Pie>
              <Tooltip content={<ChartTooltip />} />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-3xl font-semibold tabular-nums">{overview.total}</span>
            <span className="text-muted-foreground text-xs">e-mails</span>
          </div>
        </div>
        <ul className="w-full space-y-1">
          {RISK_LEVEL_ORDER.map((l) => {
            const Icon = RISK_ICON[l];
            const n = overview.levels[l];
            return (
              <li key={l}>
                <button
                  type="button"
                  disabled={!n}
                  onClick={() => onSelect(l)}
                  className={cn(
                    riskClass(l),
                    'hover:bg-muted focus-visible:ring-ring flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors outline-none focus-visible:ring-2 disabled:opacity-40 disabled:hover:bg-transparent',
                  )}
                >
                  <span className="size-2.5 shrink-0 rounded-[3px] bg-(--c)" aria-hidden />
                  <Icon className="size-4 text-(--ci)" aria-hidden />
                  <span className="flex-1 text-left">{RISK_LEVELS[l].pluralLabel}</span>
                  <span className="font-medium tabular-nums">{n}</span>
                  <span className="text-muted-foreground w-10 text-right text-xs tabular-nums">
                    {formatPercent(n, overview.total)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </ChartCard>
  );
}

/* ---------- Linha do tempo ---------- */

function LevelsTable({
  rows,
  first,
  firstLabel,
}: {
  rows: (DayBucket | SenderBucket)[];
  first: (r: DayBucket | SenderBucket) => string;
  firstLabel: string;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{firstLabel}</TableHead>
          {RISK_LEVEL_ORDER.map((l) => (
            <TableHead key={l} className="text-right">
              {RISK_LEVELS[l].shortLabel}
            </TableHead>
          ))}
          <TableHead className="text-right">Total</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={first(r)}>
            <TableCell className="max-w-56 truncate">{first(r)}</TableCell>
            {RISK_LEVEL_ORDER.map((l) => (
              <TableCell key={l} className="text-right tabular-nums">
                {r[l] || '—'}
              </TableCell>
            ))}
            <TableCell className="text-right font-medium tabular-nums">{r.total}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function TimelineChart({ overview }: { overview: FolderOverview }) {
  const data = overview.byDay;
  const note = overview.undatedCount ? ` ${overview.undatedCount} sem data não aparecem.` : '';
  return (
    <ChartCard
      title="E-mails por dia"
      description={`Data de envio, horário de Brasília.${note}`}
      table={<LevelsTable rows={data} first={(r) => (r as DayBucket).label} firstLabel="Dia" />}
    >
      {data.length ? (
        <div className="space-y-3">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 8, right: 4, left: -16, bottom: 0 }} barCategoryGap="20%">
                <CartesianGrid vertical={false} stroke={GRID_STROKE} />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  tick={AXIS_TICK}
                  tickMargin={8}
                  minTickGap={12}
                />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={AXIS_TICK} width={40} />
                <Tooltip
                  content={<ChartTooltip />}
                  cursor={{ fill: 'var(--muted)', opacity: 0.6, stroke: 'none' }}
                />
                {STACK_ORDER.map((l, i) => (
                  <Bar
                    key={l}
                    dataKey={l}
                    stackId="nivel"
                    fill={riskColor(l)}
                    stroke="var(--card)"
                    strokeWidth={1}
                    maxBarSize={36}
                    radius={i === STACK_ORDER.length - 1 ? [4, 4, 0, 0] : 0}
                    isAnimationActive={false}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <RiskLegend />
        </div>
      ) : (
        <p className="text-muted-foreground py-10 text-center text-sm">Nenhum e-mail com data.</p>
      )}
    </ChartCard>
  );
}

/* ---------- Remetentes ---------- */

export function SendersChart({ overview }: { overview: FolderOverview }) {
  const wide = useMediaQuery('(min-width: 640px)');
  const data = overview.topSenders;
  const height = Math.max(160, data.length * 34 + 16);
  return (
    <ChartCard
      title="Domínios que mais enviaram"
      description="Agrupado pela organização do remetente."
      table={<LevelsTable rows={data} first={(r) => (r as SenderBucket).domain} firstLabel="Domínio" />}
    >
      <div className="space-y-3">
        <div style={{ height }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              layout="vertical"
              margin={{ top: 0, right: 12, left: 0, bottom: 0 }}
              barCategoryGap="22%"
            >
              <CartesianGrid horizontal={false} stroke={GRID_STROKE} />
              <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} tick={AXIS_TICK} />
              <YAxis
                type="category"
                dataKey="domain"
                width={wide ? 160 : 120}
                tickLine={false}
                axisLine={false}
                tick={<SingleLineTick maxChars={wide ? 24 : 17} />}
              />
              <Tooltip
                content={<ChartTooltip />}
                cursor={{ fill: 'var(--muted)', opacity: 0.6, stroke: 'none' }}
              />
              {STACK_ORDER.map((l, i) => (
                <Bar
                  key={l}
                  dataKey={l}
                  stackId="nivel"
                  fill={riskColor(l)}
                  stroke="var(--card)"
                  strokeWidth={1}
                  maxBarSize={22}
                  radius={i === STACK_ORDER.length - 1 ? [0, 4, 4, 0] : 0}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
        <RiskLegend />
      </div>
    </ChartCard>
  );
}

/* ---------- Sinais ---------- */

export function SignalsChart({ overview }: { overview: FolderOverview }) {
  const wide = useMediaQuery('(min-width: 640px)');
  const data: SignalBucket[] = overview.topSignals;
  const table = (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Sinal de alerta</TableHead>
          <TableHead className="text-right">E-mails</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.map((d) => (
          <TableRow key={d.ruleId}>
            <TableCell>{d.label}</TableCell>
            <TableCell className="text-right tabular-nums">{d.count}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
  return (
    <ChartCard
      title="Sinais de alerta mais encontrados"
      description="Quantos e-mails apresentaram cada sinal."
      table={table}
    >
      {data.length ? (
        <div style={{ height: Math.max(140, data.length * 34 + 8) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              layout="vertical"
              margin={{ top: 0, right: 36, left: 0, bottom: 0 }}
              barCategoryGap="22%"
            >
              <XAxis type="number" hide allowDecimals={false} />
              <YAxis
                type="category"
                dataKey="label"
                width={wide ? 260 : 150}
                tickLine={false}
                axisLine={false}
                tick={<SingleLineTick maxChars={wide ? 40 : 22} />}
              />
              <Tooltip
                content={<ChartTooltip />}
                cursor={{ fill: 'var(--muted)', opacity: 0.6, stroke: 'none' }}
              />
              <Bar
                dataKey="count"
                name="E-mails"
                fill="var(--chart-neutral)"
                radius={[0, 4, 4, 0]}
                maxBarSize={22}
                isAnimationActive={false}
              >
                <LabelList
                  dataKey="count"
                  position="right"
                  fill="var(--foreground)"
                  className="text-xs tabular-nums"
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="text-muted-foreground py-10 text-center text-sm">
          Nenhum sinal de alerta nesta pasta. 🎉
        </p>
      )}
    </ChartCard>
  );
}
