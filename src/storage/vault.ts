/**
 * Cofre local com senha (opcional): protege os dados guardados no navegador mesmo que alguém
 * copie o perfil do navegador ou use o computador desbloqueado.
 *
 * Como funciona (cifra de envelope):
 * - uma **chave de dados** AES-GCM 256 cifra senhas das contas, chaves de CRM e o conteúdo
 *   bruto de cada e-mail guardado;
 * - essa chave só é guardada **embrulhada** por uma chave derivada da senha do cofre com
 *   PBKDF2-HMAC-SHA256 (600.000 iterações, sal aleatório de 16 bytes — recomendação da OWASP
 *   para PBKDF2 em 2023 e no Password Storage Cheat Sheet);
 * - desbloqueada, a chave de dados fica só na memória da aba, como "não exportável"; bloquear
 *   (ou fechar a aba) a descarta.
 *
 * Esquecer a senha significa perder o que está cifrado: e-mails das contas voltam pela
 * sincronização, mas análises de arquivos e senhas salvas precisam ser refeitas.
 *
 * ISO/IEC 27002:2022 8.24 (uso de criptografia) · LGPD art. 46 · OWASP ASVS 5.0 V11.
 */

export const VAULT_RECORD_ID = 'cofre';
export const DEFAULT_KDF_ITERATIONS = 600_000;
export const MIN_PASSPHRASE_LENGTH = 10;

export interface VaultRecord {
  readonly id: typeof VAULT_RECORD_ID;
  readonly version: 1;
  readonly kdf: 'PBKDF2-SHA256';
  readonly iterations: number;
  readonly salt: ArrayBuffer;
  readonly iv: ArrayBuffer;
  /** Chave de dados embrulhada (AES-GCM com a chave derivada da senha). */
  readonly wrapped: ArrayBuffer;
  readonly createdAt: number;
}

export class VaultLockedError extends Error {
  constructor() {
    super('O cofre está bloqueado. Digite a senha do cofre para continuar.');
    this.name = 'VaultLockedError';
  }
}

export class WrongPassphraseError extends Error {
  constructor() {
    super('Senha do cofre incorreta.');
    this.name = 'WrongPassphraseError';
  }
}

const enc = new TextEncoder();
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const buf = (u: Uint8Array) => u.slice().buffer as ArrayBuffer;

async function deriveWrappingKey(
  passphrase: string,
  salt: ArrayBuffer,
  iterations: number,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  );
}

async function unwrap(record: VaultRecord, wrappingKey: CryptoKey): Promise<CryptoKey> {
  return crypto.subtle.unwrapKey(
    'raw',
    record.wrapped,
    wrappingKey,
    { name: 'AES-GCM', iv: record.iv },
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function wrap(dataKey: CryptoKey, passphrase: string, iterations: number) {
  const salt = buf(random(16));
  const iv = buf(random(12));
  const wrappingKey = await deriveWrappingKey(passphrase, salt, iterations);
  const wrapped = await crypto.subtle.wrapKey('raw', dataKey, wrappingKey, { name: 'AES-GCM', iv });
  return { salt, iv, wrapped };
}

/**
 * Cria o cofre. Devolve o registro a guardar e a chave de dados já em versão não exportável.
 */
export async function createVault(
  passphrase: string,
  iterations = DEFAULT_KDF_ITERATIONS,
): Promise<{ record: VaultRecord; dataKey: CryptoKey }> {
  const problem = passphraseProblem(passphrase);
  if (problem) throw new Error(problem);
  const exportable = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
  const { salt, iv, wrapped } = await wrap(exportable, passphrase, iterations);
  const record: VaultRecord = {
    id: VAULT_RECORD_ID,
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt,
    iv,
    wrapped,
    createdAt: Date.now(),
  };
  // Reabre pela senha: a cópia em memória nunca é exportável.
  return { record, dataKey: await unlockVault(record, passphrase) };
}

export async function unlockVault(record: VaultRecord, passphrase: string): Promise<CryptoKey> {
  try {
    return await unwrap(record, await deriveWrappingKey(passphrase, record.salt, record.iterations));
  } catch {
    throw new WrongPassphraseError();
  }
}

/**
 * Troca a senha: só reembrulha a chave de dados (rápido; nada mais precisa ser recifrado).
 * Para isso a chave é aberta uma única vez como exportável, só dentro desta função.
 */
export async function changeVaultPassphrase(
  record: VaultRecord,
  current: string,
  next: string,
  iterations = record.iterations,
): Promise<VaultRecord> {
  const problem = passphraseProblem(next);
  if (problem) throw new Error(problem);
  let exportable: CryptoKey;
  try {
    exportable = await crypto.subtle.unwrapKey(
      'raw',
      record.wrapped,
      await deriveWrappingKey(current, record.salt, record.iterations),
      { name: 'AES-GCM', iv: record.iv },
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt', 'decrypt'],
    );
  } catch {
    throw new WrongPassphraseError();
  }
  const { salt, iv, wrapped } = await wrap(exportable, next, iterations);
  return { ...record, iterations, salt, iv, wrapped };
}

const COMMON = new Set([
  '1234567890',
  '0123456789',
  'qwertyuiop',
  'senha12345',
  'senhasenha',
  'password12',
  'imobiliaria',
  'inspetor123',
  'abcdefghij',
  'aaaaaaaaaa',
]);

/** Problema com a senha escolhida, ou `null` se ela serve. */
export function passphraseProblem(passphrase: string): string | null {
  const p = passphrase.normalize('NFKC');
  if (p.length < MIN_PASSPHRASE_LENGTH) return `Use pelo menos ${MIN_PASSPHRASE_LENGTH} caracteres.`;
  if (new Set(p).size < 5) return 'A senha repete poucos caracteres diferentes.';
  if (COMMON.has(p.toLowerCase())) return 'Essa senha é muito comum.';
  return null;
}

/** Força aproximada da senha (0 a 4), para o medidor da tela. */
export function passphraseStrength(passphrase: string): 0 | 1 | 2 | 3 | 4 {
  const p = passphrase.normalize('NFKC');
  if (passphraseProblem(p)) return 0;
  let pool = 0;
  if (/[a-z]/.test(p)) pool += 26;
  if (/[A-Z]/.test(p)) pool += 26;
  if (/\d/.test(p)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(p)) pool += 33;
  const bits = p.length * Math.log2(Math.max(pool, 10)) * (new Set(p).size / p.length);
  return bits >= 90 ? 4 : bits >= 70 ? 3 : bits >= 50 ? 2 : 1;
}

/* ---------------- cifra de conteúdo ---------------- */

export interface Sealed {
  readonly iv: ArrayBuffer;
  readonly data: ArrayBuffer;
}

export async function seal(key: CryptoKey, plain: ArrayBuffer): Promise<Sealed> {
  const iv = buf(random(12));
  return { iv, data: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain) };
}

export async function unseal(key: CryptoKey, sealed: Sealed): Promise<ArrayBuffer> {
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv }, key, sealed.data);
}
