const TZ = 'America/Sao_Paulo';

const dateTime = new Intl.DateTimeFormat('pt-BR', {
  timeZone: TZ,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const shortDateTime = new Intl.DateTimeFormat('pt-BR', {
  timeZone: TZ,
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});
const dayKeyFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const dayLabelFmt = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' });

/** "16/10/2026 às 11:20" (horário de Brasília). */
export const formatDateTime = (d: Date | number | null | undefined) =>
  d == null ? 'sem data' : dateTime.format(d).replace(', ', ' às ');

/** "16/10 11:20". */
export const formatShortDateTime = (d: Date | number | null | undefined) =>
  d == null ? '' : shortDateTime.format(d).replace(', ', ' ');

/** Chave de dia ordenável (AAAA-MM-DD) no fuso de Brasília. */
export const dayKey = (d: Date | number) => dayKeyFmt.format(d);

/** "16/10" a partir de uma chave AAAA-MM-DD. */
export const dayLabel = (key: string) => dayLabelFmt.format(new Date(`${key}T12:00:00-03:00`));

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export const formatPercent = (part: number, total: number) =>
  total ? `${Math.round((part / total) * 100)}%` : '0%';

export const pluralize = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;

export type RecencyGroup =
  'Fixadas' | 'Hoje' | 'Ontem' | 'Últimos 7 dias' | 'Últimos 30 dias' | 'Mais antigas';

/** Agrupa datas como o histórico de conversas do Claude. */
export function recencyGroup(timestamp: number, now = Date.now()): Exclude<RecencyGroup, 'Fixadas'> {
  const today = dayKey(now);
  const key = dayKey(timestamp);
  if (key === today) return 'Hoje';
  if (key === dayKey(now - 86_400_000)) return 'Ontem';
  const days = (now - timestamp) / 86_400_000;
  if (days < 7) return 'Últimos 7 dias';
  if (days < 30) return 'Últimos 30 dias';
  return 'Mais antigas';
}

/** "agora", "há 5 min", "há 2 h", "ontem às 14:10"… */
export function formatRelative(timestamp: number | null | undefined, now = Date.now()): string {
  if (!timestamp) return 'nunca';
  const diff = Math.max(0, now - timestamp);
  if (diff < 60_000) return 'agora';
  if (diff < 3_600_000) return `há ${Math.floor(diff / 60_000)} min`;
  if (diff < 6 * 3_600_000) return `há ${Math.floor(diff / 3_600_000)} h`;
  return formatDateTime(timestamp);
}
