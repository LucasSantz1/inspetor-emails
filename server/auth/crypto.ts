/**
 * Criptografia do login (só `node:crypto`, sem dependências nativas):
 *
 * - Senha: scrypt (N=2^17, r=8, p=1, 64 bytes, sal de 16 bytes), parâmetros recomendados pela OWASP
 *   para quem não usa Argon2id. O formato guarda os parâmetros: dá para endurecer depois sem
 *   invalidar as senhas antigas (`needsRehash`).
 * - Tokens (sessão, recuperação): 32 bytes aleatórios; no banco só o SHA-256.
 * - Senha temporária (dada pelo administrador): 15 caracteres aleatórios fáceis de ditar, válida
 *   só até a pessoa criar a dela no primeiro acesso.
 * - Segredo do segundo fator: AES-256-GCM com a chave mestra (`APP_MASTER_KEY`), fora do banco.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomInt,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';

const SCRYPT = { N: 2 ** 17, r: 8, p: 1, keylen: 64 } as const;
const MAXMEM = 256 * 1024 * 1024;

function scryptAsync(password: string, salt: Buffer, p: { N: number; r: number; p: number; keylen: number }) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password.normalize('NFKC'),
      salt,
      p.keylen,
      { N: p.N, r: p.r, p: p.p, maxmem: MAXMEM },
      (err, key) => (err ? reject(err) : resolve(key)),
    ),
  );
}

/** `scrypt$N$r$p$sal$hash` (base64). */
export async function hashPassword(password: string, params = SCRYPT): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, params);
  return ['scrypt', params.N, params.r, params.p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const params = { N: Number(n), r: Number(r), p: Number(p), keylen: expected.length };
  if (![params.N, params.r, params.p].every((v) => Number.isInteger(v) && v > 0)) return false;
  const key = await scryptAsync(password, Buffer.from(salt, 'base64'), params);
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** Senha guardada com parâmetros mais fracos que os atuais: refazer no próximo login. */
export function needsRehash(stored: string): boolean {
  const [, n, r, p] = stored.split('$');
  return Number(n) < SCRYPT.N || Number(r) < SCRYPT.r || Number(p) < SCRYPT.p;
}

/** Hash usado quando o e-mail não existe: o login leva o mesmo tempo (não revela quem tem conta). */
export const DUMMY_HASH_PROMISE = hashPassword(randomBytes(16).toString('hex'));

export const newToken = () => randomBytes(32).toString('base64url');
export const tokenHash = (token: string) => createHash('sha256').update(token, 'utf8').digest();

/* ---------- caixa com a chave mestra ---------- */

export function parseMasterKey(value: string | undefined): Buffer | null {
  if (!value?.trim()) return null;
  const key = Buffer.from(value.trim(), 'base64');
  return key.length === 32 ? key : null;
}

/** iv (12) + tag (16) + dados. `context` amarra o segredo ao dono (não dá para trocar de linha). */
export function sealWithKey(key: Buffer, plaintext: string, context: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(context, 'utf8'));
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]);
}

export function openWithKey(key: Buffer, sealed: Buffer, context: string): string {
  const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12));
  decipher.setAAD(Buffer.from(context, 'utf8'));
  decipher.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString('utf8');
}

/** Sem letras e números que se confundem ao ditar ou ler (0/o, 1/l/i). */
const READABLE = 'abcdefghjkmnpqrstuvwxyz23456789';

/** Senha temporária no formato `abcd-efgh-jkmn` (12 sorteios de 31 símbolos ≈ 59 bits). */
export function newTemporaryPassword(): string {
  let out = '';
  for (let i = 0; i < 12; i++) {
    if (i && i % 4 === 0) out += '-';
    out += READABLE[randomInt(READABLE.length)];
  }
  return out;
}
