/**
 * `npm run db:migrate`: aplica as migrações pendentes no banco de DATABASE_URL e sai.
 * O servidor também aplica ao subir; este comando serve para conferir antes de uma atualização.
 */
import { createDb, createPgDriver } from './db.js';
import { migrate } from './migrate.js';

const url = process.env.DATABASE_URL?.trim();
if (!url) {
  console.error('Defina DATABASE_URL (veja .env.example).');
  process.exit(1);
}
const db = createDb(await createPgDriver(url));
try {
  const applied = await migrate(db);
  process.stdout.write(
    `${applied.length ? `Migrações aplicadas: ${applied.join(', ')}` : 'Banco já está atualizado.'}\n`,
  );
} finally {
  await db.close();
}
