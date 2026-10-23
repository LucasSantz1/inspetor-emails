import { createHash, timingSafeEqual } from 'node:crypto';
import { createMemoryAttempts, type AttemptRule, type AttemptStore } from './attempts.js';

/**
 * Portão do código de acesso da equipe: compara em tempo constante e bloqueia quem erra demais.
 *
 * Sem bloqueio, o limite geral (120 pedidos/min por IP) ainda permitiria ~170 mil tentativas por
 * dia de cada IP. Com ele, 10 erros em 15 minutos bloqueiam aquele IP por 15 minutos
 * (OWASP ASVS 5.0, V6 — proteção contra força bruta; ISO 27002:2022, controle 8.5).
 *
 * Com várias réplicas, o contador fica no Redis ou no PostgreSQL (SEC-09, `attempts.ts`): errar
 * em réplicas diferentes soma do mesmo jeito.
 */

export interface AccessGateOptions {
  /** Código configurado (APP_ACCESS_CODE). `null` = sem código. */
  readonly accessCode: string | null;
  /** Exige o código mesmo sem configuração (produção). */
  readonly required: boolean;
  readonly maxFailures?: number;
  readonly windowMs?: number;
  readonly blockMs?: number;
  readonly now?: () => number;
  /** Teto de IPs acompanhados ao mesmo tempo, quando o contador fica na memória. */
  readonly maxTracked?: number;
  /** Onde contar as falhas (SEC-09). Padrão: memória desta réplica. */
  readonly store?: AttemptStore;
}

export type AccessDecision =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly status: 401 | 429;
      readonly code: 'ACCESS_DENIED' | 'RATE_LIMITED';
      readonly message: string;
      /** Segundos até poder tentar de novo (429). */
      readonly retryAfter?: number;
      /** Evento para o registro de segurança (sem o código digitado). */
      readonly event: 'codigo_ausente' | 'codigo_invalido' | 'bloqueado' | 'sem_codigo_configurado';
    };

const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();

/** Comparação em tempo constante que também não revela o tamanho do código. */
export function sameSecret(provided: string, expected: string): boolean {
  return timingSafeEqual(digest(provided), digest(expected));
}

export interface AccessGate {
  check(clientKey: string, provided: string | undefined): Promise<AccessDecision>;
}

export function createAccessGate(options: AccessGateOptions): AccessGate {
  const rule: AttemptRule = {
    max: options.maxFailures ?? 10,
    windowMs: options.windowMs ?? 15 * 60_000,
    blockMs: options.blockMs ?? 15 * 60_000,
  };
  const store = options.store ?? createMemoryAttempts(options.now, options.maxTracked ?? 10_000);
  const key = (clientKey: string) => `codigo:${clientKey}`;

  return {
    async check(clientKey, provided) {
      if (!options.required && !options.accessCode) return { ok: true };
      const wait = await store.blocked(key(clientKey));
      if (wait > 0) {
        return {
          ok: false,
          status: 429,
          code: 'RATE_LIMITED',
          message: 'Muitas tentativas com código errado. Aguarde alguns minutos e tente de novo.',
          retryAfter: wait,
          event: 'bloqueado',
        };
      }
      if (!options.accessCode) {
        return {
          ok: false,
          status: 401,
          code: 'ACCESS_DENIED',
          message: 'O servidor não tem código de acesso configurado (variável APP_ACCESS_CODE).',
          event: 'sem_codigo_configurado',
        };
      }
      if (provided && sameSecret(provided, options.accessCode)) {
        // Acertou: zera as falhas desse IP.
        await store.clear(key(clientKey));
        return { ok: true };
      }
      await store.fail(key(clientKey), rule);
      return {
        ok: false,
        status: 401,
        code: 'ACCESS_DENIED',
        message: provided ? 'Código de acesso inválido.' : 'Informe o código de acesso da equipe.',
        event: provided ? 'codigo_invalido' : 'codigo_ausente',
      };
    },
  };
}
