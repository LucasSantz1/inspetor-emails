import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { FolderOpenIcon, LockIcon, PenSquareIcon, PlusIcon, SearchIcon, SettingsIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { AccountsSection } from '@/features/accounts/accounts-section';
import { BrandMark } from '@/features/theme/brand-mark';
import { useSecurityAlerts } from '@/features/security/use-security-checks';
import { useAuthStore } from '@/state/auth-store';
import { useSettingsStore } from '@/state/settings-store';
import { useSecurityStore } from '@/state/security-store';
import { useAccountsStore } from '@/state/accounts-store';
import { recencyGroup, type RecencyGroup } from '@/lib/format';
import { normalizeText } from '@/core';
import { useFoldersStore } from '@/state/folders-store';
import { useViewStore } from '@/state/view-store';
import type { Folder } from '@/storage';
import { DeleteFolderDialog } from './delete-folder-dialog';
import { FolderListItem } from './folder-list-item';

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

      <SidebarFooter onNavigate={onNavigate} />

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

/** Rodapé da barra lateral: quem está usando e a engrenagem com todas as configurações. */
function SidebarFooter({ onNavigate }: { onNavigate?: () => void }) {
  const user = useAuthStore((s) => s.user);
  const vaultOn = useSecurityStore((s) => !!s.vault?.enabled);
  const openSettings = useSettingsStore((s) => s.openSettings);
  const alerts = useSecurityAlerts();
  const open = (section?: Parameters<typeof openSettings>[0]) => {
    onNavigate?.();
    openSettings(section);
  };
  return (
    <div className="border-sidebar-border flex items-center gap-1 border-t px-2 py-2">
      <button
        type="button"
        onClick={() => open(user ? 'conta' : 'sobre')}
        className="hover:bg-sidebar-accent/70 focus-visible:ring-ring flex min-w-0 flex-1 items-center gap-2 rounded-md p-1.5 text-left outline-none focus-visible:ring-2"
        title={user ? 'Minha conta' : 'Sobre os seus dados'}
      >
        {user ? (
          <span
            className="bg-primary text-primary-foreground flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
            aria-hidden
          >
            {user.nome.trim().charAt(0).toUpperCase()}
          </span>
        ) : (
          <LockIcon className="text-muted-foreground mx-1.5 size-3.5 shrink-0" aria-hidden />
        )}
        <span className="min-w-0 flex-1 text-xs leading-snug">
          {user ? (
            <>
              <span className="block truncate font-medium">{user.nome}</span>
              <span className="text-muted-foreground block truncate">{user.empresa}</span>
            </>
          ) : (
            <span className="text-muted-foreground">
              {vaultOn ? 'Cifrado neste navegador.' : 'Salvo só neste navegador.'}
            </span>
          )}
        </span>
      </button>
      <Button
        variant="ghost"
        size="icon"
        className="relative shrink-0"
        aria-label={
          alerts
            ? `Configurações (${alerts} ${alerts === 1 ? 'aviso' : 'avisos'} de segurança)`
            : 'Configurações'
        }
        title="Configurações"
        onClick={() => open()}
      >
        <SettingsIcon />
        {alerts > 0 && (
          <span
            className="risk-suspeito absolute top-1.5 right-1.5 size-2 rounded-full bg-(--c)"
            aria-hidden
          />
        )}
      </Button>
    </div>
  );
}
