import type { CrmProperty, PropertyPurpose } from '../../src/shared/crm-providers.js';
import type { z } from 'zod';
import type { propertyQuerySchema } from '../../src/shared/crm-api.js';

export type ParsedPropertyQuery = z.infer<typeof propertyQuerySchema>;

/** Lê um valor por caminho com pontos: "data.items", "fotos.0.url", "contato.email". */
export function pick(source: unknown, path: string | undefined): unknown {
  if (!path) return undefined;
  let current: unknown = source;
  for (const part of path.split('.')) {
    // Caminhos vêm da tela (API personalizada): nunca percorre o protótipo dos objetos.
    if (part === '__proto__' || part === 'prototype' || part === 'constructor') return undefined;
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current) && /^\d+$/.test(part)) current = current[Number(part)];
    else if (typeof current === 'object' && Object.hasOwn(current, part))
      current = (current as Record<string, unknown>)[part];
    else if (typeof current === 'object') return undefined;
    else return undefined;
  }
  return current;
}

/** Primeiro valor preenchido entre vários caminhos possíveis (APIs mudam nomes entre versões). */
export function pickFirst(source: unknown, ...paths: string[]): unknown {
  for (const p of paths) {
    const v = pick(source, p);
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

export function toText(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'object') {
    const inner = (value as Record<string, unknown>)['#text'] ?? (value as Record<string, unknown>).value;
    return inner === undefined ? undefined : toText(inner);
  }
  const s = String(value).trim();
  return s ? s : undefined;
}

/**
 * Número a partir de formatos brasileiros e internacionais:
 * 450000, "450000.00", "450.000,00", "R$ 1.234,56", "1,234.56".
 */
export function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  const text = toText(value);
  if (!text) return undefined;
  let s = text.replace(/[^\d.,-]/g, '');
  if (!/\d/.test(s)) return undefined;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > lastDot) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (lastDot > lastComma && lastComma >= 0) {
    s = s.replace(/,/g, '');
  } else if (lastComma < 0 && lastDot >= 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, ''); // "450.000" = 450 mil
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

export const positive = (n: number | undefined) => (n !== undefined && n > 0 ? n : undefined);

export function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function purposeFrom(sale: number | undefined, rent: number | undefined): PropertyPurpose | undefined {
  if (sale && rent) return 'venda-aluguel';
  if (sale) return 'venda';
  if (rent) return 'aluguel';
  return undefined;
}

/** Troca {codigo} (ou {code}) pelo código do imóvel. */
export function fillPropertyUrl(template: string | undefined, code: string): string | undefined {
  if (!template?.trim()) return undefined;
  const url = template.trim().replace(/\{(codigo|code|id)\}/gi, encodeURIComponent(code));
  return /^https?:\/\//i.test(url) ? url : undefined;
}

export function safeHttpUrl(value: unknown): string | undefined {
  const s = toText(value);
  if (!s) return undefined;
  const fixed = s.startsWith('//') ? `https:${s}` : s;
  return /^https?:\/\/[^\s"'<>]+$/i.test(fixed) ? fixed : undefined;
}

/** Título legível quando o CRM não manda um: “Apartamento · 2 dorm. · Centro”. */
export function fallbackTitle(p: Omit<CrmProperty, 'title'>): string {
  const parts = [p.type ?? 'Imóvel'];
  if (p.bedrooms) parts.push(`${p.bedrooms} dorm.`);
  if (p.neighborhood) parts.push(p.neighborhood);
  else if (p.city) parts.push(p.city);
  return parts.join(' · ');
}

const MAX_DESCRIPTION = 600;

export function shortDescription(value: unknown): string | undefined {
  const text = toText(value)
    ?.replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return undefined;
  return text.length > MAX_DESCRIPTION ? `${text.slice(0, MAX_DESCRIPTION - 1)}…` : text;
}

/** Remove campos vazios, para o JSON de resposta ficar enxuto. */
export function compact<T extends object>(obj: T): T {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== ''),
  ) as T;
}

const looksLikeCode = (text: string) => /^[a-z]{0,5}[-\s]?\d{1,10}[a-z]?$/i.test(text.trim());

/**
 * Filtro e ordenação local, para fontes que entregam a lista inteira (XML dos portais,
 * Jetimob, APIs sem busca). Código exato vem primeiro; depois todos os termos têm de aparecer.
 */
export function filterProperties(
  list: readonly CrmProperty[],
  query: ParsedPropertyQuery,
): { properties: CrmProperty[]; total: number } {
  const text = fold(query.text.trim());
  const terms = text.split(/\s+/).filter(Boolean);
  const scored: { p: CrmProperty; score: number }[] = [];
  for (const p of list) {
    if (query.purpose === 'venda' && !p.salePrice && p.purpose !== 'venda' && p.purpose !== 'venda-aluguel')
      continue;
    if (
      query.purpose === 'aluguel' &&
      !p.rentPrice &&
      p.purpose !== 'aluguel' &&
      p.purpose !== 'venda-aluguel'
    )
      continue;
    if (query.minBedrooms && (p.bedrooms ?? 0) < query.minBedrooms) continue;
    if (query.maxPrice) {
      const price =
        query.purpose === 'aluguel'
          ? p.rentPrice
          : query.purpose === 'venda'
            ? p.salePrice
            : (p.salePrice ?? p.rentPrice);
      if (!price || price > query.maxPrice) continue;
    }
    if (!terms.length) {
      scored.push({ p, score: 0 });
      continue;
    }
    const code = fold(p.code);
    if (code === text || (looksLikeCode(text) && code.replace(/\W/g, '') === text.replace(/\W/g, ''))) {
      scored.push({ p, score: 100 });
      continue;
    }
    const where = fold(
      [p.title, p.type, p.neighborhood, p.city, p.state, p.address, p.code].filter(Boolean).join(' '),
    );
    if (!terms.every((t) => where.includes(t))) continue;
    const local = fold([p.neighborhood, p.city].filter(Boolean).join(' '));
    scored.push({ p, score: terms.filter((t) => local.includes(t)).length * 2 + 1 });
  }
  scored.sort((a, b) => b.score - a.score);
  return { properties: scored.slice(0, query.limit).map((s) => s.p), total: scored.length };
}

export { looksLikeCode };
