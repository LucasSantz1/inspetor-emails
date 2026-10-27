/**
 * Caixa da equipe no navegador (PRD-02) e notas internas (PRD-03).
 *
 * - As caixas da equipe viram contas na barra lateral (`MailAccount.sharedId`); os e-mails são
 *   lidos e respondidos pelo mesmo caminho das contas pessoais, mandando só o id da caixa.
 * - Status, responsável, "quem está respondendo" e as notas vêm do servidor e se atualizam na hora
 *   pelo canal de eventos (`live-mail-store`): o aviso traz só ids e a tela busca o resto.
 */
import { toast } from 'sonner';
import { create } from 'zustand';
import { authApi } from '@/services/auth/auth-api';
import type {
  ConversationState,
  ConversationStatus,
  Note,
  PendingMention,
  Person,
  StoredSharedInbox,
} from '@/shared/team-api';
import { canDo, useAuthStore } from './auth-store';

/** Filtro da lista na caixa da equipe. */
export type TeamFilter = 'todas' | 'minhas' | 'sem-responsavel' | 'abertas';

export const TEAM_FILTER_LABEL: Record<TeamFilter, string> = {
  todas: 'Todas',
  abertas: 'Abertas',
  minhas: 'Minhas',
  'sem-responsavel': 'Sem responsável',
};

/** Renovação do "estou respondendo" enquanto a resposta está aberta (o servidor vale 3 min). */
export const REPLYING_HEARTBEAT_MS = 60_000;

const noteKey = (caixa: string, chave: string) => `${caixa}:${chave}`;

interface TeamState {
  /** Caixas da equipe (as que participo; administrador e gestor recebem todas). */
  inboxes: StoredSharedInbox[];
  /** Estado das conversas por caixa e chave. */
  conversations: Record<string, Record<string, ConversationState>>;
  notes: Record<string, Note[] | undefined>;
  mentions: PendingMention[];
  filter: TeamFilter;

  loadInboxes(): Promise<StoredSharedInbox[]>;
  loadConversations(caixa: string): Promise<void>;
  stateOf(caixa: string, chave: string | null): ConversationState | null;
  membersOf(caixa: string): Person[];
  update(
    caixa: string,
    chave: string,
    patch: { status?: ConversationStatus; responsavelId?: string | null },
  ): Promise<void>;
  loadNotes(caixa: string, chave: string): Promise<void>;
  addNote(caixa: string, chave: string, texto: string): Promise<boolean>;
  removeNote(caixa: string, chave: string, id: string): Promise<void>;
  loadMentions(): Promise<void>;
  /** Abre a resposta: avisa o servidor e renova enquanto estiver aberta. Devolve como parar. */
  startReplying(caixa: string, chave: string): () => void;
  /** Antes de mandar: alguém respondeu depois que eu abri? */
  replyConflict(caixa: string, chave: string, since: number): Promise<{ por: string; em: number } | null>;
  setFilter(filter: TeamFilter): void;
  /** Aviso do canal de eventos. */
  onEvent(event: TeamEventPayload): void;
  reset(): void;
}

export type TeamEventPayload =
  | { tipo: 'conversa' | 'nota'; caixa: string; chave: string }
  | { tipo: 'mencao'; caixa: string; chave: string; autor: string }
  | { tipo: 'caixas' };

/** Hooks de fora (abrir a conversa ao clicar no aviso de menção; recarregar as contas). */
export const teamHooks: {
  openConversation?: (caixa: string, chave: string) => void;
  inboxesChanged?: () => void;
} = {};

export function createTeamStore(api: typeof authApi = authApi) {
  const pendingConversations = new Map<string, ReturnType<typeof setTimeout>>();

  return create<TeamState>()((set, get) => {
    const putState = (caixa: string, state: ConversationState) =>
      set((s) => ({
        conversations: { ...s.conversations, [caixa]: { ...s.conversations[caixa], [state.chave]: state } },
      }));

    /** Uma rajada de avisos vira uma consulta só. */
    const refreshSoon = (caixa: string) => {
      if (pendingConversations.has(caixa)) return;
      pendingConversations.set(
        caixa,
        setTimeout(() => {
          pendingConversations.delete(caixa);
          void get().loadConversations(caixa);
        }, 250),
      );
    };

    return {
      inboxes: [],
      conversations: {},
      notes: {},
      mentions: [],
      filter: 'abertas',

      async loadInboxes() {
        try {
          const inboxes = await api.sharedInboxes();
          if (!Array.isArray(inboxes)) return get().inboxes;
          set({ inboxes });
          return inboxes;
        } catch {
          return get().inboxes;
        }
      },

      async loadConversations(caixa) {
        try {
          const list = await api.conversations(caixa);
          set((s) => ({
            conversations: { ...s.conversations, [caixa]: Object.fromEntries(list.map((c) => [c.chave, c])) },
          }));
        } catch {
          /* sem servidor agora: a lista aparece sem status */
        }
      },

      stateOf(caixa, chave) {
        return chave ? (get().conversations[caixa]?.[chave] ?? null) : null;
      },

      membersOf(caixa) {
        return get().inboxes.find((i) => i.id === caixa)?.membros ?? [];
      },

      async update(caixa, chave, patch) {
        try {
          putState(caixa, await api.updateConversation(caixa, chave, patch));
        } catch (e) {
          toast.error('Não foi possível mudar a conversa', {
            description: e instanceof Error ? e.message : String(e),
          });
        }
      },

      async loadNotes(caixa, chave) {
        try {
          const notes = await api.notes(caixa, chave);
          set((s) => ({
            notes: { ...s.notes, [noteKey(caixa, chave)]: notes },
            mentions: s.mentions.filter((m) => !(m.caixa === caixa && m.chave === chave)),
          }));
          const current = get().stateOf(caixa, chave);
          if (current?.mencoesNaoLidas) putState(caixa, { ...current, mencoesNaoLidas: 0 });
        } catch {
          /* fica a lista anterior */
        }
      },

      async addNote(caixa, chave, texto) {
        try {
          const note = await api.addNote(caixa, chave, texto);
          set((s) => ({
            notes: { ...s.notes, [noteKey(caixa, chave)]: [...(s.notes[noteKey(caixa, chave)] ?? []), note] },
          }));
          if (note.mencoes.length)
            toast.success(`Nota salva; ${note.mencoes.map((m) => m.nome).join(', ')} recebeu o aviso`);
          refreshSoon(caixa);
          return true;
        } catch (e) {
          toast.error('A nota não foi salva', { description: e instanceof Error ? e.message : String(e) });
          return false;
        }
      },

      async removeNote(caixa, chave, id) {
        try {
          await api.removeNote(id);
          set((s) => ({
            notes: {
              ...s.notes,
              [noteKey(caixa, chave)]: (s.notes[noteKey(caixa, chave)] ?? []).filter((n) => n.id !== id),
            },
          }));
        } catch (e) {
          toast.error('Não foi possível apagar a nota', {
            description: e instanceof Error ? e.message : String(e),
          });
        }
      },

      async loadMentions() {
        try {
          set({ mentions: await api.mentions() });
        } catch {
          /* tenta de novo no próximo aviso */
        }
      },

      startReplying(caixa, chave) {
        if (!canDo(useAuthStore.getState(), 'email.enviar')) return () => undefined;
        let stopped = false;
        const ping = () =>
          api
            .replying(caixa, chave, true)
            .then((state) => putState(caixa, state))
            .catch(() => undefined);
        void ping();
        const timer = setInterval(() => void ping(), REPLYING_HEARTBEAT_MS);
        return () => {
          if (stopped) return;
          stopped = true;
          clearInterval(timer);
          void api
            .replying(caixa, chave, false)
            .then((state) => putState(caixa, state))
            .catch(() => undefined);
        };
      },

      async replyConflict(caixa, chave, since) {
        const me = useAuthStore.getState().user?.id;
        try {
          await get().loadConversations(caixa);
        } catch {
          return null;
        }
        const s = get().stateOf(caixa, chave);
        const last = s?.ultimaResposta;
        if (!last || last.em <= since || last.por?.id === me) return null;
        return { por: last.por?.nome ?? 'Alguém da equipe', em: last.em };
      },

      setFilter(filter) {
        set({ filter });
      },

      onEvent(event) {
        switch (event.tipo) {
          case 'conversa':
            refreshSoon(event.caixa);
            return;
          case 'nota':
            refreshSoon(event.caixa);
            if (get().notes[noteKey(event.caixa, event.chave)])
              void get().loadNotes(event.caixa, event.chave);
            return;
          case 'mencao': {
            void get().loadMentions();
            refreshSoon(event.caixa);
            const caixa = get().inboxes.find((i) => i.id === event.caixa);
            toast.message(`${event.autor} mencionou você`, {
              description: caixa ? `Numa conversa de ${caixa.rotulo}` : undefined,
              duration: 12_000,
              action: teamHooks.openConversation
                ? { label: 'Abrir', onClick: () => teamHooks.openConversation!(event.caixa, event.chave) }
                : undefined,
            });
            return;
          }
          case 'caixas':
            void get()
              .loadInboxes()
              .then(() => teamHooks.inboxesChanged?.());
            return;
        }
      },

      reset() {
        for (const t of pendingConversations.values()) clearTimeout(t);
        pendingConversations.clear();
        set({ inboxes: [], conversations: {}, notes: {}, mentions: [] });
      },
    };
  });
}

export const useTeamStore = createTeamStore();

/** Lista de notas de uma conversa (estável para o seletor do zustand). */
export const notesOf = (s: Pick<TeamState, 'notes'>, caixa: string, chave: string | null) =>
  chave ? s.notes[noteKey(caixa, chave)] : undefined;

/**
 * Status que a tela mostra: uma conversa resolvida em que o cliente escreveu de novo volta a ser
 * "novo" (reaberta), sem ninguém precisar mexer.
 */
export function effectiveStatus(
  state: ConversationState | null,
  latestMessageAt: number | null,
): { status: ConversationStatus; reaberta: boolean } {
  if (!state) return { status: 'novo', reaberta: false };
  if (state.status === 'resolvido' && latestMessageAt && state.statusEm && latestMessageAt > state.statusEm)
    return { status: 'novo', reaberta: true };
  return { status: state.status, reaberta: false };
}

/** A conversa entra no filtro escolhido? */
export function matchesTeamFilter(
  filter: TeamFilter,
  state: ConversationState | null,
  status: ConversationStatus,
  me: string | undefined,
): boolean {
  switch (filter) {
    case 'todas':
      return true;
    case 'abertas':
      return status !== 'resolvido';
    case 'minhas':
      return !!me && state?.responsavel?.id === me && status !== 'resolvido';
    case 'sem-responsavel':
      return !state?.responsavel && status !== 'resolvido';
  }
}
