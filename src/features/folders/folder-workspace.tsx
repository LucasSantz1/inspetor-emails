import { lazy, Suspense, useEffect } from 'react';
import { AlertCircleIcon, LayoutDashboardIcon, ListIcon, RotateCwIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useFilePickers } from '@/features/import/file-pickers-context';
import { MessagesView } from '@/features/messages/messages-view';
import { useFoldersStore } from '@/state/folders-store';
import { useViewStore, type FolderView } from '@/state/view-store';
import type { Folder } from '@/storage';
import { RemoteFolderHeader } from '@/features/accounts/remote-folder-header';
import { useAccountsStore } from '@/state/accounts-store';
import { FolderHeader } from './folder-header';

/** Verificação automática de mensagens novas enquanto a pasta está aberta. */
const AUTO_REFRESH_MS = 3 * 60_000;
/** Ao abrir, só sincroniza se a última vez foi há mais que isso. */
const STALE_AFTER_MS = 60_000;

// Os gráficos (recharts) são o maior pacote do app: carregados só quando necessários.
const OverviewView = lazy(() =>
  import('@/features/overview/overview-view').then((m) => ({ default: m.OverviewView })),
);

function LoadingState() {
  const progress = useFoldersStore((s) => s.progress);
  const pct = progress?.total ? Math.round((progress.done / progress.total) * 100) : 0;
  return (
    <div className="space-y-4" role="status" aria-live="polite">
      <div className="max-w-sm space-y-2">
        <p className="text-muted-foreground text-sm">
          Analisando{progress ? ` ${progress.done} de ${progress.total}` : ''}…
        </p>
        <Progress value={pct} />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Skeleton className="h-72" />
        <Skeleton className="h-72" />
      </div>
    </div>
  );
}

export function FolderWorkspace({ folder }: { folder: Folder }) {
  const { emails, status, error, openFolder } = useFoldersStore();
  const { view, setView } = useViewStore();
  const { pickFiles } = useFilePickers();
  const syncFolder = useAccountsStore((s) => s.syncFolder);
  const remote = !!folder.source;
  const syncing = useAccountsStore((s) => s.sync[folder.id]?.status === 'syncing');
  const accountsLoaded = useAccountsStore((s) => s.loaded);

  useEffect(() => {
    if (!remote || !accountsLoaded) return;
    const last = useFoldersStore.getState().folders.find((f) => f.id === folder.id)?.source?.lastSyncAt ?? 0;
    if (Date.now() - last > STALE_AFTER_MS) void syncFolder(folder.id, { silent: !!last });
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void syncFolder(folder.id, { silent: true });
    }, AUTO_REFRESH_MS);
    return () => clearInterval(timer);
  }, [folder.id, remote, accountsLoaded, syncFolder]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 p-4 sm:p-6">
      {remote ? (
        <RemoteFolderHeader folder={folder} emails={emails} />
      ) : (
        <FolderHeader folder={folder} emails={emails} />
      )}
      {status === 'error' ? (
        <div className="border-destructive/40 bg-destructive/5 flex flex-col items-start gap-3 rounded-xl border p-6">
          <p className="text-destructive flex items-center gap-2 font-medium">
            <AlertCircleIcon className="size-5" /> Não foi possível analisar esta pasta.
          </p>
          <p className="text-muted-foreground text-sm">{error}</p>
          <Button variant="outline" onClick={() => void openFolder(folder.id)}>
            <RotateCwIcon /> Tentar novamente
          </Button>
        </div>
      ) : status !== 'ready' ? (
        <LoadingState />
      ) : emails.length === 0 ? (
        remote ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed p-12 text-center">
            <p className="font-medium">
              {syncing ? 'Buscando mensagens no servidor…' : 'Nenhuma mensagem nesta pasta.'}
            </p>
            <p className="text-muted-foreground text-sm">
              {syncing
                ? 'Isso leva alguns segundos na primeira vez.'
                : 'Mensagens novas aparecem aqui automaticamente.'}
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-12 text-center">
            <p className="font-medium">Esta pasta está vazia.</p>
            <p className="text-muted-foreground text-sm">
              Arraste arquivos de e-mail para cá ou use o botão abaixo.
            </p>
            <Button onClick={() => pickFiles('active')}>Adicionar arquivos</Button>
          </div>
        )
      ) : (
        <Tabs value={view} onValueChange={(v) => setView(v as FolderView)} className="min-h-0 flex-1 gap-4">
          <TabsList>
            <TabsTrigger value="overview">
              <LayoutDashboardIcon /> Visão geral
            </TabsTrigger>
            <TabsTrigger value="messages">
              <ListIcon /> Mensagens
            </TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="min-h-0 overflow-y-auto">
            <Suspense fallback={<Skeleton className="h-96" />}>
              <OverviewView emails={emails} />
            </Suspense>
          </TabsContent>
          <TabsContent value="messages" className="min-h-0">
            <MessagesView emails={emails} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
