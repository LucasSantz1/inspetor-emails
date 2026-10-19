import { UserBar } from '@/features/auth/user-bar';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  FolderOpenIcon,
  LockIcon,
  PaletteIcon,
  ShieldCheckIcon,
  PenSquareIcon,
  PlugIcon,
  PlusIcon,
  SearchIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { AccountsSection } from '@/features/accounts/accounts-section';
import { BrandMark } from '@/features/theme/brand-mark';
import { ThemeMenu } from '@/features/theme/theme-menu';
import { useAppearanceStore } from '@/state/appearance-store';
import { useIntegrationsStore } from '@/state/integrations-store';
import { useSecurityStore } from '@/state/security-store';
import { useAccountsStore } from '@/state/accounts-store';
import { recencyGroup, type RecencyGroup } from '@/lib/format';
import { normalizeText } from '@/core';
import { useFoldersStore } from '@/state/folders-store';
import { useViewStore } from '@/state/view-store';
import type { Folder } from '@/storage';
import { DeleteFolderDialog } from './delete-folder-dialog';
import { FolderListItem } from './folder-list-item';

/** Link do código-fonte exibido no app (exigido pela AGPL-3.0 para quem oferece o app na rede). */
const SOURCE_URL: string | undefined = import.meta.env.VITE_SOURCE_URL || undefined;

const GROUP_ORDER: RecencyGroup[] = [
  'Fixadas',
  'Hoje',
  'Ontem',
  'Últimos 7 dias',
  'Últimos 30 dias',
  'Mais antigas',
];

function groupFolders(folders: readonly Folder[]): [RecencyGroup, Folder[]][] {
  const groups = new Map<RecencyGroup, Folder[]>();
  const now = Date.now();
  for (const f of folders) {
    const key: RecencyGroup = f.pinned ? 'Fixadas' : recencyGroup(f.updatedAt, now);
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  return GROUP_ORDER.filter((g) => groups.has(g)).map((g) => [g, groups.get(g) as Folder[]]);
}

export function FolderSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { folders, foldersLoaded, activeFolderId, openFolder, renameFolder, togglePinned, deleteFolder } =
    useFoldersStore();
  const resetView = useViewStore((s) => s.reset);
  const [filter, setFilter] = useState('');
  const [toDelete, setToDelete] = useState<Folder | null>(null);

  const hasAccounts = useAccountsStore((s) => s.accounts.length > 0);
  const vaultOn = useSecurityStore((s) => !!s.vault?.enabled);
  const openComposer = useAccountsStore((s) => s.openComposer);

  const grouped = useMemo(() => {
    const q = normalizeText(filter.trim());
    const local = folders.filter((f) => !f.source);
    return groupFolders(q ? local.filter((f) => normalizeText(f.title).includes(q)) : local);
  }, [folders, filter]);

  const open = (id: string | null) => {
    if (id !== activeFolderId) resetView();
    void openFolder(id);
    onNavigate?.();
  };

  const rename = (id: string, title: string) =>
    renameFolder(id, title).catch(() => toast.error('Não foi possível renomear a pasta'));

  return (
    <div className="bg-sidebar text-sidebar-foreground flex h-full flex-col">
      <div className="px-4 pt-4 pb-3">
        <BrandMark />
      </div>

      <div className="space-y-2 px-3">
        <div className="flex gap-2">
          {hasAccounts && (
            <Button className="flex-1 justify-start" onClick={() => openComposer()}>
              <PenSquareIcon /> Escrever
            </Button>
          )}
          <Button
            className="flex-1 justify-start"
            variant={hasAccounts ? 'outline' : 'default'}
            onClick={() => open(null)}
          >
            <PlusIcon /> Nova análise
          </Button>
        </div>
        <div className="relative">
          <SearchIcon className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Buscar análises"
            aria-label="Buscar análises de arquivos"
            className="border-sidebar-border bg-background placeholder:text-muted-foreground focus-visible:ring-ring/50 h-8 w-full rounded-md border pr-2 pl-8 text-sm outline-none focus-visible:ring-2"
          />
        </div>
      </div>

      <ScrollArea className="mt-3 min-h-0 flex-1 px-2">
        <div className="pb-4">
          <AccountsSection onOpen={open} />
        </div>
        <h2 className="text-muted-foreground px-2 pb-1 text-xs font-medium">Análises de arquivos</h2>
        {!foldersLoaded ? (
          <div className="space-y-2 p-2">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </div>
        ) : grouped.length === 0 ? (
          <div className="text-muted-foreground flex flex-col items-center gap-2 px-4 py-10 text-center text-sm">
            <FolderOpenIcon className="size-6" />
            {filter ? 'Nenhuma pasta com esse nome.' : 'Suas análises salvas aparecem aqui.'}
          </div>
        ) : (
          <nav aria-label="Pastas salvas" className="space-y-3 pb-4">
            {grouped.map(([group, items]) => (
              <section key={group}>
                <h3 className="text-muted-foreground/80 px-2 pb-1 text-[11px] font-medium tracking-wide uppercase">
                  {group}
                </h3>
                <ul className="space-y-0.5">
                  {items.map((f) => (
                    <FolderListItem
                      key={f.id}
                      folder={f}
                      active={f.id === activeFolderId}
                      onOpen={open}
                      onRename={rename}
                      onTogglePin={togglePinned}
                      onDelete={setToDelete}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </nav>
        )}
      </ScrollArea>

      <UserBar />
      <div className="border-sidebar-border flex items-center gap-2 border-t px-4 py-3">
        <LockIcon className="text-muted-foreground size-3.5 shrink-0" />
        <div className="text-muted-foreground min-w-0 flex-1 text-xs leading-snug">
          <p>{vaultOn ? 'Cifrado neste navegador.' : 'Salvo só neste navegador.'}</p>
          {SOURCE_URL && (
            <a
              className="hover:text-foreground underline-offset-2 hover:underline"
              href={SOURCE_URL}
              target="_blank"
              rel="noreferrer"
            >
              Código aberto (AGPL-3.0)
            </a>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Central de segurança"
          title="Central de segurança"
          onClick={() => useSecurityStore.getState().openCenter()}
        >
          <ShieldCheckIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Integrações com CRM"
          title="Integrações com CRM"
          onClick={() => useIntegrationsStore.getState().openDialog()}
        >
          <PlugIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Temas e logo da empresa"
          title="Temas e logo da empresa"
          onClick={() => useAppearanceStore.getState().openDialog('temas')}
        >
          <PaletteIcon />
        </Button>
        <ThemeMenu />
      </div>

      <DeleteFolderDialog
        folder={toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        onConfirm={async (f) => {
          setToDelete(null);
          await deleteFolder(f.id);
          toast.success(`Pasta “${f.title}” excluída`);
        }}
      />
    </div>
  );
}
