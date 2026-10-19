/**
 * Domínios que imitam outro (SEG-02): letra trocada por outra parecida («rn» no lugar de «m»,
 * «а» cirílico no lugar de «a», «0» no lugar de «o», acento a mais) ou erro de digitação
 * proposital (uma letra a mais, a menos ou trocada de lugar).
 *
 * A comparação usa um "esqueleto" visual inspirado no Unicode TR39 (confusables): duas
 * grafias que viram o mesmo esqueleto parecem iguais para quem lê.
 */
import { registrableDomain } from './domain.js';
import { hostToUnicode } from './punycode.js';

/** Sequências de duas letras que parecem uma só. */
const MULTI: Readonly<Record<string, string>> = { rn: 'm', vv: 'w', cl: 'd' };

/** Caracteres que parecem letras latinas (depois de tirar acentos). */
const SINGLE: Readonly<Record<string, string>> = {
  // cirílico
  а: 'a',
  е: 'e',
  ё: 'e',
  о: 'o',
  р: 'p',
  с: 'c',
  у: 'y',
  х: 'x',
  ѕ: 's',
  і: 'l',
  ї: 'l',
  ј: 'j',
  һ: 'h',
  ԁ: 'd',
  ԛ: 'q',
  ԝ: 'w',
  ӏ: 'l',
  к: 'k',
  м: 'm',
  ь: 'b',
  п: 'n',
  // grego
  α: 'a',
  ο: 'o',
  ρ: 'p',
  ν: 'v',
  ι: 'l',
  κ: 'k',
  υ: 'u',
  χ: 'x',
  ε: 'e',
  τ: 't',
  // latinos parecidos
  ı: 'l',
  ɩ: 'l',
  ł: 'l',
  ŀ: 'l',
  ø: 'o',
  đ: 'd',
  ħ: 'h',
  ɡ: 'g',
  // números e letras ambíguas
  '0': 'o',
  '1': 'l',
  i: 'l',
};

interface Piece {
  readonly text: string;
  readonly skel: string;
}

function pieces(value: string): Piece[] {
  const chars = [...value.toLowerCase()];
  const out: Piece[] = [];
  for (let i = 0; i < chars.length; i++) {
    const pair = (chars[i] ?? '') + (chars[i + 1] ?? '');
    if (MULTI[pair]) {
      out.push({ text: pair, skel: MULTI[pair] });
      i++;
      continue;
    }
    const ch = chars[i] ?? '';
    const base = ch.normalize('NFD').replace(/\p{M}/gu, '');
    out.push({ text: ch, skel: SINGLE[base] ?? SINGLE[ch] ?? base });
  }
  return out;
}

/** Forma visual canônica: textos que parecem iguais têm o mesmo esqueleto. */
export function visualSkeleton(value: string): string {
  return pieces(value)
    .map((p) => p.skel)
    .join('');
}

/** Distância de edição com troca de letras vizinhas (Damerau–Levenshtein restrita). */
export function editDistance(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  const d: number[][] = Array.from({ length: x.length + 1 }, (_, i) =>
    Array.from({ length: y.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= x.length; i++) {
    for (let j = 1; j <= y.length; j++) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1])
        v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
    }
  }
  return d[x.length]![y.length]!;
}

export interface LookalikePart {
  /** Trecho como aparece no domínio suspeito. */
  readonly shown: string;
  /** Trecho correspondente no domínio verdadeiro. */
  readonly real: string;
  readonly changed: boolean;
}

export interface LookalikeMatch {
  /** Domínio suspeito (forma legível, com acentos e outros alfabetos). */
  readonly shown: string;
  /** Domínio verdadeiro que ele imita. */
  readonly real: string;
  readonly kind: 'visual' | 'digitacao';
  readonly parts: readonly LookalikePart[];
  /** Frase pronta: «rnercadolivre.com.br» imita «mercadolivre.com.br»: «rn» no lugar de «m». */
  readonly summary: string;
}

/** Alinha os dois domínios trecho a trecho pelo esqueleto (troca visual). */
function visualParts(shown: string, real: string): LookalikePart[] {
  const a = pieces(shown);
  const b = pieces(real);
  const parts: LookalikePart[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    let sa = '';
    let sb = '';
    let ta = '';
    let tb = '';
    do {
      if ((sa.length <= sb.length && i < a.length) || j >= b.length) {
        sa += a[i]!.skel;
        ta += a[i]!.text;
        i++;
      } else {
        sb += b[j]!.skel;
        tb += b[j]!.text;
        j++;
      }
    } while (sa !== sb && (i < a.length || j < b.length));
    const last = parts[parts.length - 1];
    const changed = ta !== tb;
    if (last && !last.changed && !changed) {
      parts[parts.length - 1] = { shown: last.shown + ta, real: last.real + tb, changed: false };
    } else {
      parts.push({ shown: ta, real: tb, changed });
    }
  }
  return parts;
}

/** Uma edição só (digitação): prefixo e sufixo iguais, o meio é o que mudou. */
function typoParts(shown: string, real: string): LookalikePart[] {
  const a = [...shown];
  const b = [...real];
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const parts: LookalikePart[] = [];
  const push = (x: string, y: string, changed: boolean) => {
    if (x || y) parts.push({ shown: x, real: y, changed });
  };
  push(a.slice(0, p).join(''), b.slice(0, p).join(''), false);
  push(a.slice(p, a.length - s).join(''), b.slice(p, b.length - s).join(''), true);
  push(a.slice(a.length - s).join(''), b.slice(b.length - s).join(''), false);
  return parts;
}

const SCRIPT_NAMES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\p{Script=Cyrillic}/u, 'do alfabeto cirílico'],
  [/\p{Script=Greek}/u, 'do alfabeto grego'],
];

function describe(part: LookalikePart): string {
  const { shown, real } = part;
  if (!shown) return `falta «${real}»`;
  if (!real) return `«${shown}» a mais`;
  const script = SCRIPT_NAMES.find(([re]) => re.test(shown))?.[1];
  if (script) return `«${shown}» ${script} no lugar de «${real}»`;
  if (/^\d$/.test(shown) && /^\p{L}$/u.test(real)) return `o número «${shown}» no lugar da letra «${real}»`;
  if (shown.normalize('NFD').replace(/\p{M}/gu, '') === real)
    return `«${shown}» com acento no lugar de «${real}»`;
  if ([...shown].length === 2 && [...real].length === 2 && [...shown].reverse().join('') === real) {
    return `«${shown}» com as letras trocadas de lugar («${real}»)`;
  }
  return `«${shown}» no lugar de «${real}»`;
}

function splitDomain(reg: string): { label: string; suffix: string } {
  const dot = reg.indexOf('.');
  return dot === -1 ? { label: reg, suffix: '' } : { label: reg.slice(0, dot), suffix: reg.slice(dot + 1) };
}

/** Domínios legítimos que ficam a uma letra de outro conhecido (não são imitação). */
const KNOWN_NEIGHBOURS: ReadonlySet<string> = new Set([
  'mail.com',
  'ymail.com',
  'email.com',
  'live.com',
  'gmx.com',
]);

/** Rótulos curtos demais geram falso alarme por digitação (ex.: «bb», «uol»). */
const MIN_TYPO_LABEL = 5;

interface Target {
  readonly real: string;
  readonly label: string;
  readonly suffix: string;
  readonly labelLength: number;
}

/** Domínios conhecidos já preparados (esqueleto, rótulo, final) para comparar rápido. */
export interface LookalikeIndex {
  readonly domains: ReadonlySet<string>;
  readonly bySkeleton: ReadonlyMap<string, string>;
  readonly bySuffix: ReadonlyMap<string, readonly Target[]>;
}

export function buildLookalikeIndex(knownDomains: Iterable<string>): LookalikeIndex {
  const domains = new Set<string>();
  const bySkeleton = new Map<string, string>();
  const bySuffix = new Map<string, Target[]>();
  for (const d of knownDomains) {
    const real = registrableDomain(hostToUnicode(d.toLowerCase()));
    if (!real || domains.has(real)) continue;
    domains.add(real);
    const skel = visualSkeleton(real);
    if (!bySkeleton.has(skel)) bySkeleton.set(skel, real);
    const { label, suffix } = splitDomain(real);
    const labelLength = [...label].length;
    if (labelLength < MIN_TYPO_LABEL) continue;
    const list = bySuffix.get(suffix) ?? [];
    list.push({ real, label, suffix, labelLength });
    bySuffix.set(suffix, list);
  }
  return { domains, bySkeleton, bySuffix };
}

function isIndex(value: unknown): value is LookalikeIndex {
  return typeof value === 'object' && value !== null && 'bySkeleton' in value;
}

/**
 * Procura, entre os domínios conhecidos, um que o domínio informado imita.
 * Subdomínios do próprio domínio conhecido e o próprio domínio nunca são imitação.
 * Para muitas consultas, passe um índice pronto (`buildLookalikeIndex`).
 */
export function findLookalike(host: string, known: Iterable<string> | LookalikeIndex): LookalikeMatch | null {
  const index = isIndex(known) ? known : buildLookalikeIndex(known);
  const shownHost = hostToUnicode((host ?? '').toLowerCase().replace(/\.$/, ''));
  const shown = registrableDomain(shownHost);
  if (!shown || !shown.includes('.') || KNOWN_NEIGHBOURS.has(shown) || index.domains.has(shown)) return null;

  const visual = index.bySkeleton.get(visualSkeleton(shown));
  if (visual) return build(shown, visual, 'visual', visualParts(shown, visual));

  const { label, suffix } = splitDomain(shown);
  const length = [...label].length;
  for (const t of index.bySuffix.get(suffix) ?? []) {
    if (Math.abs(t.labelLength - length) <= 1 && editDistance(label, t.label) === 1) {
      return build(shown, t.real, 'digitacao', typoParts(shown, t.real));
    }
  }
  return null;
}

function build(
  shown: string,
  real: string,
  kind: LookalikeMatch['kind'],
  parts: LookalikePart[],
): LookalikeMatch {
  const changes = parts.filter((p) => p.changed).map(describe);
  return { shown, real, kind, parts, summary: `«${shown}» imita «${real}»: ${changes.join('; ')}.` };
}
