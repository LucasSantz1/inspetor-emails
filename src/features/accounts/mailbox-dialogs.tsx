import { useEffect, useState } from 'react';
import { Loader2Icon } from 'lucide-react';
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAccountsStore } from '@/state/accounts-store';
import { useFoldersStore } from '@/state/folders-store';
import type { Folder, MailAccount } from '@/storage';
import { folderNameProblem, leafTitle } from './mailbox-helpers';

/** O que a pessoa pediu no menu da barra lateral. */
export type MailboxRequest =
  | { kind: 'create'; account: MailAccount; parent?: Folder }
  | { kind: 'rename'; folder: Folder }
  | { kind: 'delete'; folder: Folder };

export function MailboxDialogs({ request, onClose }: { request: MailboxRequest | null; onClose(): void }) {
  const { createMailbox, renameMailbox, deleteMailbox } = useAccountsStore();
  const openFolder = useFoldersStore((s) => s.openFolder);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    setName(request?.kind === 'rename' ? leafTitle(request.folder) : '');
    setTouched(false);
    setBusy(false);
  }, [request]);

  const problem = folderNameProblem(name);
  const naming = request && request.kind !== 'delete' ? request : null;

  const submit = async () => {
    setTouched(true);
    if (!naming || problem) return;
    setBusy(true);
    try {
      const folder =
        naming.kind === 'create'
          ? await createMailbox(naming.account.id, name.trim(), naming.parent?.id)
          : await renameMailbox(naming.folder.id, name.trim());
      onClose();
      if (folder && naming.kind === 'create') await openFolder(folder.id);
    } catch {
      /* a mensagem do servidor já apareceu */
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Dialog open={!!naming} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {naming?.kind === 'rename'
                ? `Renomear “${leafTitle(naming.folder)}”`
                : naming?.parent
                  ? `Nova pasta dentro de “${leafTitle(naming.parent)}”`
                  : 'Nova pasta'}
            </DialogTitle>
            <DialogDescription>
              {naming?.kind === 'create'
                ? `Criada no servidor de ${naming.account.email}: aparece também no Thunderbird, no Outlook e no celular.`
                : 'O nome muda no servidor; a pasta é sincronizada de novo.'}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <Label htmlFor="pasta-nome">Nome da pasta</Label>
            <Input
              id="pasta-nome"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Clientes, Propostas, Contratos"
              autoFocus
              maxLength={100}
              aria-invalid={touched && !!problem}
            />
            {touched && problem && (
              <p role="alert" className="text-destructive text-sm">
                {problem}
              </p>
            )}
            <DialogFooter className="pt-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2Icon className="animate-spin" />}
                {naming?.kind === 'rename' ? 'Renomear' : 'Criar pasta'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={request?.kind === 'delete'} onOpenChange={(o) => !o && onClose()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Apagar a pasta “{request?.kind === 'delete' ? leafTitle(request.folder) : ''}”?
            </AlertDialogTitle>
            <AlertDialogDescription>
              A pasta some do servidor de e-mail. As mensagens dela vão para a Lixeira (dá para recuperar de
              lá). Pastas com subpastas precisam ser esvaziadas antes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (request?.kind === 'delete')
                  void deleteMailbox(request.folder.id)
                    .catch(() => undefined)
                    .finally(onClose);
              }}
            >
              Apagar pasta
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
