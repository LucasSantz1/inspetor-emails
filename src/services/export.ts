import { FLAGGED_LEVELS, RISK_LEVEL_ORDER, RISK_LEVELS, stripSubjectPrefixes } from '@/core';
import { formatDateTime } from '@/lib/format';
import type { InspectedEmail } from './inspection';

const bySeverity = (a: InspectedEmail, b: InspectedEmail) =>
  RISK_LEVEL_ORDER.indexOf(a.analysis.level) - RISK_LEVEL_ORDER.indexOf(b.analysis.level) ||
  b.analysis.score - a.analysis.score;

/** Célula CSV segura: escapa aspas e neutraliza fórmulas (CSV injection) no Excel. */
export function csvCell(value: unknown): string {
  let s = String(value ?? '').replace(/\r?\n/g, ' ');
  // Também com espaços antes: o Excel ignora o espaço e executa a fórmula (OWASP CSV Injection).
  if (/^[\s]*[=+\-@\t\r|]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** CSV com ";" e BOM UTF-8 — abre direto no Excel em português. */
export function buildCsv(emails: readonly InspectedEmail[]): string {
  const header = [
    'Arquivo',
    'Classificação',
    'Pontuação',
    'Data (Brasília)',
    'Remetente (nome)',
    'Remetente (e-mail)',
    'Domínio',
    'Domínio legível',
    'Assunto',
    'Anexos',
    'Links',
    'Motivos',
  ];
  const rows = [...emails].sort(bySeverity).map(({ meta, parsed: p, analysis: a }) => [
    meta.fileName,
    RISK_LEVELS[a.level].label,
    a.score,
    formatDateTime(p.date),
    p.from.name,
    p.from.address,
    p.from.domain,
    p.fromDomain.unicode,
    p.subject,
    p.attachments.map((x) => x.name).join('; '),
    p.links.length,
    a.signals
      .filter((s) => s.points > 0)
      .map((s) => s.message)
      .join(' | '),
  ]);
  return '\uFEFF' + [header, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n');
}

/** Lista em texto dos arquivos problemáticos, agrupada por nível. */
export function buildFlaggedList(emails: readonly InspectedEmail[]): string {
  const sections = FLAGGED_LEVELS.map((level) => {
    const items = emails.filter((e) => e.analysis.level === level).sort(bySeverity);
    if (!items.length) return '';
    const lines = items.map(
      (e) =>
        `${e.meta.fileName}    [${e.parsed.from.address || '?'} | ${stripSubjectPrefixes(e.parsed.subject).slice(0, 70)}]`,
    );
    return `=== ${RISK_LEVELS[level].label.toUpperCase()} (${items.length}) ===\n${lines.join('\n')}`;
  }).filter(Boolean);
  return sections.join('\n\n') || 'Nenhum e-mail classificado como golpe, suspeito ou spam.';
}

export function downloadText(content: string, fileName: string, mime = 'text/plain;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: fileName });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function safeFileName(title: string): string {
  return (
    title
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 60) || 'pasta'
  );
}
