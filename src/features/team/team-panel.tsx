/**
 * Painel da conversa na caixa da equipe (PRD-02, PRD-03): status, responsável, quem está
 * respondendo, quem já respondeu e as notas internas (nunca vão para o cliente), com @menções.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDownIcon,
  Loader2Icon,
  LockIcon,
  PenLineIcon,
  StickyNoteIcon,
  Trash2Icon,
  UserIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { formatShortDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { InspectedEmail } from '@/services/inspection';
import { conversationKeyOf } from '@/services/team/conversation';
import {
  CONVERSATION_STATUS_LABEL,
  type ConversationStatus,
  type Note,
  type Person,
} from '@/shared/team-api';
import { canDo, useAuthStore } from '@/state/auth-store';
import { effectiveStatus, notesOf, useTeamStore } from '@/state/team-store';
import { STATUS_CLASS, STATUS_ICON } from './team-meta';

const STATUSES: ConversationStatus[] = ['novo', 'andamento', 'resolvido'];

/** Texto da nota com as @menções destacadas (texto puro; nada de HTML vindo de fora). */
function NoteText({ text, members }: { text: string; members: readonly Person[] }) {
  const known = new Set(members.map((m) => m.usuario.toLowerCase()));
  const parts = text.split(/(@[a-z0-9][a-z0-9._-]*[a-z0-9]|@[a-z0-9])/gi);
  return (
    <p className="text-sm break-words whitespace-pre-wrap">
      {parts.map((part, i) =>
        part.startsWith('@') && known.has(part.slice(1).toLowerCase()) ? (
          <span key={i} className="text-primary font-semibold">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </p>
  );
}

/** Sugestões de @menção enquanto a pessoa digita. */
function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(^|\s)@([a-z0-9._-]{0,40})$/i.exec(before);
  return m ? { start: caret - m[2]!.length - 1, query: m[2]!.toLowerCase() } : null;
}

function NoteComposer({
  caixa,
  chave,
  members,
}: {
  caixa: string;
  chave: string;
  members: readonly Person[];
}) {
  const addNote = useTeamStore((s) => s.addNote);
  const me = useAuthStore((s) => s.user?.id);
  const [text, setText] = useState('');
  const [caret, setCaret] = useState(0);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const mention = mentionQuery(text, caret);
  const suggestions = mention
    ? members
        .filter((m) => m.id !== me)
        .filter(
          (m) =>
            m.usuario.toLowerCase().startsWith(mention.query) ||
            m.nome
              .toLowerCase()
              .split(/\s+/)
              .some((w) => w.startsWith(mention.query)),
        )
        .slice(0, 6)
    : [];

  const pick = (p: Person) => {
    if (!mention) return;
    const next = `${text.slice(0, mention.start)}@${p.usuario} ${text.slice(caret)}`;
    const pos = mention.start + p.usuario.length + 2;
    setText(next);
    setCaret(pos);
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(pos, pos);
    });
  };

  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    if (await addNote(caixa, chave, text)) setText('');
    setBusy(false);
  };

  return (
    <div className="relative space-y-1.5">
      <Textarea
        ref={ref}
        value={text}
        maxLength={4000}
        aria-label="Nova nota interna"
        placeholder="Nota para a equipe (o cliente não vê). Use @ para chamar alguém."
        className="min-h-16 text-sm"
        onChange={(e) => {
          setText(e.target.value);
          setCaret(e.target.selectionStart);
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onKeyDown={(e) => {
          if (suggestions.length && (e.key === 'Tab' || e.key === 'Enter') && !e.shiftKey) {
            e.preventDefault();
            pick(suggestions[0]!);
          } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            void submit();
          }
        }}
      />
      {suggestions.length > 0 && (
        <ul
          role="listbox"
          aria-label="Mencionar colega"
          className="bg-popover absolute top-full left-0 z-20 mt-1 w-64 rounded-md border p-1 shadow-md"
        >
          {suggestions.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                className="hover:bg-muted flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p)}
              >
                <span className="font-medium">{p.nome}</span>
                <span className="text-muted-foreground text-xs">@{p.usuario}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground flex items-center gap-1 text-xs">
          <LockIcon className="size-3" aria-hidden /> Só a equipe vê. Ctrl+Enter salva.
        </span>
        <Button type="button" size="sm" onClick={() => void submit()} disabled={!text.trim() || busy}>
          {busy && <Loader2Icon className="animate-spin" />} Salvar nota
        </Button>
      </div>
    </div>
  );
}

function NoteItem({
  note,
  members,
  onRemove,
}: {
  note: Note;
  members: readonly Person[];
  onRemove?: () => void;
}) {
  return (
    <li className="bg-muted/40 rounded-md border px-3 py-2">
      <div className="mb-0.5 flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold">{note.autor?.nome ?? 'Alguém que saiu da equipe'}</span>
        <span className="text-muted-foreground flex items-center gap-1">
          {formatShortDateTime(new Date(note.criadoEm))}
          {onRemove && (
            <button
              type="button"
              className="hover:text-foreground rounded p-0.5"
              aria-label="Apagar nota"
              onClick={() => window.confirm('Apagar esta nota?') && onRemove()}
            >
              <Trash2Icon className="size-3" />
            </button>
          )}
        </span>
      </div>
      <NoteText text={note.texto} members={members} />
    </li>
  );
}

export function TeamPanel({ caixa, emails }: { caixa: string; emails: readonly InspectedEmail[] }) {
  const chave = useMemo(() => conversationKeyOf(emails), [emails]);
  const latest = useMemo(
    () => Math.max(0, ...emails.map((e) => e.parsed.date?.getTime() ?? 0)) || null,
    [emails],
  );
  const state = useTeamStore((s) => (chave ? (s.conversations[caixa]?.[chave] ?? null) : null));
  const notes = useTeamStore((s) => notesOf(s, caixa, chave));
  const members = useTeamStore((s) => s.inboxes.find((i) => i.id === caixa)?.membros) ?? [];
  const { update, loadNotes, removeNote } = useTeamStore.getState();
  const me = useAuthStore((s) => s.user);
  const canAttend = useAuthStore((s) => canDo(s, 'conversas.atender'));
  const [notesOpen, setNotesOpen] = useState(true);

  useEffect(() => {
    if (chave) void loadNotes(caixa, chave);
  }, [caixa, chave, loadNotes]);

  if (!chave)
    return (
      <p className="text-muted-foreground mb-3 rounded-md border border-dashed px-3 py-2 text-xs">
        Esta mensagem não tem identificação (Message-ID): status e notas da equipe não estão disponíveis para
        ela.
      </p>
    );

  const { status, reaberta } = effectiveStatus(state, latest);
  const responsavel = state?.responsavel ?? null;
  const mine = !!me && responsavel?.id === me.id;
  const set = (patch: { status?: ConversationStatus; responsavelId?: string | null }) =>
    void update(caixa, chave, patch);

  return (
    <section
      aria-label="Atendimento da equipe"
      className="bg-card mb-3 space-y-3 rounded-xl border p-3"
      data-testid="team-panel"
    >
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Status da conversa" className="flex gap-1">
          {STATUSES.map((s) => {
            const Icon = STATUS_ICON[s];
            const active = status === s;
            return (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={!canAttend}
                onClick={() => !active && set({ status: s })}
                className={cn(
                  'focus-visible:ring-ring inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium outline-none focus-visible:ring-2 disabled:cursor-not-allowed',
                  active ? STATUS_CLASS[s] : 'text-muted-foreground hover:bg-muted',
                )}
              >
                <Icon className="size-3.5" aria-hidden />
                {CONVERSATION_STATUS_LABEL[s]}
              </button>
            );
          })}
        </div>
        {reaberta && (
          <span className="text-xs text-sky-700 dark:text-sky-300">O cliente escreveu de novo.</span>
        )}

        <div className="ml-auto flex items-center gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild disabled={!canAttend}>
              <Button variant="outline" size="sm" aria-label="Responsável pela conversa">
                <UserIcon />
                {responsavel ? (mine ? 'Comigo' : responsavel.nome) : 'Sem responsável'}
                <ChevronDownIcon className="opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>Quem cuida desta conversa</DropdownMenuLabel>
              {members.map((m) => (
                <DropdownMenuItem key={m.id} onSelect={() => set({ responsavelId: m.id })}>
                  {m.nome}
                  {m.id === me?.id && <span className="text-muted-foreground ml-auto text-xs">você</span>}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => set({ responsavelId: null })}>Ninguém</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {canAttend && !mine && me && members.some((m) => m.id === me.id) && (
            <Button
              size="sm"
              onClick={() =>
                set({ responsavelId: me.id, ...(status === 'novo' ? { status: 'andamento' } : {}) })
              }
            >
              Assumir
            </Button>
          )}
        </div>
      </div>

      {(state?.respondendo || state?.ultimaResposta) && (
        <div className="space-y-1 text-xs" aria-live="polite">
          {state.respondendo && (
            <p
              role="status"
              className="flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-amber-900 dark:text-amber-200"
            >
              <PenLineIcon className="size-3.5" aria-hidden />
              <strong>{state.respondendo.nome}</strong> está respondendo esta conversa agora.
            </p>
          )}
          {state.ultimaResposta && (
            <p className="text-muted-foreground">
              Última resposta da equipe:{' '}
              <strong>
                {state.ultimaResposta.por?.id === me?.id
                  ? 'você'
                  : (state.ultimaResposta.por?.nome ?? 'alguém')}
              </strong>
              , {formatShortDateTime(new Date(state.ultimaResposta.em))}.
            </p>
          )}
        </div>
      )}

      <div className="border-t pt-2">
        <button
          type="button"
          className="flex w-full items-center gap-1.5 text-sm font-medium"
          aria-expanded={notesOpen}
          onClick={() => setNotesOpen((v) => !v)}
        >
          <StickyNoteIcon className="size-4" aria-hidden /> Notas internas
          <span className="text-muted-foreground text-xs">({notes?.length ?? state?.notas ?? 0})</span>
          <ChevronDownIcon
            className={cn('ml-auto size-4 transition-transform', !notesOpen && '-rotate-90')}
          />
        </button>
        {notesOpen && (
          <div className="mt-2 space-y-2">
            {notes === undefined ? (
              <p className="text-muted-foreground text-xs">Carregando…</p>
            ) : notes.length ? (
              <ul className="space-y-1.5">
                {notes.map((n) => (
                  <NoteItem
                    key={n.id}
                    note={n}
                    members={members}
                    onRemove={n.minha && canAttend ? () => void removeNote(caixa, chave, n.id) : undefined}
                  />
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-xs">Nenhuma nota ainda.</p>
            )}
            {canAttend ? (
              <NoteComposer caixa={caixa} chave={chave} members={members} />
            ) : (
              <p className="text-muted-foreground text-xs">
                Seu cargo só consulta: dá para ler as notas, não escrever.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
