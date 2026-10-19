/**
 * Limite de pedidos por janela fixa de 1 minuto, em memória.
 *
 * Protege o código de acesso contra tentativas em massa e o servidor de e-mail contra abuso.
 * Com várias réplicas (release R3), este limite passa para o Redis; a interface continua a mesma.
 */
export interface RateLimiter {
  /** Registra um pedido. Retorna quantos segundos esperar, ou 0 se o pedido pode seguir. */
  hit(key: string): number;
}

export function createRateLimiter(
  perMinute: number,
  now: () => number = Date.now,
  maxKeys = 10_000,
): RateLimiter {
  const windowMs = 60_000;
  const buckets = new Map<string, { start: number; count: number }>();
  return {
    hit(key) {
      if (perMinute <= 0) return 0;
      const t = now();
      let bucket = buckets.get(key);
      if (!bucket || t - bucket.start >= windowMs) {
        if (!bucket && buckets.size >= maxKeys) {
          // Limpa janelas vencidas; se ainda estiver cheio, descarta a mais antiga.
          for (const [k, b] of buckets) if (t - b.start >= windowMs) buckets.delete(k);
          if (buckets.size >= maxKeys) {
            const oldest = buckets.keys().next();
            if (!oldest.done) buckets.delete(oldest.value);
          }
        }
        bucket = { start: t, count: 0 };
        buckets.set(key, bucket);
      }
      bucket.count += 1;
      if (bucket.count <= perMinute) return 0;
      return Math.max(1, Math.ceil((bucket.start + windowMs - t) / 1000));
    },
  };
}
