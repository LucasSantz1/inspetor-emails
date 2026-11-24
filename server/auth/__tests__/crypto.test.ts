// @vitest-environment node
/** AES-256-GCM das senhas e segredos: etiqueta de 16 bytes sempre conferida. */
import { randomBytes } from 'node:crypto';
import { openWithKey, sealWithKey } from '../crypto.js';

const key = randomBytes(32);

describe('cifra com etiqueta de autenticação', () => {
  it('abre o que cifrou, só com o mesmo contexto', () => {
    const sealed = sealWithKey(key, 'senha-de-teste', 'conta:1');
    expect(openWithKey(key, sealed, 'conta:1')).toBe('senha-de-teste');
    expect(() => openWithKey(key, sealed, 'conta:2')).toThrow();
  });

  it('recusa cifrado cortado (etiqueta curta) e etiqueta alterada', () => {
    const sealed = sealWithKey(key, 'senha-de-teste', 'conta:1');
    // Só iv + 4 bytes de etiqueta: sem o tamanho fixo, o GCM aceitaria uma etiqueta curta.
    expect(() => openWithKey(key, sealed.subarray(0, 16), 'conta:1')).toThrow(/incompleto/);
    const tampered = Buffer.from(sealed);
    tampered[13] = tampered[13]! ^ 1;
    expect(() => openWithKey(key, tampered, 'conta:1')).toThrow();
  });
});
