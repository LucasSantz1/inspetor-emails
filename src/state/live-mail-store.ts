/**
 * E-mail novo na hora no navegador (PLT-09).
 *
 * Com o login da equipe, a tela abre o canal `/api/eventos` (Server-Sent Events) e o servidor avisa
 * quando chega e-mail numa conta; a tela então sincroniza aquela Caixa de Entrada, em silêncio.
 * O navegador reconecta sozinho se o canal cair. Sem login (código de acesso) ou sem canal, nada
 * muda: a pasta aberta continua se atualizando a cada poucos minutos (plano B).
 */
import { toast } from 'sonner';
import { create } from 'zustand';
import { useAccountsStore } from './accounts-store';
import { useFoldersStore } from './folders-store';

export type LiveStatus = 'desligado' | 'conectando' | 'ao-vivo' | 'reconectando';
export type AccountLiveState = 'ouvindo' | 'reconectando' | 'parado';

interface LiveMailState {
  status: LiveStatus;
  /** Estado da vigia de cada conta, pelo id da conta no servidor. */
  accounts: Record<string, AccountLiveState>;
  start(): void;
  stop(): void;
}

/** Abre o canal de eventos (troca nos testes). */
export type EventSourceFactory = (
  url: string,
) => Pick<EventSource, 'addEventListener' | 'close' | 'onerror' | 'onopen' | 'readyState'>;

type Payload = { tipo: string; conta: string; estado?: AccountLiveState; total?: number };

export function createLiveMailStore(
  factory: EventSourceFactory | null = typeof EventSource === 'undefined'
    ? null
    : (url) => new EventSource(url, { withCredentials: true }),
) {
  let source: ReturnType<EventSourceFactory> | null = null;
  /** Para não sincronizar a mesma caixa várias vezes numa rajada de e-mails. */
  const pending = new Set<string>();

  function onNewMail(contaServidor: string) {
    const account = useAccountsStore.getState().accounts.find((a) => a.serverId === contaServidor);
    if (!account) return;
    const folders = useFoldersStore.getState();
    const inbox = folders.folders.find(
      (f) => f.source?.accountId === account.id && f.source.path.toUpperCase() === 'INBOX',
    );
    if (!inbox || pending.has(inbox.id)) return;
    pending.add(inbox.id);
    setTimeout(() => {
      pending.delete(inbox.id);
      void useAccountsStore.getState().syncFolder(inbox.id, { silent: true });
      if (useFoldersStore.getState().activeFolderId !== inbox.id)
        toast.message(`E-mail novo em ${account.label}`, {
          action: { label: 'Abrir', onClick: () => void useFoldersStore.getState().openFolder(inbox.id) },
        });
    }, 300);
  }

  return create<LiveMailState>()((set) => ({
    status: 'desligado',
    accounts: {},

    start() {
      if (!factory || source) return;
      set({ status: 'conectando' });
      const es = factory('/api/eventos');
      source = es;
      const parse = (e: Event): Payload | null => {
        try {
          return JSON.parse((e as MessageEvent<string>).data) as Payload;
        } catch {
          return null;
        }
      };
      es.onopen = () => set({ status: 'ao-vivo' });
      es.onerror = () => {
        // 2 = CLOSED: o servidor recusou (sem sessão, sem login da equipe). Fica no plano B.
        if (es.readyState === 2) {
          source = null;
          set({ status: 'desligado', accounts: {} });
        } else set({ status: 'reconectando' });
      };
      es.addEventListener('pronto', () => set({ status: 'ao-vivo' }));
      es.addEventListener('estado', (e) => {
        const p = parse(e);
        if (p?.estado) set((s) => ({ accounts: { ...s.accounts, [p.conta]: p.estado! } }));
      });
      es.addEventListener('novo', (e) => {
        const p = parse(e);
        if (p) onNewMail(p.conta);
      });
      es.addEventListener('sessao', () => {
        es.close();
        source = null;
        set({ status: 'desligado', accounts: {} });
      });
    },

    stop() {
      source?.close();
      source = null;
      pending.clear();
      set({ status: 'desligado', accounts: {} });
    },
  }));
}

export const useLiveMailStore = createLiveMailStore();
