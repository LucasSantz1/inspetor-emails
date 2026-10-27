import { UsersIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { TEAM_FILTER_LABEL, useTeamStore, type TeamFilter } from '@/state/team-store';

const ORDER: TeamFilter[] = ['abertas', 'minhas', 'sem-responsavel', 'todas'];

/** Filtros da caixa da equipe: abertas, minhas, sem responsável, todas. */
export function TeamFilterBar({ counts }: { counts: Record<TeamFilter, number> }) {
  const filter = useTeamStore((s) => s.filter);
  const setFilter = useTeamStore((s) => s.setFilter);
  return (
    <div
      className="flex items-center gap-1.5 overflow-x-auto pb-1"
      role="group"
      aria-label="Filtrar conversas da equipe"
    >
      <UsersIcon className="text-muted-foreground size-4 shrink-0" aria-hidden />
      {ORDER.map((f) => (
        <button
          key={f}
          type="button"
          aria-pressed={filter === f}
          onClick={() => setFilter(f)}
          className={cn(
            'focus-visible:ring-ring inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium outline-none focus-visible:ring-2',
            filter === f
              ? 'border-primary bg-primary text-primary-foreground'
              : 'bg-background text-muted-foreground hover:text-foreground',
          )}
        >
          {TEAM_FILTER_LABEL[f]}
          <span className="tabular-nums opacity-80">{counts[f]}</span>
        </button>
      ))}
    </div>
  );
}
