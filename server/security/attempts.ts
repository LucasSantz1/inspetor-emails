import { createHash } from 'node:crypto';
import type { Db } from '../db/db.js';

/**
 * Contador de tentativas compartilhado entre réplicas (SEC-09).
 *
 * Guarda as falhas de senha, de código de acesso e os pedidos por minuto num lugar que todas as
 * réplicas enxergam. Assim, quem tenta senhas não escapa do bloqueio só porque o balanceador
 * mandou cada tentativa para uma réplica diferente (OWASP ASVS 5.0 V6; ISO 27002:2022 8.5).
 *
 * Onde fica, nesta ordem:
 *  - **Redis** (`REDIS_URL`): o mais rápido; também serve aos pedidos por minuto.
 *  - **PostgreSQL** (`DATABASE_URL`, já usado pelo login da equipe): falhas e bloqueios. Os pedidos
 *    por minuto ficam na memória de cada réplica, para não escrever no banco a cada pedido.
 *  - **Memória**: uma réplica só (o padrão até a 0.19).
 *
 * As chaves (IP, usuário) viram um resumo SHA-256 antes de sair do processo: nem o Redis nem o banco
 * guardam quem tentou entrar. Se o armazenamento compartilhado falhar, o contador cai para a memória
 * da réplica em vez de liberar tudo, e o erro vai para o registro.
 */

export interface AttemptRule {
  /** Falhas que bloqueiam. */
  readonly max: number;
  /** Janela, contada da primeira falha. */
  readonly windowMs: number;
  /** Quanto tempo dura o bloqueio. */
  readonly blockMs: number;
}

export type AttemptStoreKind = 'redis' | 'postgres' | 'memoria';

export interface AttemptStore {
  readonly kind: AttemptStoreKind;
  /** Segundos até liberar a chave, ou 0 se está livre. */
  blocked(key: string): Promise<number>;
  /** Registra uma falha. Devolve os segundos de bloqueio quando esta falha bloqueou; senão 0. */
  fail(key: string, rule: AttemptRule): Promise<number>;
  /** Acertou: zera as falhas da chave (o bloqueio, se houver, continua até vencer). */
  clear(key: string): Promise<void>;
  /** Pedidos por janela fixa. Devolve os segundos de espera, ou 0 se o pedido pode seguir. */
  hit(key: string, limit: number, windowMs: number): Promise<number>;
  close(): Promise<void>;
}

const secs = (ms: number) => Math.max(1, Math.ceil(ms / 1000));

/** Resumo da chave: o armazenamento compartilhado nunca vê IP nem usuário. */
export function attemptKey(key: string): string {
  return createHash('sha256').update(key, 'utf8').digest('base64url').slice(0, 32);
}

// ─── Memória ──────────────────────────────────────────────────────────────────

export function createMemoryAttempts(now: () => number = Date.now, maxKeys = 20_000): AttemptStore {
  const fails = new Map<string, { count: number; first: number }>();
  const blocks = new Map<string, number>();
  const windows = new Map<string, { start: number; count: number }>();

  /** Memória limitada: limpa o vencido e, se ainda estiver cheio, o mais antigo. */
  function room<T>(map: Map<string, T>, expired: (v: T) => boolean) {
    if (map.size < maxKeys) return;
    for (const [k, v] of map) if (expired(v)) map.delete(k);
    for (const k of map.keys()) {
      if (map.size < maxKeys) break;
      map.delete(k);
    }
  }

  const store: AttemptStore = {
    kind: 'memoria',
    async blocked(key) {
      const until = blocks.get(key);
      if (until === undefined) return 0;
      const t = now();
      if (until <= t) {
        blocks.delete(key);
        return 0;
      }
      return secs(until - t);
    },
    async fail(key, rule) {
      const t = now();
      const current = fails.get(key);
      const entry = !current || t - current.first >= rule.windowMs ? { count: 0, first: t } : current;
      entry.count += 1;
      if (entry.count >= rule.max) {
        fails.delete(key);
        // Um bloqueio nunca é descartado para abrir espaço: só os vencidos saem.
        if (blocks.size >= maxKeys) for (const [k, v] of blocks) if (v <= t) blocks.delete(k);
        blocks.set(key, t + rule.blockMs);
        return secs(rule.blockMs);
      }
      if (!current) room(fails, (v) => t - v.first >= rule.windowMs);
      fails.set(key, entry);
      return 0;
    },
    async clear(key) {
      fails.delete(key);
    },
    async hit(key, limit, windowMs) {
      if (limit <= 0) return 0;
      const t = now();
      let w = windows.get(key);
      if (!w || t - w.start >= windowMs) {
        if (!w) room(windows, (v) => t - v.start >= windowMs);
        w = { start: t, count: 0 };
        windows.set(key, w);
      }
      w.count += 1;
      return w.count <= limit ? 0 : secs(w.start + windowMs - t);
    },
    async close() {},
  };
  return store;
}

// ─── Redis ────────────────────────────────────────────────────────────────────

/** O pouco do cliente Redis que o contador usa (facilita testar e trocar de biblioteca). */
export interface RedisLike {
  eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown>;
  pTTL(key: string): Promise<number>;
  del(key: string): Promise<number>;
  close?(): Promise<void>;
}

/** Soma a falha e, ao chegar no limite, troca a contagem pelo bloqueio — tudo de uma vez. */
const FAIL_SCRIPT = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
if c >= tonumber(ARGV[2]) then
  redis.call('SET', KEYS[2], '1', 'PX', ARGV[3])
  redis.call('DEL', KEYS[1])
  return 1
end
return 0`;

const HIT_SCRIPT = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
if c > tonumber(ARGV[2]) then return redis.call('PTTL', KEYS[1]) end
return 0`;

export function createRedisAttempts(redis: RedisLike, prefix = 'inspetor:'): AttemptStore {
  const k = (kind: string, key: string) => `${prefix}${kind}:${attemptKey(key)}`;
  return {
    kind: 'redis',
    async blocked(key) {
      const ms = await redis.pTTL(k('bloqueio', key));
      return ms > 0 ? secs(ms) : 0;
    },
    async fail(key, rule) {
      const blocked = await redis.eval(FAIL_SCRIPT, {
        keys: [k('falhas', key), k('bloqueio', key)],
        arguments: [String(rule.windowMs), String(rule.max), String(rule.blockMs)],
      });
      return Number(blocked) === 1 ? secs(rule.blockMs) : 0;
    },
    async clear(key) {
      await redis.del(k('falhas', key));
    },
    async hit(key, limit, windowMs) {
      if (limit <= 0) return 0;
      const ms = Number(
        await redis.eval(HIT_SCRIPT, {
          keys: [k('pedidos', key)],
          arguments: [String(windowMs), String(limit)],
        }),
      );
      return ms > 0 ? secs(ms) : ms < 0 ? secs(windowMs) : 0;
    },
    async close() {
      await redis.close?.();
    },
  };
}

/** Conecta ao Redis de `REDIS_URL` (aceita `rediss://` para TLS). */
export async function connectRedis(url: string): Promise<RedisLike> {
  const { createClient } = await import('@redis/client');
  const client = createClient({
    url,
    socket: {
      connectTimeout: 5_000,
      // Espera crescente até 5 s; o contador cai para a memória enquanto isso.
      reconnectStrategy: (retries: number) => Math.min(100 * 2 ** retries, 5_000),
    },
    // Sem fila de comandos com o Redis fora do ar: falha na hora e o contador usa a memória.
    disableOfflineQueue: true,
  });
  client.on('error', () => {});
  await client.connect();
  return {
    eval: (script, options) => client.eval(script, options) as Promise<unknown>,
    pTTL: (key) => client.pTTL(key) as Promise<number>,
    del: (key) => client.del(key) as Promise<number>,
    close: async () => {
      await client.close();
    },
  };
}

// ─── PostgreSQL ───────────────────────────────────────────────────────────────

export function createPostgresAttempts(
  db: Db,
  now: () => number = Date.now,
  local: AttemptStore = createMemoryAttempts(now),
): AttemptStore {
  const iso = (ms: number) => new Date(ms).toISOString();
  let lastSweep = 0;
  async function sweep(t: number) {
    // Limpa o que venceu há mais de um dia, no máximo uma vez por hora e por réplica.
    if (t - lastSweep < 3_600_000) return;
    lastSweep = t;
    await db.asOwner.query(
      `DELETE FROM tentativas WHERE inicio < $1 AND (bloqueado_ate IS NULL OR bloqueado_ate < $1)`,
      [iso(t - 86_400_000)],
    );
  }
  return {
    kind: 'postgres',
    async blocked(key) {
      const t = now();
      const { rows } = await db.asOwner.query<{ bloqueado_ate: Date | string | null }>(
        'SELECT bloqueado_ate FROM tentativas WHERE chave = $1',
        [attemptKey(key)],
      );
      const until = rows[0]?.bloqueado_ate ? new Date(rows[0].bloqueado_ate).getTime() : 0;
      return until > t ? secs(until - t) : 0;
    },
    async fail(key, rule) {
      const t = now();
      const { rows } = await db.asOwner.query<{ contagem: number }>(
        `INSERT INTO tentativas AS t (chave, contagem, inicio) VALUES ($1, 1, $2)
         ON CONFLICT (chave) DO UPDATE SET
           contagem = CASE WHEN t.inicio <= $3 THEN 1 ELSE t.contagem + 1 END,
           inicio   = CASE WHEN t.inicio <= $3 THEN $2::timestamptz ELSE t.inicio END
         RETURNING contagem`,
        [attemptKey(key), iso(t), iso(t - rule.windowMs)],
      );
      await sweep(t).catch(() => {});
      if (Number(rows[0]?.contagem ?? 0) < rule.max) return 0;
      await db.asOwner.query(
        'UPDATE tentativas SET contagem = 0, inicio = $2, bloqueado_ate = $3 WHERE chave = $1',
        [attemptKey(key), iso(t), iso(t + rule.blockMs)],
      );
      return secs(rule.blockMs);
    },
    async clear(key) {
      await db.asOwner.query('UPDATE tentativas SET contagem = 0 WHERE chave = $1', [attemptKey(key)]);
    },
    // Pedidos por minuto: um por pedido seria uma escrita no banco a cada clique. Fica na réplica.
    hit: (key, limit, windowMs) => local.hit(key, limit, windowMs),
    async close() {},
  };
}

// ─── Resistente a falhas ──────────────────────────────────────────────────────

/**
 * Se o Redis ou o banco falharem, conta na memória da réplica (nunca libera tudo) e avisa no
 * registro no máximo uma vez por minuto.
 */
export function withFallback(
  shared: AttemptStore,
  onError: (error: unknown) => void,
  local: AttemptStore = createMemoryAttempts(),
  now: () => number = Date.now,
): AttemptStore {
  let lastReport = -Infinity;
  const guard =
    <A extends unknown[], R>(fn: (s: AttemptStore, ...a: A) => Promise<R>) =>
    async (...a: A): Promise<R> => {
      try {
        return await fn(shared, ...a);
      } catch (error) {
        const t = now();
        if (t - lastReport >= 60_000) {
          lastReport = t;
          onError(error);
        }
        return fn(local, ...a);
      }
    };
  return {
    kind: shared.kind,
    // O bloqueio local também vale: se a falha foi contada aqui durante a queda, segue bloqueado.
    blocked: async (key) =>
      Math.max(await guard((s, k: string) => s.blocked(k))(key), await local.blocked(key)),
    fail: guard((s, k: string, r: AttemptRule) => s.fail(k, r)),
    clear: async (key) => {
      await local.clear(key);
      await guard((s, k: string) => s.clear(k))(key);
    },
    hit: guard((s, k: string, l: number, w: number) => s.hit(k, l, w)),
    close: () => shared.close(),
  };
}

/** Escolhe o armazenamento pelo ambiente: Redis, depois PostgreSQL, depois memória. */
export async function createAttemptsFromEnv(
  env: NodeJS.ProcessEnv,
  db: Db | null,
  onError: (error: unknown) => void,
): Promise<AttemptStore> {
  const redisUrl = env.REDIS_URL?.trim();
  if (redisUrl) return withFallback(createRedisAttempts(await connectRedis(redisUrl)), onError);
  if (db) return withFallback(createPostgresAttempts(db), onError);
  return createMemoryAttempts();
}
