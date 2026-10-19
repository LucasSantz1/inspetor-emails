import { memo, useState } from 'react';
import { MoreHorizontalIcon, PencilIcon, PinIcon, PinOffIcon, Trash2Icon } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { LevelBar } from '@/features/risk/level-bar';
import { pluralize } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Folder } from '@/storage';
import { InlineTitleInput } from './inline-title-input';

interface Props {
  folder: Folder;
  active: boolean;
  onOpen(id: string): void;
  onRename(id: string, title: string): void;
  onTogglePin(id: string): void;
  onDelete(folder: Folder): void;
}

export const FolderListItem = memo(function FolderListItem({
  folder,
  active,
  onOpen,
  onRename,
  onTogglePin,
  onDelete,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  if (editing) {
    return (
      <li className="px-1 py-0.5">
        <InlineTitleInput
          initial={folder.title}
          onSubmit={(t) => {
            onRename(folder.id, t);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      </li>
    );
  }

  return (
    <li className="group/item relative">
      <button
        type="button"
        onClick={() => onOpen(folder.id)}
        onDoubleClick={() => setEditing(true)}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'focus-visible:ring-ring flex w-full flex-col gap-1.5 rounded-md px-2 py-2 pr-8 text-left text-sm transition-colors outline-none focus-visible:ring-2',
          active
            ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium'
            : 'text-sidebar-foreground/90 hover:bg-sidebar-accent/70',
        )}
      >
        <span className="flex items-center gap-1.5">
          {folder.pinned && <PinIcon className="text-muted-foreground size-3 shrink-0" aria-label="Fixada" />}
          <span className="truncate">{folder.title}</span>
        </span>
        <span className="text-muted-foreground flex items-center gap-2 text-xs font-normal">
          <span className="shrink-0 tabular-nums">{pluralize(folder.messageCount, 'e-mail', 'e-mails')}</span>
          <LevelBar counts={folder.levelCounts} className="max-w-24" />
        </span>
      </button>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger
          className={cn(
            'text-muted-foreground hover:bg-background hover:text-foreground focus-visible:ring-ring absolute top-1.5 right-1 flex size-7 items-center justify-center rounded-md opacity-0 transition-opacity outline-none group-hover/item:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 data-[state=open]:opacity-100',
            active && 'opacity-100',
          )}
          aria-label={`Opções da pasta ${folder.title}`}
        >
          <MoreHorizontalIcon className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="right" className="w-44">
          <DropdownMenuItem onSelect={() => setEditing(true)}>
            <PencilIcon /> Renomear
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onTogglePin(folder.id)}>
            {folder.pinned ? <PinOffIcon /> : <PinIcon />} {folder.pinned ? 'Desafixar' : 'Fixar no topo'}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => onDelete(folder)}>
            <Trash2Icon /> Excluir
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
});
