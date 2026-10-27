import { memo } from 'react';
import { LanguagesIcon, PaperclipIcon } from 'lucide-react';
import { RiskBadge } from '@/features/risk/risk-badge';
import { riskClass } from '@/features/risk/risk-meta';
import { stripSubjectPrefixes } from '@/core';
import { formatShortDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { InspectedEmail } from '@/services/inspection';
import { SenderChip } from '@/features/reader/sender-trust';
import { previewText } from './threads';
import { TeamBadges, type TeamRowInfo } from '@/features/team/team-badges';

interface Props {
  email: InspectedEmail;
  selected: boolean;
  onSelect(id: string): void;
  /** Dentro de uma conversa aberta: recuado e com prévia de uma linha. */
  nested?: boolean;
  /** Caixa da equipe (PRD-02): status, responsável, notas. */
  team?: TeamRowInfo;
}

export const MessageListItem = memo(function MessageListItem({
  email,
  selected,
  onSelect,
  nested,
  team,
}: Props) {
  const { parsed: p, analysis: a } = email;
  const preview = previewText(p.text);
  const unread = !!email.meta.remote && !email.meta.remote.flags.includes('\\Seen');
  return (
    <li>
      <button
        type="button"
        role="option"
        aria-selected={selected}
        data-email-id={email.id}
        data-row-id={email.id}
        onClick={() => onSelect(email.id)}
        className={cn(
          riskClass(a.level),
          'focus-visible:ring-ring relative flex w-full flex-col gap-1 rounded-lg border px-3 py-2.5 pl-4 text-left transition-colors outline-none focus-visible:ring-2',
          nested && 'ml-4 w-[calc(100%-1rem)] py-2',
          'before:absolute before:inset-y-2 before:left-1 before:w-1 before:rounded-full before:bg-(--c)',
          selected ? 'border-(--c)/50 bg-(--cs)' : 'hover:bg-muted/60 border-transparent',
        )}
      >
        <span className="flex items-baseline justify-between gap-2">
          <span
            className={cn(
              'flex min-w-0 items-center gap-1.5 text-sm',
              unread ? 'font-bold' : 'font-semibold',
            )}
          >
            {unread && (
              <span className="bg-primary size-2 shrink-0 rounded-full" aria-label="Não lida" role="img" />
            )}
            <span className="truncate">{p.from.name || p.from.address || '(sem remetente)'}</span>
          </span>
          <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
            {formatShortDateTime(p.date)}
          </span>
        </span>
        {!nested && (
          <span className={cn('truncate text-sm', unread && 'font-semibold')}>
            {stripSubjectPrefixes(p.subject) || p.subject}
          </span>
        )}
        {preview && (
          <span
            className={cn(
              'text-muted-foreground text-xs leading-snug',
              nested ? 'line-clamp-1' : 'line-clamp-2',
            )}
          >
            {preview}
          </span>
        )}
        {team && <TeamBadges info={team} />}
        <span className="flex flex-wrap items-center gap-1.5">
          <RiskBadge level={a.level} score={a.score} />
          <SenderChip email={email} />
          {email.readStatus === 'falhou' && (
            <span
              className="risk-atencao rounded border border-(--c)/40 bg-(--cs) px-1.5 py-0.5 text-[11px] font-medium"
              title="Não foi possível ler esta mensagem por completo. Abra com cuidado; o app tenta de novo na próxima abertura da pasta."
            >
              Não analisada
            </span>
          )}
          {email.readStatus === 'recuperada' && (
            <span
              className="text-muted-foreground text-[11px]"
              title="Lida sem a busca de QR Code nas imagens. O app tenta a leitura completa de novo na próxima abertura da pasta."
            >
              sem QR verificado
            </span>
          )}
          {p.attachments.length > 0 && (
            <span className="text-muted-foreground inline-flex items-center gap-0.5 text-xs" title="Anexos">
              <PaperclipIcon className="size-3" />
              {p.attachments.length}
            </span>
          )}
          {p.fromDomain.isIdn && (
            <span
              className="text-muted-foreground inline-flex items-center gap-0.5 text-xs"
              title="Domínio com caracteres especiais"
            >
              <LanguagesIcon className="size-3" />
              IDN
            </span>
          )}
          {!email.meta.remote && (
            <span
              className="text-muted-foreground ml-auto max-w-[45%] truncate font-mono text-[11px]"
              title={email.meta.fileName}
            >
              {email.meta.fileName}
            </span>
          )}
        </span>
      </button>
    </li>
  );
});
