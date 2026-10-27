import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUpIcon,
  InboxIcon,
  MessagesSquareIcon,
  PanelsTopLeftIcon,
  SearchIcon,
  XIcon,
} from 'lucide-react';
import { RISK_LEVEL_ORDER, RISK_LEVELS } from '@/core';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ErrorBoundary } from '@/components/error-boundary';
import { ResizableSplit } from '@/components/resizable-split';
import { EmailReader } from '@/features/reader/email-reader';
import { RISK_ICON, riskClass } from '@/features/risk/risk-meta';
import { formatShortDateTime, pluralize } from '@/lib/format';
import { useMediaQuery } from '@/lib/use-media-query';
import { cn } from '@/lib/utils';
import type { InspectedEmail } from '@/services/inspection';
import { isSeen } from '@/services/mail/connection';
import { useAccountsStore } from '@/state/accounts-store';
import { useFoldersStore } from '@/state/folders-store';
import { LIST_HEIGHT, LIST_WIDTH, useLayoutStore } from '@/state/layout-store';
import { useViewStore, type LevelFilter, type SortMode } from '@/state/view-store';
import { filterAndSort } from './filter';
import { ConversationRow } from './conversation-row';
import { MessageListItem } from './message-list-item';
import { groupConversations, sortConversations, type Conversation } from './threads';
import { TeamPanel } from '@/features/team/team-panel';
import { TeamFilterBar } from '@/features/team/team-filter-bar';
import type { TeamRowInfo } from '@/features/team/team-badges';
import { conversationKeyOf } from '@/services/team/conversation';
import { useAuthStore } from '@/state/auth-store';
import { effectiveStatus, matchesTeamFilter, useTeamStore, type TeamFilter } from '@/state/team-store';

const SORT_LABEL: Record<SortMode, string> = {
  risk: 'Mais perigosos primeiro',
  newest: 'Mais recentes primeiro',
  oldest: 'Mais antigos primeiro',
  sender: 'Remetente (A–Z)',
};

function LevelChips({ emails }: { emails: readonly InspectedEmail[] }) {
  const { levelFilter, setLevelFilter } = useViewStore();
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: emails.length };
    for (const e of emails) c[e.analysis.level] = (c[e.analysis.level] ?? 0) + 1;
    return c;
  }, [emails]);
  const options: LevelFilter[] = ['all', ...RISK_LEVEL_ORDER];
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Filtrar por classificação">
      {options.map((l) => {
        const active = levelFilter === l;
        const Icon = l === 'all' ? InboxIcon : RISK_ICON[l];
        const n = counts[l] ?? 0;
        return (
          <button
            key={l}
            type="button"
            aria-pressed={active}
            disabled={l !== 'all' && !n}
            onClick={() => setLevelFilter(l)}
            className={cn(
              l !== 'all' && riskClass(l),
              'focus-visible:ring-ring inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2 disabled:opacity-40',
              active
                ? l === 'all'
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-(--c) bg-(--cs) text-(--ci)'
                : 'bg-background text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon className="size-3.5" />
            {l === 'all' ? 'Todos' : RISK_LEVELS[l].pluralLabel}
            <span className="tabular-nums opacity-80">{n}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Barra de conversas acima da leitura: pula entre as mensagens da mesma conversa. */
function ConversationStrip({
  conversation,
  selectedId,
  onSelect,
}: {
  conversation: Conversation;
  selectedId: string;
  onSelect(id: string): void;
}) {
  return (
    <nav aria-label="Mensagens desta conversa" className="mb-3 flex flex-wrap items-center gap-1.5 text-xs">
      <span className="text-muted-foreground inline-flex items-center gap-1 font-medium">
        <MessagesSquareIcon className="size-3.5" aria-hidden /> Conversa · {conversation.emails.length}{' '}
        mensagens:
      </span>
      {conversation.emails.map((e, i) => {
        const current = e.id === selectedId;
        return (
          <button
            key={e.id}
            type="button"
            aria-current={current ? 'true' : undefined}
            onClick={() => onSelect(e.id)}
            className={cn(
              riskClass(e.analysis.level),
              'focus-visible:ring-ring rounded-full border px-2 py-0.5 outline-none focus-visible:ring-2',
              current ? 'border-(--c) bg-(--cs) font-semibold' : 'hover:bg-muted',
            )}
            title={`${e.parsed.from.name || e.parsed.from.address} · ${formatShortDateTime(e.parsed.date)}`}
          >
            {i + 1}. {(e.parsed.from.name || e.parsed.from.address || '?').split(/\s+/)[0]} ·{' '}
            {formatShortDateTime(e.parsed.date)}
          </button>
        );
      })}
    </nav>
  );
}

/** Menu "Exibição": conversas, posição da leitura e tamanhos. */
function DisplayMenu({ wide }: { wide: boolean }) {
  const { grouped, readerPosition, setGrouped, setReaderPosition, resetSizes } = useLayoutStore();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label="Exibição" title="Exibição">
          <PanelsTopLeftIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>Lista</DropdownMenuLabel>
        <DropdownMenuCheckboxItem checked={grouped} onCheckedChange={(v) => setGrouped(v === true)}>
          Agrupar em conversas
        </DropdownMenuCheckboxItem>
        {wide && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Leitura</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={readerPosition}
              onValueChange={(v) => setReaderPosition(v === 'bottom' ? 'bottom' : 'right')}
            >
              <DropdownMenuRadioItem value="right">Ao lado da lista</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="bottom">Embaixo da lista</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => resetSizes()}>Voltar ao tamanho padrão</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Linhas desenhadas por vez na lista (PLT-10). */
const LIST_PAGE = 120;

export function MessagesView({ emails }: { emails: readonly InspectedEmail[] }) {
  const { levelFilter, query, sort, selectedEmailId, setQuery, setSort, selectEmail } = useViewStore();
  const { grouped, readerPosition, listWidth, listHeight, setListWidth, setListHeight } = useLayoutStore();
  const removeEmail = useFoldersStore((s) => s.removeEmail);
  const folder = useFoldersStore((s) => s.folders.find((f) => f.id === s.activeFolderId) ?? null);
  const act = useAccountsStore((s) => s.act);
  const readerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const wide = useMediaQuery('(min-width: 1024px)');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  // PLT-10: com mil mensagens, desenhar todas as linhas de uma vez travava a tela (~0,7 s). A lista
  // desenha em páginas e acrescenta a próxima quando o fim aparece (ou a seleção chega lá).
  const [pages, setPages] = useState({ key: '', count: 1 });

  const allVisible = useMemo(
    () => filterAndSort(emails, { level: levelFilter, query, sort }),
    [emails, levelFilter, query, sort],
  );
  const allConversations = useMemo(
    () => (grouped ? sortConversations(groupConversations(allVisible), sort) : null),
    [grouped, allVisible, sort],
  );

  // PRD-02: caixa da equipe. Cada conversa mostra status e responsável; na Caixa de Entrada, a lista
  // filtra por "abertas", "minhas" e "sem responsável".
  const caixa = useAccountsStore(
    (s) => s.accounts.find((a) => a.id === folder?.source?.accountId)?.sharedId ?? null,
  );
  const teamStates = useTeamStore((s) => (caixa ? s.conversations[caixa] : undefined));
  const teamFilter = useTeamStore((s) => s.filter);
  const me = useAuthStore((s) => s.user?.id);
  const teamInbox = !!caixa && folder?.source?.specialUse === 'inbox';
  const team = useMemo(() => {
    if (!caixa) return null;
    const info = new Map<string, TeamRowInfo & { ok: Record<TeamFilter, boolean> }>();
    const units = allConversations ?? allVisible.map((e) => ({ id: e.id, emails: [e] }));
    for (const u of units) {
      const key = conversationKeyOf(u.emails);
      const state = key ? (teamStates?.[key] ?? null) : null;
      const latest = Math.max(0, ...u.emails.map((e) => e.parsed.date?.getTime() ?? 0)) || null;
      const { status, reaberta } = effectiveStatus(state, latest);
      info.set(u.id, {
        status,
        reaberta,
        responsavel: state?.responsavel ?? null,
        souEu: !!me && state?.responsavel?.id === me,
        notas: state?.notas ?? 0,
        mencoes: state?.mencoesNaoLidas ?? 0,
        respondendo: state?.respondendo ?? null,
        ok: {
          todas: true,
          abertas: matchesTeamFilter('abertas', state, status, me),
          minhas: matchesTeamFilter('minhas', state, status, me),
          'sem-responsavel': matchesTeamFilter('sem-responsavel', state, status, me),
        },
      });
    }
    return info;
  }, [caixa, allConversations, allVisible, teamStates, me]);
  const teamCounts = useMemo(() => {
    const c: Record<TeamFilter, number> = { todas: 0, abertas: 0, minhas: 0, 'sem-responsavel': 0 };
    for (const i of team?.values() ?? []) for (const f of Object.keys(c) as TeamFilter[]) if (i.ok[f]) c[f]++;
    return c;
  }, [team]);
  const keep = useCallback(
    (id: string) => !teamInbox || !team || (team.get(id)?.ok[teamFilter] ?? true),
    [teamInbox, team, teamFilter],
  );
  const conversations = useMemo(
    () => (allConversations ? allConversations.filter((c) => keep(c.id)) : null),
    [allConversations, keep],
  );
  const visible = useMemo(
    () => (allConversations ? allVisible : allVisible.filter((e) => keep(e.id))),
    [allConversations, allVisible, keep],
  );
  const selected = emails.find((e) => e.id === selectedEmailId) ?? null;
  const selectedConversation = useMemo(() => {
    if (!selected) return null;
    const all = allConversations ?? groupConversations(allVisible);
    return all.find((c) => c.emails.some((e) => e.id === selected.id)) ?? null;
  }, [selected, allConversations, allVisible]);

  const isExpanded = useCallback(
    (c: Conversation) =>
      c.emails.length > 1 && c.emails.some((e) => e.id === selectedEmailId) && !collapsed.has(c.id),
    [selectedEmailId, collapsed],
  );

  const units = conversations ?? visible;
  const shownEmails = conversations ? conversations.reduce((n, c) => n + c.emails.length, 0) : visible.length;
  const pageKey = `${levelFilter}|${query}|${sort}|${grouped}|${emails.length}|${teamInbox ? teamFilter : ''}`;
  const pageCount = pages.key === pageKey ? pages.count : 1;
  const selectedIndex = useMemo(
    () =>
      selectedEmailId
        ? conversations
          ? conversations.findIndex((c) => c.emails.some((e) => e.id === selectedEmailId))
          : visible.findIndex((e) => e.id === selectedEmailId)
        : -1,
    [conversations, visible, selectedEmailId],
  );
  const shown = Math.min(units.length, Math.max(pageCount * LIST_PAGE, selectedIndex + 1 + LIST_PAGE / 2));
  const moreRef = useRef<HTMLLIElement>(null);
  const showMore = useCallback(
    () => setPages({ key: pageKey, count: Math.ceil(shown / LIST_PAGE) + 1 }),
    [pageKey, shown],
  );
  useEffect(() => {
    const el = moreRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && showMore(), {
      rootMargin: '400px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, [showMore, shown]);

  // Ordem do teclado: o que está visível na lista, de cima para baixo.
  const order = useMemo(() => {
    if (!conversations) return visible.map((e) => ({ row: e.id, email: e.id }));
    return conversations.flatMap((c) =>
      c.emails.length === 1
        ? [{ row: c.latest.id, email: c.latest.id }]
        : [
            { row: `conversa:${c.id}`, email: c.latest.id },
            ...(isExpanded(c) ? c.emails.map((e) => ({ row: e.id, email: e.id })) : []),
          ],
    );
  }, [conversations, visible, isExpanded]);

  // Como nos clientes de e-mail: abrir uma mensagem não lida a marca como lida.
  useEffect(() => {
    if (!selected?.meta.remote || isSeen(selected.meta.remote.flags) || !folder?.source) return;
    const timer = setTimeout(() => void act(folder.id, [selected.id], 'seen'), 1200);
    return () => clearTimeout(timer);
  }, [selected, folder, act]);

  // Em telas largas, abre automaticamente o primeiro e-mail da lista.
  useEffect(() => {
    const first = order[0];
    if (!selected && first && wide) selectEmail(first.email);
  }, [selected, order, wide, selectEmail]);

  const select = useCallback(
    (id: string) => {
      selectEmail(id);
      readerRef.current?.scrollTo({ top: 0 });
    },
    [selectEmail],
  );

  const toggle = useCallback((id: string, open?: boolean) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      const shouldOpen = open ?? next.has(id);
      if (shouldOpen) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const focused = (document.activeElement as HTMLElement | null)?.dataset.rowId;
    let i = order.findIndex((r) => r.row === focused);
    if (i === -1) i = order.findIndex((r) => r.email === selectedEmailId);
    const next = order[e.key === 'ArrowDown' ? Math.min(order.length - 1, i + 1) : Math.max(0, i - 1)];
    if (!next) return;
    select(next.email);
    requestAnimationFrame(() =>
      listRef.current?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(next.row)}"]`)?.focus(),
    );
  };

  const listSection = (
    <section
      className={cn('flex min-h-0 flex-1 flex-col gap-3', selected && 'max-lg:hidden')}
      aria-label="Lista de e-mails"
    >
      <div className="space-y-2">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <SearchIcon className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar remetente, assunto, texto…"
              aria-label="Buscar e-mails"
              className="pr-8 pl-8"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Limpar busca"
                className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2"
              >
                <XIcon className="size-4" />
              </button>
            )}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                aria-label={`Ordenar: ${SORT_LABEL[sort]}`}
                title={SORT_LABEL[sort]}
              >
                <ArrowDownUpIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup value={sort} onValueChange={(v) => setSort(v as SortMode)}>
                {(Object.keys(SORT_LABEL) as SortMode[]).map((k) => (
                  <DropdownMenuRadioItem key={k} value={k}>
                    {SORT_LABEL[k]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <DisplayMenu wide={wide} />
        </div>
        <LevelChips emails={emails} />
        {teamInbox && <TeamFilterBar counts={teamCounts} />}
      </div>
      <p className="text-muted-foreground text-xs" aria-live="polite">
        {pluralize(shownEmails, 'e-mail', 'e-mails')}
        {conversations && conversations.length !== shownEmails
          ? ` em ${pluralize(conversations.length, 'conversa', 'conversas')}`
          : ''}{' '}
        · {SORT_LABEL[sort].toLowerCase()}
      </p>
      <ScrollArea className="bg-card min-h-0 flex-1 rounded-xl border max-lg:h-[65vh]">
        {units.length ? (
          <ul
            ref={listRef}
            role="listbox"
            aria-label={conversations ? 'Conversas' : 'E-mails'}
            className="space-y-1 p-1.5"
            onKeyDown={onKeyDown}
          >
            {conversations
              ? conversations
                  .slice(0, shown)
                  .map((c) => (
                    <ConversationRow
                      key={c.id}
                      conversation={c}
                      selectedId={selectedEmailId}
                      expanded={isExpanded(c)}
                      onSelect={select}
                      onToggle={toggle}
                      team={team?.get(c.id)}
                    />
                  ))
              : visible
                  .slice(0, shown)
                  .map((e) => (
                    <MessageListItem
                      key={e.id}
                      email={e}
                      selected={e.id === selectedEmailId}
                      onSelect={select}
                      team={team?.get(e.id)}
                    />
                  ))}
            {shown < units.length && (
              <li ref={moreRef} className="p-1">
                <Button variant="ghost" size="sm" className="w-full" onClick={showMore}>
                  Mostrar mais ({(units.length - shown).toLocaleString('pt-BR')} restantes)
                </Button>
              </li>
            )}
          </ul>
        ) : (
          <p className="text-muted-foreground p-8 text-center text-sm">
            {teamInbox && allVisible.length
              ? 'Nenhuma conversa neste filtro da equipe.'
              : 'Nenhum e-mail corresponde ao filtro ou à busca.'}
          </p>
        )}
      </ScrollArea>
    </section>
  );

  const readerSection = (
    <section className={cn('min-h-0 min-w-0 flex-1', !selected && 'max-lg:hidden')} aria-label="Leitura">
      <div ref={readerRef} className="h-full overflow-y-auto pr-1">
        {selected ? (
          <>
            {caixa && <TeamPanel caixa={caixa} emails={selectedConversation?.emails ?? [selected]} />}
            {selectedConversation && selectedConversation.emails.length > 1 && (
              <ConversationStrip
                conversation={selectedConversation}
                selectedId={selected.id}
                onSelect={select}
              />
            )}
            {/* Um e-mail que quebre a leitura não derruba o app: só esta área mostra o erro. */}
            <ErrorBoundary onde="leitura do e-mail" variant="section" resetKey={selected.id}>
              <EmailReader
                email={selected}
                folder={folder}
                onBack={() => selectEmail(null)}
                onRemove={(id) => {
                  selectEmail(null);
                  void removeEmail(id);
                }}
              />
            </ErrorBoundary>
          </>
        ) : (
          <div className="text-muted-foreground flex h-full min-h-64 items-center justify-center rounded-xl border border-dashed text-sm">
            Selecione um e-mail para ler.
          </div>
        )}
      </div>
    </section>
  );

  if (!wide) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-4">
        {readerOrList(selected, listSection, readerSection)}
      </div>
    );
  }
  const horizontal = readerPosition === 'right';
  return (
    <ResizableSplit
      className="h-full"
      orientation={horizontal ? 'horizontal' : 'vertical'}
      first={listSection}
      second={readerSection}
      size={horizontal ? listWidth : listHeight}
      min={horizontal ? LIST_WIDTH.min : LIST_HEIGHT.min}
      max={horizontal ? LIST_WIDTH.max : LIST_HEIGHT.max}
      defaultSize={horizontal ? LIST_WIDTH.default : LIST_HEIGHT.default}
      onResize={horizontal ? setListWidth : setListHeight}
      label={horizontal ? 'Largura da lista de e-mails' : 'Altura da lista de e-mails'}
    />
  );
}

/** No celular, uma tela de cada vez: a lista ou a mensagem aberta. */
function readerOrList(selected: InspectedEmail | null, list: React.ReactNode, reader: React.ReactNode) {
  return selected ? reader : list;
}
