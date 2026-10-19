import { createHash } from 'node:crypto';

interface Entry<T> {
  readonly value: Promise<T>;
  readonly expires: number;
}

/**
 * Cache curto em memória para listas inteiras (XML de imóveis, Jetimob): evita baixar
 * megabytes a cada busca. A chave é um hash — a chave de API nunca fica guardada em texto.
 * No servidor próprio vale para todos; na Vercel, só enquanto a função estiver “quente”.
 */
export class TtlCache<T> {
  private readonly entries = new Map<string, Entry<T>>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries = 20,
  ) {}

  static key(...parts: string[]): string {
    return createHash('sha256').update(parts.join('\u0000')).digest('hex');
  }

  async get(key: string, load: () => Promise<T>, now = Date.now()): Promise<T> {
    const hit = this.entries.get(key);
    if (hit && hit.expires > now) return hit.value;
    const value = load();
    this.entries.delete(key);
    this.entries.set(key, { value, expires: now + this.ttlMs });
    // Falhas não ficam em cache.
    value.catch(() => {
      if (this.entries.get(key)?.value === value) this.entries.delete(key);
    });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    return value;
  }

  clear(): void {
    this.entries.clear();
  }
}
