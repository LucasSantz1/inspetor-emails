/**
 * Migrações versionadas (`server/db/migrations/NNNN_nome.sql`), aplicadas em ordem numa transação
 * com bloqueio (várias réplicas podem subir juntas) e registradas em `migracoes`. O servidor aplica
 * as pendentes ao subir; também dá para rodar à mão: `npm run db:migrate`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import type { Db } from './db.js';

export const MIGRATIONS_DIR = new URL('./migrations/', import.meta.url);

export interface Migration {
  readonly id: string;
  readonly sql: string;
}

export function loadMigrations(dir: URL = MIGRATIONS_DIR): Migration[] {
  return readdirSync(dir)
    .filter((f) => /^\d{4}_[\w-]+\.sql$/.test(f))
    .sort()
    .map((f) => ({ id: f.replace(/\.sql$/, ''), sql: readFileSync(new URL(f, dir), 'utf8') }));
}

/** Número fixo do bloqueio das migrações (qualquer valor; só precisa ser o mesmo em toda réplica). */
const MIGRATION_LOCK = 7_366_118_401;

/**
 * Aplica as pendentes numa transação só, com um bloqueio do PostgreSQL: com várias réplicas
 * subindo juntas, uma aplica e as outras esperam e encontram tudo pronto (sem migração em dobro).
 */
export async function migrate(
  db: Db,
  migrations: readonly Migration[] = loadMigrations(),
): Promise<string[]> {
  return db.ownerTx(async (q) => {
    await q.query(`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK})`);
    await q.query(
      `CREATE TABLE IF NOT EXISTS migracoes (id text PRIMARY KEY, aplicada_em timestamptz NOT NULL DEFAULT now())`,
    );
    const { rows } = await q.query<{ id: string }>('SELECT id FROM migracoes');
    const done = new Set(rows.map((r) => r.id));
    const applied: string[] = [];
    for (const m of migrations) {
      if (done.has(m.id)) continue;
      await q.query(m.sql);
      await q.query('INSERT INTO migracoes (id) VALUES ($1)', [m.id]);
      applied.push(m.id);
    }
    return applied;
  });
}
