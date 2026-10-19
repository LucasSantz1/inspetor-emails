import { registrableDomain } from '../../domain/domain.js';
import { buildLookalikeIndex, findLookalike, type LookalikeMatch } from '../../domain/lookalike.js';
import type { ParsedEmail } from '../../types.js';
import { BRANDS, LOOKALIKE_TARGETS } from '../lexicon.js';
import type { Rule, Signal } from '../types.js';
import { signalsFor } from './helpers.js';

const KNOWN: readonly string[] = [...LOOKALIKE_TARGETS, ...BRANDS.flatMap((b) => b.officialDomains)];
const KNOWN_INDEX = buildLookalikeIndex(KNOWN);
/** Índice dos domínios conhecidos (bancos, governo, portais…), para outras regras. */
export const knownLookalikeIndex = () => KNOWN_INDEX;
/** Índices com o domínio de quem recebe, reaproveitados entre e-mails da mesma caixa. */
const WITH_OWN = new Map<string, ReturnType<typeof buildLookalikeIndex>>();

function indexFor(own: readonly string[]) {
  if (!own.length) return KNOWN_INDEX;
  const key = [...own].sort().join(',');
  let index = WITH_OWN.get(key);
  if (!index) {
    if (WITH_OWN.size > 200) WITH_OWN.clear();
    index = buildLookalikeIndex([...KNOWN, ...own]);
    WITH_OWN.set(key, index);
  }
  return index;
}

/** Domínio de quem recebe: imitar o domínio da própria empresa é golpe clássico (falso diretor). */
function ownDomains(email: ParsedEmail): string[] {
  const out = new Set<string>();
  const add = (address: string) => {
    const domain = address.split('@')[1];
    if (domain) out.add(registrableDomain(domain));
  };
  add(email.deliveredTo);
  for (const a of email.to) add(a.address);
  return [...out];
}

function highlight(m: LookalikeMatch): Signal['highlight'] {
  return { shown: m.shown, real: m.real, parts: m.parts };
}

export const lookalikeDomainRule: Rule = {
  id: 'lookalike-domain',
  label: 'Domínio que imita outro (letra trocada)',
  evaluate({ email }) {
    const s = signalsFor(this.id);
    const own = ownDomains(email);
    const known = indexFor(own);
    const out: Signal[] = [];

    const sender = email.from.domain ? findLookalike(email.from.domain, known) : null;
    if (sender) {
      const isOwn = own.includes(sender.real);
      out.push({
        ...s.danger(
          'phishing',
          55,
          `${sender.summary} ${
            isOwn
              ? 'É o domínio da sua própria empresa com uma letra trocada: golpe típico de “falso colega ou diretor”.'
              : 'Endereço criado para parecer o verdadeiro.'
          }`,
        ),
        highlight: highlight(sender),
      });
    }

    const seen = new Set<string>(sender ? [sender.shown] : []);
    const linkMatches: LookalikeMatch[] = [];
    for (const link of email.links) {
      if (!link.host) continue;
      const m = findLookalike(link.host, known);
      if (m && !seen.has(m.shown)) {
        seen.add(m.shown);
        linkMatches.push(m);
      }
    }
    const first = linkMatches[0];
    if (first) {
      const more =
        linkMatches.length > 1 ? ` (e mais ${linkMatches.length - 1} endereço(s) parecido(s))` : '';
      out.push({
        ...s.danger('phishing', 45, `Link para endereço falso: ${first.summary}${more}`),
        highlight: highlight(first),
      });
    }
    return out;
  },
};
