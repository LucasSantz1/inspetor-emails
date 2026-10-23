import { createMemoryAttempts, type AttemptStore } from '../security/attempts.js';

/**
 * Limite de pedidos por janela fixa de 1 minuto.
 *
 * Protege o código de acesso contra tentativas em massa e o servidor de e-mail contra abuso. Com
 * `REDIS_URL`, a contagem é compartilhada entre as réplicas (SEC-09); sem ela, vale por réplica.
 */
export interface RateLimiter {
  /** Registra um pedido. Retorna quantos segundos esperar, ou 0 se o pedido pode seguir. */
  hit(key: string): Promise<number>;
}

export function createRateLimiter(
  perMinute: number,
  now: () => number = Date.now,
  maxKeys = 10_000,
  store: AttemptStore = createMemoryAttempts(now, maxKeys),
): RateLimiter {
  return { hit: (key) => store.hit(`pedidos:${key}`, perMinute, 60_000) };
}
