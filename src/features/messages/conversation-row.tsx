import { memo } from 'react';
import { ChevronDownIcon, ChevronRightIcon, MessagesSquareIcon } from 'lucide-react';
import { RiskBadge } from '@/features/risk/risk-badge';
import { riskClass } from '@/features/risk/risk-meta';
import { formatShortDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { MessageListItem } from './message-list-item';
import { previewText, type Conversation } from './threads';
import { TeamBadges, type TeamRowInfo } from '@/features/team/team-badges';

interface Props {
  conversation: Conversation;
  selectedId: string | null;
  expanded: boolean;
  onSelect(id: string): void;
  /** Abre/fecha a conversa; `open` força o estado. */
  onToggle(conversationId: string, open?: boolean): void;
  /** Caixa da equipe (PRD-02): status, responsável, notas. */
  team?: TeamRowInfo;
}

/** Uma conversa na lista (PRD-01): quem escreveu, assunto, prévia e as mensagens ao abrir. */
export const ConversationRow = memo(function ConversationRow({
  conversation: c,
  selectedId,
  expanded,
  onSelect,
  onToggle,
  team,
}: Props) {
  if (c.emails.length === 1) {
    return (
      <MessageListItem
        email={c.latest}
        selected={c.latest.id === selectedId}
        onSelect={onSelect}
        team={team}
      />
    );
  }
  const containsSelected = c.emails.some((e) => e.id === selectedId);
  const preview = previewText(c.latest.parsed.text);
  const Chevron = expanded ? ChevronDownIcon : ChevronRightIcon;
  return (
    <li>
      <button
        type="button"
        role="option"
        aria-selected={containsSelected && !expanded}
        aria-expanded={expanded}
        data-row-id={`conversa:${c.id}`}
        onClick={() => {
          // 1º clique abre a conversa na mensagem mais recente; clicar de novo fecha/abre.
          if (containsSelected) onToggle(c.id);
          else {
            onSelect(c.latest.id);
            onToggle(c.id, true);
          }
        }}
        className={cn(
          riskClass(c.level),
          'focus-visible:ring-ring relative flex w-full flex-col gap-1 rounded-lg border px-3 py-2.5 pl-4 text-left transition-colors outline-none focus-visible:ring-2',
          'before:absolute before:inset-y-2 before:left-1 before:w-1 before:rounded-full before:bg-(--c)',
          containsSelected ? 'border-(--c)/40 bg-(--cs)/60' : 'hover:bg-muted/60 border-transparent',
        )}
      >
        <span className="flex items-baseline justify-between gap-2">
          <span
            className={cn(
              'flex min-w-0 items-center gap-1.5 text-sm',
              c.unread ? 'font-bold' : 'font-semibold',
            )}
          >
            <Chevron className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
            {c.unread > 0 && (
              <span
                className="bg-primary size-2 shrink-0 rounded-full"
                aria-label={`${c.unread} não lida(s)`}
                role="img"
              />
            )}
            <span className="truncate">{c.senders.join(', ')}</span>
            <span
              className="text-muted-foreground inline-flex shrink-0 items-center gap-0.5 text-xs font-medium"
              aria-label={`${c.emails.length} mensagens`}
            >
              <MessagesSquareIcon className="size-3" aria-hidden />
              {c.emails.length}
            </span>
          </span>
          <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
            {formatShortDateTime(c.latest.parsed.date)}
          </span>
        </span>
        <span className={cn('truncate pl-5 text-sm', c.unread > 0 && 'font-semibold')}>{c.subject}</span>
        {team && (
          <span className="pl-5">
            <TeamBadges info={team} />
          </span>
        )}
        {preview && (
          <span className="text-muted-foreground line-clamp-2 pl-5 text-xs leading-snug">{preview}</span>
        )}
        <span className="pl-5">
          <RiskBadge level={c.level} score={Math.max(...c.emails.map((e) => e.analysis.score))} />
        </span>
      </button>
      {expanded && (
        <ul role="group" aria-label={`Mensagens da conversa: ${c.subject}`} className="mt-1 space-y-1">
          {c.emails.map((e) => (
            <MessageListItem key={e.id} email={e} selected={e.id === selectedId} onSelect={onSelect} nested />
          ))}
        </ul>
      )}
    </li>
  );
});
