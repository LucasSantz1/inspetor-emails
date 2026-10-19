/**
 * Migrações versionadas (`server/db/migrations/NNNN_nome.sql`), aplicadas em ordem, cada uma numa
 * transação, e registradas em `migracoes`. O servidor aplica as pendentes ao subir; também dá
 * para rodar à mão: `npm run db:migrate`.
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

export async function migrate(
  db: Db,
  migrations: readonly Migration[] = loadMigrations(),
): Promise<string[]> {
  await db.asOwner.query(
    `CREATE TABLE IF NOT EXISTS migracoes (id text PRIMARY KEY, aplicada_em timestamptz NOT NULL DEFAULT now())`,
  );
  const { rows } = await db.asOwner.query<{ id: string }>('SELECT id FROM migracoes');
  const done = new Set(rows.map((r) => r.id));
  const applied: string[] = [];
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    await db.ownerTx(async (q) => {
      await q.query(m.sql);
      await q.query('INSERT INTO migracoes (id) VALUES ($1)', [m.id]);
    });
    applied.push(m.id);
  }
  return applied;
}
