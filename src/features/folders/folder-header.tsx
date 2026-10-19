import { useState } from 'react';
import { toast } from 'sonner';
import {
  ChevronDownIcon,
  ClipboardListIcon,
  FileSpreadsheetIcon,
  FileUpIcon,
  FolderUpIcon,
  PencilIcon,
  PlusIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useFilePickers } from '@/features/import/file-pickers-context';
import { formatDateTime, pluralize } from '@/lib/format';
import { buildCsv, downloadText, safeFileName } from '@/services/export';
import type { InspectedEmail } from '@/services/inspection';
import { useFoldersStore } from '@/state/folders-store';
import type { Folder } from '@/storage';
import { FlaggedListDialog } from './flagged-list-dialog';
import { InlineTitleInput } from './inline-title-input';

export function FolderHeader({ folder, emails }: { folder: Folder; emails: readonly InspectedEmail[] }) {
  const [editing, setEditing] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const renameFolder = useFoldersStore((s) => s.renameFolder);
  const { pickFiles, pickFolder } = useFilePickers();

  const exportCsv = () => {
    downloadText(buildCsv(emails), `${safeFileName(folder.title)}.csv`, 'text/csv;charset=utf-8');
    toast.success('Planilha gerada', { description: 'Abre direto no Excel.' });
  };

  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 flex-1">
        {editing ? (
          <InlineTitleInput
            initial={folder.title}
            className="h-10 max-w-xl text-xl font-semibold"
            onSubmit={(t) => {
              void renameFolder(folder.id, t);
              setEditing(false);
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="group focus-visible:ring-ring flex max-w-full items-center gap-2 rounded-md text-left outline-none focus-visible:ring-2"
            title="Clique para renomear"
          >
            <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">{folder.title}</h1>
            <PencilIcon
              className="text-muted-foreground size-4 shrink-0 opacity-60 group-hover:opacity-100"
              aria-label="Renomear"
            />
          </button>
        )}
        <p className="text-muted-foreground mt-1 text-sm">
          {pluralize(folder.messageCount, 'e-mail', 'e-mails')} · criada em {formatDateTime(folder.createdAt)}
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline">
              <PlusIcon /> Adicionar <ChevronDownIcon className="opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => pickFiles('active')}>
              <FileUpIcon /> Arquivos…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => pickFolder('active')}>
              <FolderUpIcon /> Pasta inteira…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button disabled={!emails.length}>
              Exportar <ChevronDownIcon className="opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setListOpen(true)}>
              <ClipboardListIcon /> Lista de arquivos suspeitos
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={exportCsv}>
              <FileSpreadsheetIcon /> Planilha completa (CSV)
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <FlaggedListDialog open={listOpen} onOpenChange={setListOpen} emails={emails} title={folder.title} />
    </header>
  );
}
