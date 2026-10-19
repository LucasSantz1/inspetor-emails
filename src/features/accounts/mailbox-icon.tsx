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

export const mailboxIcon = (use: SpecialUse | undefined): LucideIcon => (use ? ICONS[use] : FolderIcon);
