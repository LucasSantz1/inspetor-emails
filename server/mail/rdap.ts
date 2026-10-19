/**
 * Idade de domínios pelo RDAP (SEG-03), o sucessor do WHOIS: registro.br para .br, Verisign
 * para .com/.net e os demais pela tabela oficial da IANA.
 *
 * - Só o nome do domínio sai do servidor (nunca endereço de e-mail ou conteúdo).
 * - Cache em memória: 7 dias quando responde, 6 horas quando falha.
 * - Sem resposta ou com erro, devolve "indisponivel": o app segue normal, sem o aviso.
 * - Usa o mesmo cliente HTTP das integrações (só https, sem rede interna, limite de tempo e tamanho).
 */
import type { DomainAgeResult } from '../../src/shared/mail-api.js';
import { createHttpClient, type HttpClient } from '../crm/http.js';

export const IANA_BOOTSTRAP = 'https://data.iana.org/rdap/dns.json';

/** Usado enquanto a tabela da IANA não carrega (ou se ela falhar). */
const FALLBACK: Readonly<Record<string, string>> = {
  br: 'https://rdap.registro.br/',
  com: 'https://rdap.verisign.com/com/v1/',
  net: 'https://rdap.verisign.com/net/v1/',
  org: 'https://rdap.publicinterestregistry.org/rdap/',
};

const DAY = 86_400_000;

export interface RdapOptions {
  readonly http?: HttpClient;
  readonly now?: () => number;
  readonly okTtlMs?: number;
  readonly failTtlMs?: number;
  readonly bootstrapTtlMs?: number;
  readonly maxEntries?: number;
  readonly concurrency?: number;
}

interface Entry {
  readonly value: DomainAgeResult;
  readonly expires: number;
}

export type RdapLookup = (domains: readonly string[]) => Promise<DomainAgeResult[]>;

function registrationDate(json: unknown): string | null {
  const events = (json as { events?: unknown })?.events;
  if (!Array.isArray(events)) return null;
  for (const e of events) {
    const action = (e as { eventAction?: unknown })?.eventAction;
    const date = (e as { eventDate?: unknown })?.eventDate;
    if (action === 'registration' && typeof date === 'string') {
      const t = Date.parse(date);
      if (!Number.isNaN(t)) return new Date(t).toISOString();
    }
  }
  return null;
}

export function createRdapLookup(options: RdapOptions = {}): RdapLookup {
  const http = options.http ?? createHttpClient({ allowPrivateHosts: false, allowedHosts: [] });
  const now = options.now ?? Date.now;
  const okTtl = options.okTtlMs ?? 7 * DAY;
  const failTtl = options.failTtlMs ?? DAY / 4;
  const bootstrapTtl = options.bootstrapTtlMs ?? DAY;
  const maxEntries = options.maxEntries ?? 5000;
  const concurrency = options.concurrency ?? 4;

  const cache = new Map<string, Entry>();
  const inFlight = new Map<string, Promise<DomainAgeResult>>();
  let bootstrap: { map: Map<string, string>; expires: number } | null = null;
  let bootstrapLoading: Promise<void> | null = null;

  async function loadBootstrap(): Promise<void> {
    try {
      const res = await http(IANA_BOOTSTRAP, {
        fixedHost: true,
        timeoutMs: 8000,
        maxBytes: 1024 * 1024,
        headers: { Accept: 'application/json' },
      });
      if (res.status < 200 || res.status >= 300) throw new Error(`IANA ${res.status}`);
      const data = JSON.parse(res.text()) as { services?: [string[], string[]][] };
      const map = new Map<string, string>();
      for (const [tlds, urls] of data.services ?? []) {
        const url = urls.find((u) => u.startsWith('https://'));
        if (url) for (const tld of tlds) map.set(tld.toLowerCase(), url.endsWith('/') ? url : `${url}/`);
      }
      bootstrap = { map, expires: now() + bootstrapTtl };
    } catch {
      bootstrap = { map: new Map(), expires: now() + failTtl };
    }
  }

  async function baseFor(domain: string): Promise<string | null> {
    if (!bootstrap || bootstrap.expires < now()) {
      bootstrapLoading ??= loadBootstrap().finally(() => (bootstrapLoading = null));
      await bootstrapLoading;
    }
    const tld = domain.slice(domain.lastIndexOf('.') + 1);
    return bootstrap?.map.get(tld) ?? FALLBACK[tld] ?? null;
  }

  async function query(domain: string): Promise<DomainAgeResult> {
    const base = await baseFor(domain);
    if (!base) return { domain, createdAt: null, status: 'indisponivel' };
    try {
      const res = await http(`${base}domain/${encodeURIComponent(domain)}`, {
        fixedHost: true,
        timeoutMs: 5000,
        maxBytes: 512 * 1024,
        headers: { Accept: 'application/rdap+json, application/json' },
      });
      if (res.status === 404) return { domain, createdAt: null, status: 'nao-encontrado' };
      if (res.status < 200 || res.status >= 300) return { domain, createdAt: null, status: 'indisponivel' };
      const createdAt = registrationDate(JSON.parse(res.text()));
      return { domain, createdAt, status: createdAt ? 'ok' : 'indisponivel' };
    } catch {
      return { domain, createdAt: null, status: 'indisponivel' };
    }
  }

  function remember(value: DomainAgeResult) {
    if (cache.size >= maxEntries) cache.delete(cache.keys().next().value!);
    cache.set(value.domain, { value, expires: now() + (value.status === 'indisponivel' ? failTtl : okTtl) });
  }

  async function one(domain: string): Promise<DomainAgeResult> {
    const hit = cache.get(domain);
    if (hit && hit.expires > now()) return hit.value;
    let pending = inFlight.get(domain);
    if (!pending) {
      pending = query(domain)
        .then((v) => {
          remember(v);
          return v;
        })
        .finally(() => inFlight.delete(domain));
      inFlight.set(domain, pending);
    }
    return pending;
  }

  return async (domains) => {
    const unique = [...new Set(domains.map((d) => d.toLowerCase()))];
    const results = new Map<string, DomainAgeResult>();
    for (let i = 0; i < unique.length; i += concurrency) {
      const chunk = unique.slice(i, i + concurrency);
      (await Promise.all(chunk.map(one))).forEach((r) => results.set(r.domain, r));
    }
    return unique.map((d) => results.get(d)!);
  };
}
