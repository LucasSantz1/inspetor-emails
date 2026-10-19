import type { MailboxInfo, SpecialUse } from '@/shared/mail-api';

const LABELS: Record<Exclude<SpecialUse, null>, string> = {
  inbox: 'Caixa de entrada',
  junk: 'Spam',
  trash: 'Lixeira',
  sent: 'Enviados',
  drafts: 'Rascunhos',
  archive: 'Arquivo',
  all: 'Todos os e-mails',
  flagged: 'Com estrela',
};

/** Ordem de exibição das pastas de uma conta (como nos clientes de e-mail). */
export const SPECIAL_ORDER: readonly SpecialUse[] = [
  'inbox',
  'junk',
  'sent',
  'drafts',
  'archive',
  'flagged',
  'all',
  'trash',
  null,
];

/** Nome amigável em português para uma pasta do servidor. */
export function mailboxTitle(box: Pick<MailboxInfo, 'path' | 'name' | 'delimiter' | 'specialUse'>): string {
  if (box.specialUse) return LABELS[box.specialUse];
  const parts = box.delimiter ? box.path.split(box.delimiter) : [box.path];
  const visible = parts[0]?.toUpperCase() === 'INBOX' ? parts.slice(1) : parts;
  return visible.join(' / ') || box.name;
}

/** Ordena pastas espelhadas: especiais primeiro (Entrada, Spam, Enviados…), depois por nome. */
export function sortMailboxes<T extends { title: string; source?: { specialUse: SpecialUse } }>(
  folders: readonly T[],
): T[] {
  const rank = (f: T) => SPECIAL_ORDER.indexOf(f.source?.specialUse ?? null);
  return [...folders].sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title, 'pt-BR'));
}
