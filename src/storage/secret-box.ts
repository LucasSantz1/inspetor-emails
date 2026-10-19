import type { EncryptedSecret } from './types';

/**
 * Criptografia das senhas guardadas no navegador (AES-GCM 256).
 *
 * A chave é gerada no próprio navegador como "não exportável" e guardada no IndexedDB:
 * nenhum script consegue ler o valor da chave, só pedir para cifrar/decifrar. Isso protege
 * contra cópias do disco/perfil e exportações, mas não contra quem controla o navegador
 * já desbloqueado — por isso o app só deve ser usado em computadores de confiança.
 */

const toB64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function generateSecretKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptSecret(key: CryptoKey, plain: string): Promise<EncryptedSecret> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plain));
  return { iv: toB64(iv), data: toB64(data) };
}

export async function decryptSecret(key: CryptoKey, secret: EncryptedSecret): Promise<string> {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(secret.iv) as BufferSource },
    key,
    fromB64(secret.data) as BufferSource,
  );
  return new TextDecoder().decode(plain);
}
