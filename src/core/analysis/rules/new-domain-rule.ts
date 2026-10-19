import { registrableDomain } from '../../domain/domain.js';
import type { Rule, Signal } from '../types.js';
import { signalsFor } from './helpers.js';

/** Abaixo disso o domínio é "recém-criado" (SEG-03). */
export const NEW_DOMAIN_DAYS = 30;
/** Abaixo disso, é quase sempre montado para o golpe. */
export const VERY_NEW_DOMAIN_DAYS = 7;

const ago = (days: number) => (days <= 0 ? 'hoje' : days === 1 ? 'há 1 dia' : `há ${days} dias`);

/**
 * Domínio criado há poucos dias (consulta RDAP feita depois da análise, com cache). Golpes usam
 * domínios novos porque os antigos já caíram em listas de bloqueio. Sem a consulta, a regra não diz
 * nada: o app segue normal.
 */
export const newDomainRule: Rule = {
  id: 'new-domain',
  label: 'Domínio criado há poucos dias',
  evaluate({ email, facts }) {
    const s = signalsFor(this.id);
    const out: Signal[] = [];
    const age = (host: string) => facts.ageDays[registrableDomain(host)];
    const sender = email.from.domain ? registrableDomain(email.from.domain) : '';
    const senderAge = sender ? age(sender) : undefined;
    if (senderAge !== undefined && senderAge < NEW_DOMAIN_DAYS) {
      const text = `O domínio do remetente («${sender}») foi registrado ${ago(senderAge)}. Golpes costumam usar domínios recém-criados; empresas de verdade raramente escrevem de um domínio tão novo.`;
      out.push(
        senderAge < VERY_NEW_DOMAIN_DAYS ? s.danger('phishing', 20, text) : s.warning('caution', 12, text),
      );
    }
    let newest: { domain: string; days: number } | null = null;
    for (const link of email.links) {
      if (!link.host) continue;
      const domain = registrableDomain(link.host);
      const days = facts.ageDays[domain];
      if (domain === sender || days === undefined || days >= NEW_DOMAIN_DAYS) continue;
      if (!newest || days < newest.days) newest = { domain, days };
    }
    if (newest) {
      const text = `Link para domínio registrado ${ago(newest.days)} («${newest.domain}»). Páginas de golpe costumam ficar em domínios novos.`;
      out.push(
        newest.days < VERY_NEW_DOMAIN_DAYS ? s.danger('phishing', 15, text) : s.warning('caution', 10, text),
      );
    }
    return out;
  },
};
