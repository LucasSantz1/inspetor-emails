import { useMemo } from 'react';
import { FileWarningIcon, MailIcon, PaperclipIcon, LanguagesIcon } from 'lucide-react';
import { RISK_LEVELS, type RiskLevel } from '@/core';
import { Card } from '@/components/ui/card';
import { RISK_ICON, riskClass } from '@/features/risk/risk-meta';
import { formatPercent } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { InspectedEmail } from '@/services/inspection';
import { useViewStore } from '@/state/view-store';
import { buildOverview } from './aggregate';
import { DistributionChart, SendersChart, SignalsChart, TimelineChart } from './charts';

interface StatProps {
  label: string;
  value: number;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  level?: RiskLevel;
  onClick?: () => void;
}

function Stat({ label, value, hint, icon: Icon, level, onClick }: StatProps) {
  const Comp = onClick ? 'button' : 'div';
  return (
    <Card className={cn('gap-0 overflow-hidden py-0', level && riskClass(level))}>
      <Comp
        type={onClick ? 'button' : undefined}
        onClick={onClick}
        className={cn(
          'flex h-full flex-col gap-2 border-l-4 border-l-transparent p-4 text-left outline-none',
          level && 'border-l-(--c)',
          onClick &&
            'hover:bg-muted/50 focus-visible:ring-ring transition-colors focus-visible:ring-2 focus-visible:ring-inset',
        )}
      >
        <span className="text-muted-foreground flex items-center gap-1.5 text-sm">
          <Icon className={cn('size-4', level && 'text-(--ci)')} />
          {label}
        </span>
        <span className="text-3xl font-semibold tracking-tight tabular-nums">
          {value.toLocaleString('pt-BR')}
        </span>
        {hint && <span className="text-muted-foreground text-xs">{hint}</span>}
      </Comp>
    </Card>
  );
}

export function OverviewView({ emails }: { emails: readonly InspectedEmail[] }) {
  const overview = useMemo(() => buildOverview(emails), [emails]);
  const showMessages = useViewStore((s) => s.showMessages);
  const { levels, total } = overview;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <Stat
          label="E-mails"
          value={total}
          icon={MailIcon}
          hint="nesta pasta"
          onClick={() => showMessages('all')}
        />
        {(['golpe', 'suspeito', 'spam', 'ok'] as const).map((l) => (
          <Stat
            key={l}
            label={RISK_LEVELS[l].pluralLabel}
            value={levels[l]}
            level={l}
            icon={RISK_ICON[l]}
            hint={`${formatPercent(levels[l], total)} do total`}
            onClick={() => showMessages(l)}
          />
        ))}
        <Stat
          label="Precisam de atenção"
          value={overview.flagged + levels.atencao}
          icon={FileWarningIcon}
          hint={`${overview.withAttachments} com anexo · ${overview.idnSenders} domínio especial`}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <DistributionChart overview={overview} onSelect={(l) => showMessages(l)} />
        <TimelineChart overview={overview} />
        <SendersChart overview={overview} />
        <SignalsChart overview={overview} />
      </div>

      {overview.idnSenders > 0 && (
        <p className="text-muted-foreground flex items-center gap-2 text-sm">
          <LanguagesIcon className="size-4" />
          {overview.idnSenders} remetente(s) usam domínio com acento ou outro alfabeto — o nome legível
          aparece em cada e-mail.
        </p>
      )}
      <p className="text-muted-foreground flex items-center gap-2 text-xs">
        <PaperclipIcon className="size-3.5" />A classificação é automática e não é garantia. Na dúvida,
        confirme pelo site ou telefone oficial.
      </p>
    </div>
  );
}
