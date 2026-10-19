/**
 * Acesso ao PostgreSQL (R1). Uma interface mínima, para o app usar o `pg` em produção e o PGlite
 * (PostgreSQL embutido) nos testes, com o mesmo SQL.
 *
 * - `asOwner`: consultas de login e de sessão, antes de saber a empresa.
 * - `forCompany`: tudo o mais. Abre uma transação com `SET LOCAL ROLE inspetor_app` e
 *   `app.empresa_id`, e a Row-Level Security filtra pela empresa da sessão.
 */
export interface Queryable {
  query<T = Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<{ rows: T[] }>;
}

export interface Db {
  /** Consulta direta como dono das tabelas (sem RLS). Use só no módulo de login. */
  readonly asOwner: Queryable;
  /** Transação como dono (migrações, criação da primeira empresa). */
  ownerTx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  /** Transação restrita à empresa: RLS ativa. */
  forCompany<T>(empresaId: string, fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cliente que sabe abrir transação (o `pg` PoolClient e o PGlite servem). */
export interface TxClient extends Queryable {
  release?(): void;
}

export interface DbDriver {
  readonly query: Queryable['query'];
  /** Um cliente exclusivo para a transação. */
  connect(): Promise<TxClient>;
  end(): Promise<void>;
}

export function createDb(driver: DbDriver): Db {
  async function tx<T>(setup: (q: Queryable) => Promise<void>, fn: (q: Queryable) => Promise<T>): Promise<T> {
    const client = await driver.connect();
    try {
      await client.query('BEGIN');
      await setup(client);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release?.();
    }
  }
  return {
    asOwner: { query: (text, params) => driver.query(text, params) },
    ownerTx: (fn) => tx(async () => {}, fn),
    forCompany(empresaId, fn) {
      if (!UUID.test(empresaId)) return Promise.reject(new Error('empresa inválida'));
      return tx(async (q) => {
        await q.query('SET LOCAL ROLE inspetor_app');
        await q.query(`SELECT set_config('app.empresa_id', $1, true)`, [empresaId]);
      }, fn);
    },
    close: () => driver.end(),
  };
}

/** Driver do `pg` (produção). Carregado só quando há DATABASE_URL. */
export async function createPgDriver(url: string): Promise<DbDriver> {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({
    connectionString: url,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: 'inspetor-emails',
  });
  pool.on('error', () => {
    /* conexão ociosa caiu: o pool abre outra no próximo pedido */
  });
  return {
    query: async (text, params) => {
      const r = await pool.query(text, params as unknown[]);
      return { rows: r.rows };
    },
    connect: async () => {
      const client = await pool.connect();
      return {
        query: async (text, params) => ({ rows: (await client.query(text, params as unknown[])).rows }),
        release: () => client.release(),
      };
    },
    end: () => pool.end(),
  };
}
