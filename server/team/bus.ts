/**
 * Avisos da equipe em tempo real (PRD-02, PRD-03): mudou o responsável ou o status de uma conversa,
 * entrou nota, alguém foi mencionado, a lista de caixas mudou.
 *
 * O aviso leva só ids (caixa, chave da conversa, quem); a tela busca o resto pela API, com as
 * permissões de sempre. Com várias réplicas, os avisos passam pelo PostgreSQL (LISTEN/NOTIFY):
 * quem está ligado em outra réplica recebe igual, sem Redis nem fila.
 */
export type TeamEvent =
  | { readonly tipo: 'conversa'; readonly empresa: string; readonly caixa: string; readonly chave: string }
  | { readonly tipo: 'nota'; readonly empresa: string; readonly caixa: string; readonly chave: string }
  | {
      readonly tipo: 'mencao';
      readonly empresa: string;
      readonly caixa: string;
      readonly chave: string;
      readonly para: readonly string[];
      readonly autor: string;
    }
  | { readonly tipo: 'caixas'; readonly empresa: string }
  | { readonly tipo: 'empresa'; readonly empresa: string; readonly o: 'tema' | 'politica' };

export interface TeamBus {
  publish(event: TeamEvent): Promise<void>;
  subscribe(empresaId: string, listener: (event: TeamEvent) => void): () => void;
  close(): Promise<void>;
}

const CHANNEL = 'inspetor_equipe';

function hub() {
  const listeners = new Map<string, Set<(e: TeamEvent) => void>>();
  return {
    deliver(event: TeamEvent) {
      for (const l of listeners.get(event.empresa) ?? []) {
        try {
          l(event);
        } catch {
          /* um ouvinte com problema não derruba os outros */
        }
      }
    },
    subscribe(empresaId: string, listener: (e: TeamEvent) => void) {
      let set = listeners.get(empresaId);
      if (!set) listeners.set(empresaId, (set = new Set()));
      set.add(listener);
      return () => {
        set.delete(listener);
        if (!set.size) listeners.delete(empresaId);
      };
    },
  };
}

/** Uma réplica só (e testes): avisos na memória do processo. */
export function createMemoryTeamBus(): TeamBus {
  const h = hub();
  return {
    publish: async (event) => h.deliver(event),
    subscribe: h.subscribe,
    close: async () => {},
  };
}

/** O mínimo de um cliente `pg` dedicado ao LISTEN. */
export interface ListenClient {
  connect(): Promise<unknown>;
  query(text: string, params?: unknown[]): Promise<unknown>;
  on(event: 'notification', fn: (msg: { channel: string; payload?: string }) => void): unknown;
  on(event: 'error' | 'end', fn: (e?: unknown) => void): unknown;
  end(): Promise<void>;
}

function parse(payload: string | undefined): TeamEvent | null {
  try {
    const e = JSON.parse(payload ?? '') as TeamEvent;
    return e && typeof e.tipo === 'string' && typeof e.empresa === 'string' ? e : null;
  } catch {
    return null;
  }
}

/**
 * Várias réplicas: NOTIFY no banco e LISTEN numa conexão própria. Se a conexão do LISTEN cair,
 * reconecta com espera crescente; enquanto isso, a réplica ainda entrega os avisos dela mesma.
 */
export function createPgTeamBus(
  newClient: () => ListenClient,
  notify: (channel: string, payload: string) => Promise<unknown>,
  options: { onError?: (e: unknown) => void; backoff?: { min: number; max: number } } = {},
): TeamBus {
  const h = hub();
  const backoff = options.backoff ?? { min: 1_000, max: 30_000 };
  let client: ListenClient | null = null;
  let closed = false;
  let attempt = 0;
  let timer: NodeJS.Timeout | null = null;
  /** Avisos desta réplica chegam também pelo LISTEN: entrega na hora e ignora o eco. */
  const pendingEcho = new Map<string, number>();

  const retry = () => {
    if (closed || timer) return;
    const delay = Math.min(backoff.max, backoff.min * 2 ** Math.min(attempt++, 10));
    timer = setTimeout(() => {
      timer = null;
      void start();
    }, delay);
    timer.unref?.();
  };

  async function start() {
    if (closed) return;
    const c = newClient();
    client = c;
    let failed = false;
    const fail = (e?: unknown) => {
      if (failed) return;
      failed = true;
      if (e) options.onError?.(e);
      if (client === c) client = null;
      void c.end().catch(() => undefined);
      retry();
    };
    c.on('error', fail);
    c.on('end', () => fail());
    c.on('notification', (msg) => {
      if (msg.channel !== CHANNEL || !msg.payload) return;
      const n = pendingEcho.get(msg.payload);
      if (n) {
        if (n > 1) pendingEcho.set(msg.payload, n - 1);
        else pendingEcho.delete(msg.payload);
        return;
      }
      const event = parse(msg.payload);
      if (event) h.deliver(event);
    });
    try {
      await c.connect();
      await c.query(`LISTEN ${CHANNEL}`);
      attempt = 0;
    } catch (e) {
      fail(e);
    }
  }
  void start();

  return {
    async publish(event) {
      const payload = JSON.stringify(event);
      h.deliver(event);
      if (!client) return;
      pendingEcho.set(payload, (pendingEcho.get(payload) ?? 0) + 1);
      // O eco esquecido não pode crescer sem fim (NOTIFY perdido, conexão trocada).
      if (pendingEcho.size > 500) pendingEcho.clear();
      try {
        await notify(CHANNEL, payload);
      } catch (e) {
        pendingEcho.delete(payload);
        options.onError?.(e);
      }
    },
    subscribe: h.subscribe,
    async close() {
      closed = true;
      if (timer) clearTimeout(timer);
      await client?.end().catch(() => undefined);
      client = null;
    },
  };
}
