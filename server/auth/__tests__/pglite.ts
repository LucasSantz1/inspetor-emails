/**
 * PostgreSQL embutido (PGlite) para os testes: o mesmo SQL das migrações, sem servidor. Tem
 * Row-Level Security de verdade (o papel `inspetor_app` não é superusuário).
 */
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { createDb, type Db, type DbDriver } from '../../db/db.js';
import { migrate } from '../../db/migrate.js';

export async function testDb(): Promise<{ db: Db; pg: PGlite }> {
  const pg = await PGlite.create({ extensions: { citext, pgcrypto } });
  const run = async (text: string, params?: readonly unknown[]) => {
    if (!params?.length && text.includes(';')) {
      await pg.exec(text);
      return { rows: [] };
    }
    const r = await pg.query(text, params as unknown[]);
    return { rows: r.rows as never[] };
  };
  // PGlite tem uma conexão só: as transações são em série.
  let chain: Promise<unknown> = Promise.resolve();
  const driver: DbDriver = {
    query: (text, params) => run(text, params),
    connect: () =>
      new Promise((resolve) => {
        chain = chain.then(
          () =>
            new Promise<void>((done) =>
              resolve({ query: (text, params) => run(text, params), release: () => done() }),
            ),
        );
      }),
    end: () => pg.close(),
  };
  const db = createDb(driver);
  await migrate(db);
  return { db, pg };
}
