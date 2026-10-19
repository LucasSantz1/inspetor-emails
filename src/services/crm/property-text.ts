import type { CrmProperty } from '@/shared/crm-providers';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const num = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });

export const formatBRL = (value: number) => brl.format(value).replace(/[\u00a0\u202f]/g, ' ');

/** “Venda: R$ 450.000 · Aluguel: R$ 2.500/mês” (ou “Preço sob consulta”). */
export function priceLine(p: CrmProperty): string {
  const parts: string[] = [];
  if (p.salePrice) parts.push(`Venda: ${formatBRL(p.salePrice)}`);
  if (p.rentPrice) parts.push(`Aluguel: ${formatBRL(p.rentPrice)}/mês`);
  return parts.join(' · ') || 'Preço sob consulta';
}

/** “68 m² · 2 dorm. (1 suíte) · 1 vaga” */
export function featuresLine(p: CrmProperty): string {
  const parts: string[] = [];
  if (p.area) parts.push(`${num.format(p.area)} m²`);
  if (p.bedrooms)
    parts.push(
      `${p.bedrooms} dorm.${p.suites ? ` (${p.suites} ${p.suites === 1 ? 'suíte' : 'suítes'})` : ''}`,
    );
  if (p.bathrooms) parts.push(`${p.bathrooms} ${p.bathrooms === 1 ? 'banheiro' : 'banheiros'}`);
  if (p.parking) parts.push(`${p.parking} ${p.parking === 1 ? 'vaga' : 'vagas'}`);
  return parts.join(' · ');
}

/** “Centro, Jacareí - SP” */
export function placeLine(p: CrmProperty): string {
  const city = [p.city, p.state].filter(Boolean).join(' - ');
  return [p.neighborhood, city].filter(Boolean).join(', ');
}

/**
 * Bloco de texto para colar no e-mail (o envio é em texto simples). Pensado para o cliente:
 * título, preço, características, local, código e link — sem dados internos do CRM.
 */
export function propertyText(p: CrmProperty): string {
  const lines = [p.title];
  const details = [priceLine(p), featuresLine(p)].filter(Boolean).join(' · ');
  lines.push(details);
  const place = placeLine(p);
  lines.push([place, `Cód. ${p.code}`].filter(Boolean).join(' · '));
  if (p.url) lines.push(`Fotos e detalhes: ${p.url}`);
  return lines.join('\n');
}

/** Junta vários imóveis, separados por linha em branco. */
export function propertiesText(list: readonly CrmProperty[]): string {
  return list.map(propertyText).join('\n\n');
}

/** Insere o texto na posição do cursor, com linhas em branco ao redor quando preciso. */
export function insertAt(body: string, text: string, cursor: number | null): string {
  const at = cursor === null ? body.length : Math.max(0, Math.min(cursor, body.length));
  const before = body.slice(0, at);
  const after = body.slice(at);
  const lead = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
  const trail = after && !after.startsWith('\n\n') ? (after.startsWith('\n') ? '\n' : '\n\n') : '';
  return `${before}${lead}${text}${trail}${after}`;
}
