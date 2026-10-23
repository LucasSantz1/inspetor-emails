import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  ChevronDownIcon,
  ClipboardListIcon,
  FileSpreadsheetIcon,
  HistoryIcon,
  Loader2Icon,
  RefreshCwIcon,
  ShieldBanIcon,
} from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FlaggedListDialog } from '@/features/folders/flagged-list-dialog';
import { formatRelative, pluralize } from '@/lib/format';
import { buildCsv, downloadText, safeFileName } from '@/services/export';
import type { InspectedEmail } from '@/services/inspection';
import { protocolOf } from '@/services/mail/connection';
import { useAccountsStore } from '@/state/accounts-store';
import { useLiveMailStore } from '@/state/live-mail-store';
import type { Folder } from '@/storage';
import { mailboxIcon } from './mailbox-icon';

export function RemoteFolderHeader({
  folder,
  emails,
}: {
  folder: Folder;
  emails: readonly InspectedEmail[];
}) {
  const source = folder.source!;
  const account = useAccountsStore((s) => s.accounts.find((a) => a.id === source.accountId));
  const sync = useAccountsStore((s) => s.sync[folder.id]);
  const { syncFolder, act } = useAccountsStore();
  const [listOpen, setListOpen] = useState(false);
  const [confirmJunk, setConfirmJunk] = useState(false);
  const Icon = mailboxIcon(source.specialUse);
  const live = useLiveMailStore((s) =>
    source.path.toUpperCase() === 'INBOX' && account?.serverId ? s.accounts[account.serverId] : undefined,
  );

  const scams = useMemo(() => emails.filter((e) => e.analysis.level === 'golpe'), [emails]);
  const canMoveToJunk = scams.length > 0 && source.specialUse !== 'junk' && source.specialUse !== 'trash';
  // POP3 não tem pasta Spam no servidor: o atalho vira "excluir do servidor".
  const pop3 = protocolOf(account) === 'pop3';
  const syncing = sync?.status === 'syncing';
  const progress = sync?.progress;

  return (
    <header className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
            <Icon className="text-muted-foreground size-6 shrink-0" />
            <span className="truncate">{folder.title}</span>
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {account?.email} · {pluralize(folder.messageCount, 'mensagem', 'mensagens')} neste navegador
            {source.serverTotal !== null && ` de ${source.serverTotal.toLocaleString('pt-BR')} no servidor`} ·
            atualizado {formatRelative(source.lastSyncAt)}
            {live === 'ouvindo' && (
              <span
                className="ml-2 inline-flex items-center gap-1 align-middle text-xs font-medium text-emerald-700 dark:text-emerald-400"
                title="E-mails novos aparecem aqui na hora, sem precisar atualizar."
              >
                <span className="size-1.5 animate-pulse rounded-full bg-current" aria-hidden /> ao vivo
              </span>
            )}
            {live === 'reconectando' && (
              <span
                className="text-muted-foreground ml-2 text-xs"
                title="O servidor está reconectando à caixa."
              >
                · reconectando…
              </span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {canMoveToJunk && (
            <Button
              variant="outline"
              className="risk-golpe border-(--c)/50 text-(--ci) hover:bg-(--cs)"
              onClick={() => setConfirmJunk(true)}
            >
              <ShieldBanIcon /> {pop3 ? 'Excluir' : 'Mover'} {scams.length}{' '}
              {scams.length === 1 ? 'golpe' : 'golpes'} {pop3 ? 'do servidor' : 'para Spam'}
            </Button>
          )}
          <Button variant="outline" onClick={() => void syncFolder(folder.id)} disabled={syncing}>
            {syncing ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            {syncing
              ? progress?.phase === 'baixando'
                ? `Baixando ${progress.done}/${progress.total}`
                : 'Verificando…'
              : 'Atualizar'}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button disabled={!emails.length}>
                Exportar <ChevronDownIcon className="opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setListOpen(true)}>
                <ClipboardListIcon /> Lista de mensagens suspeitas
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  downloadText(
                    buildCsv(emails),
                    `${safeFileName(`${account?.label ?? 'conta'}-${folder.title}`)}.csv`,
                    'text/csv;charset=utf-8',
                  );
                  toast.success('Planilha gerada');
                }}
              >
                <FileSpreadsheetIcon /> Planilha completa (CSV)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {sync?.status === 'error' && (
        <div
          role="alert"
          className="border-destructive/40 bg-destructive/5 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
        >
          <span className="text-destructive">Não foi possível atualizar: {sync.error}</span>
          <Button size="sm" variant="outline" onClick={() => void syncFolder(folder.id)}>
            Tentar de novo
          </Button>
        </div>
      )}
      {!!sync?.notDownloaded && sync.status !== 'syncing' && (
        <div className="bg-muted/40 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
          <span className="text-muted-foreground">
            Mostrando as mais recentes.{' '}
            {pluralize(
              sync.notDownloaded,
              'mensagem mais antiga ainda não foi baixada',
              'mensagens mais antigas ainda não foram baixadas',
            )}
            .
          </span>
          <Button size="sm" variant="outline" onClick={() => void syncFolder(folder.id, { older: true })}>
            <HistoryIcon /> Baixar mais antigas
          </Button>
        </div>
      )}

      <FlaggedListDialog open={listOpen} onOpenChange={setListOpen} emails={emails} title={folder.title} />
      <AlertDialog open={confirmJunk} onOpenChange={setConfirmJunk}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pop3 ? 'Excluir' : 'Mover'} {pluralize(scams.length, 'golpe', 'golpes')}{' '}
              {pop3 ? 'do servidor' : 'para Spam'}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pop3
                ? 'Esta conta usa POP3, que não tem pasta Spam no servidor. As mensagens classificadas como “provável golpe” serão apagadas do servidor e não poderão ser recuperadas. Confira a lista antes.'
                : 'As mensagens classificadas como “provável golpe” serão movidas para a pasta de Spam no servidor — some também do webmail e dos outros programas. Você pode desfazer movendo de volta pela pasta Spam.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                void act(
                  folder.id,
                  scams.map((e) => e.id),
                  pop3 ? 'delete' : 'junk',
                )
              }
            >
              {pop3 ? 'Excluir do servidor' : 'Mover para Spam'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </header>
  );
}
