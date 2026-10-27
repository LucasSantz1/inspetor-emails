import { AtSignIcon, PenLineIcon, StickyNoteIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CONVERSATION_STATUS_LABEL, type ConversationStatus } from '@/shared/team-api';
import { firstName, STATUS_CLASS, STATUS_ICON, type TeamRowInfo } from './team-meta';

export type { TeamRowInfo };

export function StatusPill({ status, reaberta }: { status: ConversationStatus; reaberta?: boolean }) {
  const Icon = STATUS_ICON[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] font-medium',
        STATUS_CLASS[status],
      )}
      title={reaberta ? 'O cliente escreveu de novo depois de resolvida' : undefined}
    >
      <Icon className="size-3" aria-hidden />
      {reaberta ? 'Reaberta' : CONVERSATION_STATUS_LABEL[status]}
    </span>
  );
}

/** Linha de status da caixa da equipe na lista: status, responsável, notas, menções e quem responde. */
export function TeamBadges({ info }: { info: TeamRowInfo }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5" data-testid="team-badges">
      <StatusPill status={info.status} reaberta={info.reaberta} />
      <span
        className={cn('text-[11px]', info.souEu ? 'text-foreground font-semibold' : 'text-muted-foreground')}
        title="Responsável"
      >
        {info.responsavel ? (info.souEu ? 'Comigo' : firstName(info.responsavel)) : 'Sem responsável'}
      </span>
      {info.respondendo && (
        <span
          className="inline-flex items-center gap-0.5 text-[11px] text-amber-700 dark:text-amber-300"
          title={`${info.respondendo.nome} está respondendo agora`}
        >
          <PenLineIcon className="size-3" aria-hidden /> {firstName(info.respondendo)} respondendo
        </span>
      )}
      {info.notas > 0 && (
        <span
          className="text-muted-foreground inline-flex items-center gap-0.5 text-[11px]"
          title="Notas internas"
        >
          <StickyNoteIcon className="size-3" aria-hidden />
          {info.notas}
        </span>
      )}
      {info.mencoes > 0 && (
        <span
          className="bg-primary text-primary-foreground inline-flex items-center gap-0.5 rounded-full px-1.5 text-[11px] font-semibold"
          title="Você foi mencionado numa nota"
          aria-label={`${info.mencoes} menção(ões) a você`}
        >
          <AtSignIcon className="size-3" aria-hidden />
          {info.mencoes}
        </span>
      )}
    </span>
  );
}
