import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Portão do código de acesso da equipe: compara em tempo constante e bloqueia quem erra demais.
 *
 * Sem bloqueio, o limite geral (120 pedidos/min por IP) ainda permitiria ~170 mil tentativas por
 * dia de cada IP. Com ele, 10 erros em 15 minutos bloqueiam aquele IP por 15 minutos
 * (OWASP ASVS 5.0, V6 — proteção contra força bruta; ISO 27002:2022, controle 8.5).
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
  /** Teto de IPs acompanhados ao mesmo tempo (memória limitada). */
  readonly maxTracked?: number;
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

interface Track {
  failures: number[];
  blockedUntil: number;
}

const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();

/** Comparação em tempo constante que também não revela o tamanho do código. */
export function sameSecret(provided: string, expected: string): boolean {
  return timingSafeEqual(digest(provided), digest(expected));
}

export interface AccessGate {
  check(clientKey: string, provided: string | undefined): AccessDecision;
}

export function createAccessGate(options: AccessGateOptions): AccessGate {
  const maxFailures = options.maxFailures ?? 10;
  const windowMs = options.windowMs ?? 15 * 60_000;
  const blockMs = options.blockMs ?? 15 * 60_000;
  const now = options.now ?? Date.now;
  const maxTracked = options.maxTracked ?? 10_000;
  const tracks = new Map<string, Track>();

  function prune(t: number) {
    if (tracks.size < maxTracked) return;
    for (const [k, v] of tracks) {
      if (v.blockedUntil <= t && v.failures.every((f) => t - f > windowMs)) tracks.delete(k);
    }
    // Ainda cheio: descarta os mais antigos (sem nunca soltar um IP bloqueado antes).
    for (const [k, v] of tracks) {
      if (tracks.size < maxTracked) break;
      if (v.blockedUntil <= t) tracks.delete(k);
    }
  }

  return {
    check(clientKey, provided) {
      if (!options.required && !options.accessCode) return { ok: true };
      const t = now();
      const track = tracks.get(clientKey);
      if (track && track.blockedUntil > t) {
        return {
          ok: false,
          status: 429,
          code: 'RATE_LIMITED',
          message: 'Muitas tentativas com código errado. Aguarde alguns minutos e tente de novo.',
          retryAfter: Math.ceil((track.blockedUntil - t) / 1000),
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
        if (track) tracks.delete(clientKey);
        return { ok: true };
      }
      prune(t);
      const current = track ?? { failures: [], blockedUntil: 0 };
      current.failures = current.failures.filter((f) => t - f <= windowMs);
      current.failures.push(t);
      if (current.failures.length >= maxFailures) {
        current.blockedUntil = t + blockMs;
        current.failures = [];
      }
      tracks.set(clientKey, current);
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
