import { createElement } from 'react';
import {
  ArchiveIcon,
  FileTextIcon,
  FolderIcon,
  InboxIcon,
  MailsIcon,
  SendIcon,
  ShieldBanIcon,
  StarIcon,
  Trash2Icon,
  type LucideIcon,
  type LucideProps,
} from 'lucide-react';
import type { SpecialUse } from '@/shared/mail-api';

const ICONS: Record<Exclude<SpecialUse, null>, LucideIcon> = {
  inbox: InboxIcon,
  junk: ShieldBanIcon,
  trash: Trash2Icon,
  sent: SendIcon,
  drafts: FileTextIcon,
  archive: ArchiveIcon,
  all: MailsIcon,
  flagged: StarIcon,
};

const mailboxIcon = (use: SpecialUse | undefined): LucideIcon => (use ? ICONS[use] : FolderIcon);

/** Ícone da pasta. O componente vem de uma tabela fixa, então não é recriado a cada renderização. */
export function MailboxIcon({ use, ...props }: { use: SpecialUse | undefined } & LucideProps) {
  return createElement(mailboxIcon(use), props);
}
