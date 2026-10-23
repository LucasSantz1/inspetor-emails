/**
 * `npm run chaves:rotacionar`: troca a chave mestra sem perder nada (PLT-08).
 *
 * 1. Gere a nova: `openssl rand -base64 32`.
 * 2. No `.env`: a nova em `APP_MASTER_KEY` e a antiga em `APP_MASTER_KEY_ANTERIOR`.
 * 3. Reinicie o app (ele já abre o que foi cifrado com a antiga) e rode este comando: ele recifra
 *    as chaves de dados das contas de e-mail e os segredos do segundo fator com a nova.
 * 4. Depois de conferir, apague `APP_MASTER_KEY_ANTERIOR` e guarde a nova no cofre da empresa.
 */
import { createDb, createPgDriver } from '../db/db.js';
import { migrate } from '../db/migrate.js';
import { openWithRing, parseKeyList, parseMasterKey, sealWithKey, type Keyring } from './crypto.js';
import { rotateKeys } from './mail-accounts.js';

const url = process.env.DATABASE_URL?.trim();
const current = parseMasterKey(process.env.APP_MASTER_KEY);
if (!url || !current) {
  console.error(
    'Defina DATABASE_URL e APP_MASTER_KEY (a chave nova). A antiga vai em APP_MASTER_KEY_ANTERIOR.',
  );
  process.exit(1);
}
const ring: Keyring = { current, previous: parseKeyList(process.env.APP_MASTER_KEY_ANTERIOR) };
const db = createDb(await createPgDriver(url));
try {
  await migrate(db);
  const totals = await db.ownerTx((q) =>
    rotateKeys(q, ring, {
      rewrapTotp: (sealed, userId) =>
        sealWithKey(ring.current, openWithRing(ring, sealed, `totp:${userId}`), `totp:${userId}`),
    }),
  );
  process.stdout.write(
    `Chave mestra rotacionada: ${totals.contas} conta(s) de e-mail e ${totals.segundoFator} segundo(s) fator(es) recifrados.\n` +
      'Confira o acesso e então apague APP_MASTER_KEY_ANTERIOR do .env.\n',
  );
} finally {
  await db.close();
}
