import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  ChevronDownIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { LevelBar } from '@/features/risk/level-bar';
import { cn } from '@/lib/utils';
import { sortMailboxes } from '@/services/mail/mailbox-names';
import { useAccountsStore } from '@/state/accounts-store';
import { useFoldersStore } from '@/state/folders-store';
import type { Folder, MailAccount } from '@/storage';
import { useAccountDialog } from './account-dialog-store';
import { mailboxIcon } from './mailbox-icon';

function MailboxItem({
  folder,
  active,
  onOpen,
}: {
  folder: Folder;
  active: boolean;
  onOpen(id: string): void;
}) {
  const Icon = mailboxIcon(folder.source?.specialUse);
  const syncing = useAccountsStore((s) => s.sync[folder.id]?.status === 'syncing');
  const unseen = folder.source?.serverUnseen ?? 0;
  const showUnseen =
    unseen > 0 && folder.source?.specialUse !== 'sent' && folder.source?.specialUse !== 'trash';
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(folder.id)}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'focus-visible:ring-ring flex w-full flex-col gap-1 rounded-md px-2 py-1.5 text-left text-sm transition-colors outline-none focus-visible:ring-2',
          active ? 'bg-sidebar-accent font-medium' : 'hover:bg-sidebar-accent/70',
        )}
      >
        <span className="flex items-center gap-2">
          <Icon className="text-muted-foreground size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{folder.title}</span>
          {syncing && (
            <RefreshCwIcon className="text-muted-foreground size-3 animate-spin" aria-label="Sincronizando" />
          )}
          {showUnseen && (
            <span
              className="bg-primary text-primary-foreground rounded-full px-1.5 text-[11px] font-semibold tabular-nums"
              aria-label={`${unseen} não lidas`}
            >
              {unseen > 999 ? '999+' : unseen}
            </span>
          )}
        </span>
        {folder.messageCount > 0 && <LevelBar counts={folder.levelCounts} className="ml-6 max-w-28" />}
      </button>
    </li>
  );
}

function AccountBlock({
  account,
  mailboxes,
  activeId,
  onOpen,
}: {
  account: MailAccount;
  mailboxes: Folder[];
  activeId: string | null;
  onOpen(id: string): void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const { refreshMailboxes, removeAccount } = useAccountsStore();
  const showDialog = useAccountDialog((s) => s.show);
  const sorted = useMemo(() => sortMailboxes(mailboxes), [mailboxes]);

  return (
    <section className="group/account">
      <div className="flex items-center gap-1 pr-1">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          className="hover:bg-sidebar-accent/70 focus-visible:ring-ring flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2"
        >
          <span className="bg-primary text-primary-foreground flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold uppercase">
            {(account.label || account.email)[0]}
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-sm font-medium">{account.label}</span>
            <span className="text-muted-foreground block truncate text-xs">{account.email}</span>
          </span>
          <ChevronDownIcon
            className={cn(
              'text-muted-foreground size-4 shrink-0 transition-transform',
              collapsed && '-rotate-90',
            )}
          />
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger
            className="text-muted-foreground hover:bg-background hover:text-foreground focus-visible:ring-ring flex size-7 items-center justify-center rounded-md outline-none focus-visible:ring-2"
            aria-label={`Opções da conta ${account.email}`}
          >
            <MoreHorizontalIcon className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="right" className="w-52">
            <DropdownMenuItem onSelect={() => void refreshMailboxes(account.id)}>
              <RefreshCwIcon /> Atualizar lista de pastas
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => showDialog(account.id)}>
              <PencilIcon /> Editar conta
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => setConfirm(true)}>
              <Trash2Icon /> Desconectar conta
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {!collapsed && (
        <ul className="border-sidebar-border mt-0.5 ml-3 space-y-0.5 border-l pl-1.5">
          {sorted.map((f) => (
            <MailboxItem key={f.id} folder={f} active={f.id === activeId} onOpen={onOpen} />
          ))}
        </ul>
      )}
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desconectar {account.email}?</AlertDialogTitle>
            <AlertDialogDescription>
              A conta e as cópias das mensagens guardadas neste navegador serão removidas. Nada é apagado no
              servidor de e-mail.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                await removeAccount(account.id);
                toast.success('Conta desconectada');
              }}
            >
              Desconectar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

export function AccountsSection({ onOpen }: { onOpen(id: string): void }) {
  const accounts = useAccountsStore((s) => s.accounts);
  const folders = useFoldersStore((s) => s.folders);
  const activeId = useFoldersStore((s) => s.activeFolderId);
  const showDialog = useAccountDialog((s) => s.show);

  return (
    <nav aria-label="Contas de e-mail" className="space-y-2">
      <div className="flex items-center justify-between px-2">
        <h2 className="text-muted-foreground text-xs font-medium">Contas de e-mail</h2>
        <button
          type="button"
          onClick={() => showDialog()}
          className="text-muted-foreground hover:bg-sidebar-accent hover:text-foreground flex size-6 items-center justify-center rounded-md"
          aria-label="Conectar conta de e-mail"
          title="Conectar conta de e-mail"
        >
          <PlusIcon className="size-4" />
        </button>
      </div>
      {accounts.length === 0 ? (
        <button
          type="button"
          onClick={() => showDialog()}
          className="border-sidebar-border text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground w-full rounded-md border border-dashed px-3 py-2.5 text-left text-xs"
        >
          Conecte uma conta (IMAP ou POP3) para receber, analisar e responder e-mails aqui.
        </button>
      ) : (
        accounts.map((a) => (
          <AccountBlock
            key={a.id}
            account={a}
            mailboxes={folders.filter((f) => f.source?.accountId === a.id)}
            activeId={activeId}
            onOpen={onOpen}
          />
        ))
      )}
    </nav>
  );
}
