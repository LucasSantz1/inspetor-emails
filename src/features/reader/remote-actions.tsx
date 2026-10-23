import { useMemo, useState } from 'react';
import {
  ArchiveIcon,
  FolderInputIcon,
  ForwardIcon,
  InboxIcon,
  MailIcon,
  MailOpenIcon,
  ReplyAllIcon,
  ReplyIcon,
  ShieldBanIcon,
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
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { mailboxIcon } from '@/features/accounts/mailbox-icon';
import { sortMailboxes } from '@/services/mail/mailbox-names';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { draftFrom } from '@/services/mail/compose';
import { isSeen, protocolOf } from '@/services/mail/connection';
import type { InspectedEmail } from '@/services/inspection';
import { useAccountsStore } from '@/state/accounts-store';
import { useFoldersStore } from '@/state/folders-store';
import type { Folder } from '@/storage';

function Action({
  label,
  onClick,
  children,
  disabled,
}: {
  label: string;
  onClick(): void;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="outline" size="sm" onClick={onClick} disabled={disabled} aria-label={label}>
          {children}
          <span className="max-sm:sr-only">{label}</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent className="sm:hidden">{label}</TooltipContent>
    </Tooltip>
  );
}

/** Ações que mexem na mensagem do servidor (responder, spam, lixeira…). */
export function RemoteActions({ email, folder }: { email: InspectedEmail; folder: Folder }) {
  const account = useAccountsStore((s) => s.accounts.find((a) => a.id === folder.source?.accountId));
  const { act, openComposer } = useAccountsStore();
  const selectEmailInbox = useFoldersStore((s) =>
    s.folders.find(
      (f) => f.source?.accountId === folder.source?.accountId && f.source?.specialUse === 'inbox',
    ),
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const allFolders = useFoldersStore((s) => s.folders);
  // "Mover para…": as outras pastas da mesma conta, na ordem da barra lateral.
  const targets = useMemo(
    () =>
      sortMailboxes(
        allFolders.filter(
          (f) => f.source?.accountId === folder.source?.accountId && f.id !== folder.id && f.source?.path,
        ),
      ),
    [allFolders, folder],
  );
  if (!account || !folder.source) return null;

  const use = folder.source.specialUse;
  // POP3 não tem Spam nem Lixeira no servidor: a única ação lá é excluir.
  const pop3 = protocolOf(account) === 'pop3';
  const seen = isSeen(email.meta.remote?.flags);
  const compose = (mode: 'reply' | 'replyAll' | 'forward') =>
    openComposer(draftFrom(email, mode, account.id, account.email));

  return (
    <div className="flex flex-wrap gap-2" role="toolbar" aria-label="Ações da mensagem">
      <Action label="Responder" onClick={() => compose('reply')}>
        <ReplyIcon />
      </Action>
      <Action label="Responder a todos" onClick={() => compose('replyAll')}>
        <ReplyAllIcon />
      </Action>
      <Action label="Encaminhar" onClick={() => compose('forward')}>
        <ForwardIcon />
      </Action>
      <Action
        label={seen ? 'Marcar como não lida' : 'Marcar como lida'}
        onClick={() => void act(folder.id, [email.id], seen ? 'unseen' : 'seen')}
      >
        {seen ? <MailIcon /> : <MailOpenIcon />}
      </Action>
      {pop3 ? (
        <Action label="Excluir do servidor" onClick={() => setConfirmDelete(true)}>
          <Trash2Icon />
        </Action>
      ) : use === 'junk' ? (
        selectEmailInbox && (
          <Action
            label="Não é spam"
            onClick={() => void act(folder.id, [email.id], 'move', selectEmailInbox.source!.path)}
          >
            <InboxIcon />
          </Action>
        )
      ) : (
        use !== 'trash' && (
          <Action label="Spam" onClick={() => void act(folder.id, [email.id], 'junk')}>
            <ShieldBanIcon />
          </Action>
        )
      )}
      {!pop3 && use !== 'archive' && use !== 'trash' && (
        <Action label="Arquivar" onClick={() => void act(folder.id, [email.id], 'archive')}>
          <ArchiveIcon />
        </Action>
      )}
      {!pop3 && targets.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" aria-label="Mover para outra pasta">
              <FolderInputIcon />
              <span className="max-sm:sr-only">Mover para</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80 w-56 overflow-y-auto">
            <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
              Mover para a pasta
            </DropdownMenuLabel>
            {targets.map((f) => {
              const Icon = mailboxIcon(f.source?.specialUse);
              return (
                <DropdownMenuItem
                  key={f.id}
                  onSelect={() => void act(folder.id, [email.id], 'move', f.source!.path)}
                >
                  <Icon /> <span className="truncate">{f.title}</span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {!pop3 &&
        (use === 'trash' ? (
          <Action label="Excluir definitivamente" onClick={() => setConfirmDelete(true)}>
            <Trash2Icon />
          </Action>
        ) : (
          <Action label="Lixeira" onClick={() => void act(folder.id, [email.id], 'trash')}>
            <Trash2Icon />
          </Action>
        ))}
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pop3 ? 'Excluir do servidor?' : 'Excluir definitivamente?'}</AlertDialogTitle>
            <AlertDialogDescription>
              A mensagem será apagada do servidor e não poderá ser recuperada.
              {pop3 && ' Contas POP3 não têm Lixeira nem Spam no servidor.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void act(folder.id, [email.id], 'delete')}>
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
