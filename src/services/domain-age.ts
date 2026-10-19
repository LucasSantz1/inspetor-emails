/**
 * Consulta de idade de domínios (SEG-03), do lado do navegador.
 *
 * Escolhe poucos domínios por pasta (remetentes e links), pula os conhecidos (bancos, governo,
 * provedores, portais, as próprias contas) e os consultados há menos de 7 dias, e pede ao servidor
 * do app, que consulta o RDAP. Qualquer falha é silenciosa: o app segue sem o aviso.
 */
import { registrableDomain } from '@/core';
import { BRANDS, LOOKALIKE_TARGETS } from '@/core/analysis/lexicon';
import type { DomainCheck } from '@/storage';
import type { InspectedEmail } from './inspection';
import { callMail, MailApiError, type Fetcher } from './mail/api-client';

const DAY = 86_400_000;
export const RECHECK_AFTER_MS = 7 * DAY;
export const MAX_DOMAINS_PER_CALL = 30;
const MAX_LINK_DOMAINS_PER_EMAIL = 3;

const FREEMAIL = new Set([
  'gmail.com',
  'googlemail.com',
  'hotmail.com',
  'hotmail.com.br',
  'outlook.com',
  'outlook.com.br',
  'live.com',
  'msn.com',
  'yahoo.com',
  'yahoo.com.br',
  'icloud.com',
  'me.com',
  'uol.com.br',
  'bol.com.br',
  'terra.com.br',
  'ig.com.br',
  'globo.com',
  'protonmail.com',
  'proton.me',
]);

const WELL_KNOWN = new Set(
  [...LOOKALIKE_TARGETS, ...BRANDS.flatMap((b) => b.officialDomains)].map((d) => registrableDomain(d)),
);

/** Domínios que vale consultar nesta pasta, os remetentes primeiro. */
export function domainsToCheck(
  emails: readonly InspectedEmail[],
  checked: Readonly<Record<string, DomainCheck>>,
  ownDomains: readonly string[] = [],
  now = Date.now(),
): string[] {
  const own = new Set(ownDomains.map((d) => registrableDomain(d)));
  const wanted = new Set<string>();
  const consider = (host: string) => {
    const d = registrableDomain(host);
    if (!d || !d.includes('.') || /^[\d.]+$/.test(d) || d.startsWith('[')) return;
    if (FREEMAIL.has(d) || WELL_KNOWN.has(d) || own.has(d)) return;
    const c = checked[d];
    if (c && now - c.checkedAt < RECHECK_AFTER_MS) return;
    wanted.add(d);
  };
  for (const e of emails) if (e.parsed.from.domain) consider(e.parsed.from.domain);
  for (const e of emails) {
    const qrHosts = (e.parsed.qrCodes ?? []).map((q) => q.link?.host ?? '');
    const hosts = [...new Set([...qrHosts, ...e.parsed.links.map((l) => l.host)].filter(Boolean))].slice(
      0,
      MAX_LINK_DOMAINS_PER_EMAIL,
    );
    hosts.forEach(consider);
  }
  return [...wanted];
}

/** Desligado nesta sessão (sem servidor, sem código de acesso, consulta desligada). */
let disabledThisSession = false;

export function resetDomainAgeSession() {
  disabledThisSession = false;
}

/**
 * Pergunta ao servidor a data de registro dos domínios. Devolve só o que foi respondido
 * (domínios sem resposta voltam a ser tentados em outra abertura da pasta).
 */
export async function fetchDomainChecks(
  domains: readonly string[],
  fetcher: Fetcher = fetch,
  now = Date.now(),
): Promise<Record<string, DomainCheck>> {
  if (disabledThisSession || !domains.length) return {};
  const out: Record<string, DomainCheck> = {};
  for (let i = 0; i < domains.length; i += MAX_DOMAINS_PER_CALL) {
    try {
      const { results } = await callMail(
        'domainAge',
        { domains: domains.slice(i, i + MAX_DOMAINS_PER_CALL) },
        fetcher,
      );
      for (const r of results) {
        if (r.status === 'desligado') disabledThisSession = true;
        if (r.status === 'ok' || r.status === 'nao-encontrado') {
          out[r.domain] = { createdAt: r.createdAt, checkedAt: now };
        }
      }
    } catch (e) {
      // Sem servidor do app, sem código de acesso ou rede fora: não insiste nesta sessão.
      if (e instanceof MailApiError && ['UNAVAILABLE', 'ACCESS_DENIED', 'NETWORK'].includes(e.code)) {
        disabledThisSession = true;
      }
      break;
    }
  }
  return out;
}
