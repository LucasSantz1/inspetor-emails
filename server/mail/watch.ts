/**
 * E-mail novo na hora (PLT-09): o servidor fica "ouvindo" a Caixa de Entrada por IMAP IDLE e avisa
 * o navegador pelo canal de eventos (`/api/eventos`, Server-Sent Events).
 *
 * - Uma conexão por caixa, compartilhada por todas as abas abertas da mesma pessoa.
 * - Caiu? Reconecta com espera crescente (1 s, 2 s, 4 s… até 1 minuto) e avisa a tela.
 * - Servidor sem IDLE: o próprio imapflow consulta a caixa a cada 2 minutos (plano B). E a tela
 *   ainda sincroniza sozinha a cada poucos minutos, com ou sem este canal.
 * - O aviso não leva assunto, remetente nem texto: só "chegou e-mail na conta X". A tela busca o
 *   resto pela API de sempre, com as permissões de sempre.
 * - Limites: poucas caixas por pessoa e um teto por servidor, para ninguém esgotar conexões.
 */
import { isIP } from 'node:net';
import { ImapFlow } from 'imapflow';
import type { MailAccountConnection } from '../../src/shared/mail-api.js';
import type { ServerConfig } from './config.js';
import { resolveEndpoint } from './guard.js';

export type WatchEvent =
  | { readonly tipo: 'novo'; readonly conta: string; readonly pasta: 'INBOX'; readonly total: number }
  | {
      readonly tipo: 'estado';
      readonly conta: string;
      readonly estado: 'ouvindo' | 'reconectando' | 'parado';
    };

/** O mínimo de um cliente IMAP que o vigia usa (o imapflow nos testes e em produção). */
export interface IdleClient {
  on(event: 'exists', fn: (data: { path: string; count: number; prevCount: number }) => void): unknown;
  on(event: 'close' | 'error', fn: (e?: unknown) => void): unknown;
  connect(): Promise<void>;
  mailboxOpen(path: string, options?: { readOnly?: boolean }): Promise<{ exists: number }>;
  idle(): Promise<unknown>;
  logout(): Promise<void>;
  close(): void;
}

export interface WatcherOptions {
  /** Abre a conexão (padrão: imapflow com as mesmas regras de rede da API de e-mail). */
  readonly open?: (account: MailAccountConnection) => Promise<IdleClient>;
  /** Caixas vigiadas por pessoa (padrão 10). */
  readonly maxPerUser?: number;
  /** Caixas vigiadas no servidor todo (padrão 300). */
  readonly maxTotal?: number;
  /** Espera mínima e máxima entre reconexões (ms). */
  readonly backoff?: { readonly min: number; readonly max: number };
  /** Depois que a última aba sai, a conexão fica aberta mais este tempo (troca de página, F5). */
  readonly lingerMs?: number;
  readonly onError?: (error: unknown) => void;
}

export class WatchLimitError extends Error {}

type Listener = (event: WatchEvent) => void;

interface Watch {
  readonly key: string;
  readonly userId: string;
  readonly contaId: string;
  readonly listeners: Set<Listener>;
  client: IdleClient | null;
  attempt: number;
  stopped: boolean;
  timer: NodeJS.Timeout | null;
  linger: NodeJS.Timeout | null;
  last: WatchEvent | null;
}

/** imapflow com as regras de rede da API de e-mail (lista de servidores, sem rede interna, TLS). */
export function imapIdleOpener(config: ServerConfig) {
  return async (account: MailAccountConnection): Promise<IdleClient> => {
    const ep = await resolveEndpoint(config, account.imap, 'imap');
    const client = new ImapFlow({
      host: ep.address,
      port: ep.port,
      secure: ep.secure,
      servername: isIP(ep.servername) ? undefined : ep.servername,
      doSTARTTLS: ep.secure ? undefined : !config.allowPrivateHosts,
      auth: { user: ep.user, pass: account.password },
      tls: {
        minVersion: 'TLSv1.2',
        rejectUnauthorized: !account.allowInvalidCertificate,
        servername: isIP(ep.servername) ? undefined : ep.servername,
      },
      logger: false,
      // IDLE é renovado a cada 4 min (bem abaixo dos 29 da RFC 2177 e do tempo de inatividade do
      // socket); sem IDLE, o imapflow consulta a caixa (STATUS).
      maxIdleTime: 4 * 60_000,
      missingIdleCommand: 'STATUS',
      connectionTimeout: 12_000,
      greetingTimeout: 12_000,
      clientInfo: { name: 'Inspetor de E-mails' },
    });
    return client as unknown as IdleClient;
  };
}

export type MailWatcher = ReturnType<typeof createMailWatcher>;

export function createMailWatcher(config: ServerConfig, options: WatcherOptions = {}) {
  const open = options.open ?? imapIdleOpener(config);
  const maxPerUser = options.maxPerUser ?? 10;
  const maxTotal = options.maxTotal ?? 300;
  const backoff = options.backoff ?? { min: 1_000, max: 60_000 };
  const lingerMs = options.lingerMs ?? 30_000;
  const watches = new Map<string, Watch>();

  const emit = (w: Watch, event: WatchEvent) => {
    w.last = event;
    for (const l of w.listeners) l(event);
  };

  function scheduleReconnect(w: Watch, account: () => Promise<MailAccountConnection>) {
    if (w.stopped || w.timer) return;
    const delay = Math.min(backoff.max, backoff.min * 2 ** Math.min(w.attempt, 16));
    w.attempt++;
    emit(w, { tipo: 'estado', conta: w.contaId, estado: 'reconectando' });
    w.timer = setTimeout(() => {
      w.timer = null;
      void start(w, account);
    }, delay);
    w.timer.unref?.();
  }

  async function start(w: Watch, account: () => Promise<MailAccountConnection>) {
    if (w.stopped) return;
    let connection: MailAccountConnection;
    try {
      connection = await account();
    } catch {
      // A conta foi removida (ou a pessoa perdeu o acesso): para de vigiar.
      for (const l of w.listeners) l({ tipo: 'estado', conta: w.contaId, estado: 'parado' });
      return stop(w);
    }
    let client: IdleClient;
    try {
      client = await open(connection);
    } catch (e) {
      options.onError?.(e);
      return scheduleReconnect(w, account);
    }
    w.client = client;
    let closed = false;
    const onClosed = () => {
      if (closed) return;
      closed = true;
      if (w.client === client) w.client = null;
      if (!w.stopped) scheduleReconnect(w, account);
    };
    client.on('error', () => undefined);
    client.on('close', onClosed);
    client.on('exists', (data) => {
      if (data.path === 'INBOX' && data.count > data.prevCount)
        emit(w, { tipo: 'novo', conta: w.contaId, pasta: 'INBOX', total: data.count });
    });
    try {
      await client.connect();
      if (w.stopped) return void client.logout().catch(() => client.close());
      await client.mailboxOpen('INBOX', { readOnly: true });
      w.attempt = 0;
      emit(w, { tipo: 'estado', conta: w.contaId, estado: 'ouvindo' });
      // O imapflow entra em IDLE sozinho quando a conexão fica parada; chamar já adianta.
      void client.idle().catch(() => undefined);
    } catch (e) {
      options.onError?.(e);
      client.close();
      onClosed();
    }
  }

  function stop(w: Watch) {
    w.stopped = true;
    if (w.timer) clearTimeout(w.timer);
    if (w.linger) clearTimeout(w.linger);
    watches.delete(w.key);
    const c = w.client;
    w.client = null;
    if (c) void c.logout().catch(() => c.close());
  }

  return {
    /**
     * Começa (ou reaproveita) a vigia da Caixa de Entrada de uma conta. `account` busca a conexão
     * com a senha aberta só quando precisa conectar ou reconectar. Devolve a função de parar.
     */
    subscribe(
      userId: string,
      contaId: string,
      account: () => Promise<MailAccountConnection>,
      listener: Listener,
    ): () => void {
      const key = `${userId}:${contaId}`;
      let w = watches.get(key);
      if (!w) {
        const mine = [...watches.values()].filter((x) => x.userId === userId).length;
        if (mine >= maxPerUser) throw new WatchLimitError('Caixas demais vigiadas para esta pessoa.');
        if (watches.size >= maxTotal)
          throw new WatchLimitError('O servidor atingiu o limite de caixas vigiadas.');
        w = {
          key,
          userId,
          contaId,
          listeners: new Set(),
          client: null,
          attempt: 0,
          stopped: false,
          timer: null,
          linger: null,
          last: null,
        };
        watches.set(key, w);
        void start(w, account);
      }
      if (w.linger) {
        clearTimeout(w.linger);
        w.linger = null;
      }
      w.listeners.add(listener);
      if (w.last?.tipo === 'estado') listener(w.last);
      const watch = w;
      return () => {
        watch.listeners.delete(listener);
        if (watch.listeners.size || watch.stopped) return;
        watch.linger = setTimeout(() => stop(watch), lingerMs);
        watch.linger.unref?.();
      };
    },

    /** Para a vigia de uma conta na hora (conta removida, pessoa desativada). */
    forget(userId: string, contaId?: string) {
      for (const w of [...watches.values()])
        if (w.userId === userId && (!contaId || w.contaId === contaId)) {
          for (const l of w.listeners) l({ tipo: 'estado', conta: w.contaId, estado: 'parado' });
          stop(w);
        }
    },

    get size() {
      return watches.size;
    },

    close() {
      for (const w of [...watches.values()]) stop(w);
    },
  };
}
