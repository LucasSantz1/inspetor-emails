import { useAccountsStore } from './accounts-store';
import { useFoldersStore } from './folders-store';
import { createLiveMailStore, type EventSourceFactory } from './live-mail-store';
import type { Folder, MailAccount } from '@/storage';

/** Canal de eventos de mentira: o teste dispara os eventos que o servidor mandaria. */
class FakeSource {
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private listeners = new Map<string, ((e: MessageEvent<string>) => void)[]>();
  addEventListener(type: string, fn: (e: MessageEvent<string>) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  fire(type: string, data: unknown) {
    for (const fn of this.listeners.get(type) ?? [])
      fn(new MessageEvent(type, { data: JSON.stringify(data) }));
  }
  close() {
    this.closed = true;
  }
}

const ACCOUNT = { id: 'local-1', serverId: 'srv-1', label: 'Contato' } as unknown as MailAccount;
const INBOX = {
  id: 'pasta-inbox',
  title: 'Entrada',
  source: { kind: 'imap', accountId: 'local-1', path: 'INBOX' },
} as unknown as Folder;

describe('e-mail novo na hora (PLT-09)', () => {
  let source: FakeSource;
  let urls: string[];
  const factory: EventSourceFactory = (url) => {
    urls.push(url);
    source = new FakeSource();
    return source as unknown as ReturnType<EventSourceFactory>;
  };
  let synced: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    urls = [];
    synced = [];
    useAccountsStore.setState({
      accounts: [ACCOUNT],
      syncFolder: async (id: string) => {
        synced.push(id);
      },
    } as never);
    useFoldersStore.setState({ folders: [INBOX], activeFolderId: INBOX.id } as never);
  });
  afterEach(() => vi.useRealTimers());

  it('aviso de e-mail novo sincroniza a Caixa de Entrada daquela conta, uma vez por rajada', async () => {
    const live = createLiveMailStore(factory);
    live.getState().start();
    expect(urls).toEqual(['/api/eventos']);
    source.onopen?.();
    source.fire('estado', { tipo: 'estado', conta: 'srv-1', estado: 'ouvindo' });
    expect(live.getState()).toMatchObject({ status: 'ao-vivo', accounts: { 'srv-1': 'ouvindo' } });

    source.fire('novo', { tipo: 'novo', conta: 'srv-1', pasta: 'INBOX', total: 4 });
    source.fire('novo', { tipo: 'novo', conta: 'srv-1', pasta: 'INBOX', total: 5 });
    source.fire('novo', { tipo: 'novo', conta: 'outra', pasta: 'INBOX', total: 1 });
    await vi.advanceTimersByTimeAsync(400);
    expect(synced).toEqual(['pasta-inbox']);
  });

  it('caiu: mostra "reconectando"; servidor recusou: volta ao plano B e não insiste', () => {
    const live = createLiveMailStore(factory);
    live.getState().start();
    source.onerror?.();
    expect(live.getState().status).toBe('reconectando');
    source.readyState = 2;
    source.onerror?.();
    expect(live.getState().status).toBe('desligado');
  });

  it('sessão encerrada no servidor: fecha o canal', () => {
    const live = createLiveMailStore(factory);
    live.getState().start();
    source.fire('sessao', { motivo: 'encerrada' });
    expect(source.closed).toBe(true);
    expect(live.getState().status).toBe('desligado');
  });

  it('sem EventSource no navegador: fica desligado (a pasta segue se atualizando sozinha)', () => {
    const live = createLiveMailStore(null);
    live.getState().start();
    expect(live.getState().status).toBe('desligado');
  });
});
