import { useState, type ReactNode } from 'react';
import { BarChart3Icon, TableIcon } from 'lucide-react';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface ChartCardProps {
  title: string;
  description?: ReactNode;
  /** Versão em tabela dos mesmos dados (acessibilidade e leitura precisa). */
  table: ReactNode;
  children: ReactNode;
  className?: string;
}

export function ChartCard({ title, description, table, children, className }: ChartCardProps) {
  const [mode, setMode] = useState<'chart' | 'table'>('chart');
  return (
    <Card className={cn('gap-4', className)}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
        <CardAction>
          <div
            className="flex rounded-md border p-0.5"
            role="group"
            aria-label={`Modo de exibição: ${title}`}
          >
            {(
              [
                ['chart', BarChart3Icon, 'Gráfico'],
                ['table', TableIcon, 'Tabela'],
              ] as const
            ).map(([value, Icon, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                aria-label={label}
                title={label}
                onClick={() => setMode(value)}
                className={cn(
                  'text-muted-foreground focus-visible:ring-ring flex size-7 items-center justify-center rounded-sm transition-colors outline-none focus-visible:ring-2',
                  mode === value ? 'bg-muted text-foreground' : 'hover:text-foreground',
                )}
              >
                <Icon className="size-3.5" />
              </button>
            ))}
          </div>
        </CardAction>
      </CardHeader>
      <CardContent className="min-w-0">
        {mode === 'chart' ? children : <div className="max-h-80 overflow-auto">{table}</div>}
      </CardContent>
    </Card>
  );
}
