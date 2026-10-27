import { useMemo, useState } from 'react';
import { MailPlusIcon, PencilIcon, Trash2Icon } from 'lucide-react';
import { toast } from 'sonner';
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
import { useAccountDialog } from '@/features/accounts/account-dialog-store';
import type { MailAccount } from '@/storage';
import { useAccountsStore } from '@/state/accounts-store';
import { useSettingsStore } from '@/state/settings-store';

/** Contas de e-mail conectadas: editar (servidor, senha, assinatura), conectar outra, desconectar. */
export function EmailAccountsPanel() {
  // As caixas da equipe ficam em "Caixas da equipe" (configuradas pelo administrador).
  const all = useAccountsStore((s) => s.accounts);
  const accounts = useMemo(() => all.filter((a) => !a.sharedId), [all]);
  const removeAccount = useAccountsStore((s) => s.removeAccount);
  const show = useAccountDialog((s) => s.show);
  const close = useSettingsStore((s) => s.closeSettings);
  const [removing, setRemoving] = useState<MailAccount | null>(null);

  const edit = (id: string | null) => {
    close();
    show(id);
  };

  return (
    <div className="space-y-4">
      {accounts.length === 0 ? (
        <p className="text-muted-foreground rounded-md border border-dashed p-4 text-sm">
          Nenhuma conta conectada. Conecte o seu e-mail para receber, analisar e responder direto daqui.
        </p>
      ) : (
        <ul className="divide-y rounded-md border">
          {accounts.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
              <span className="bg-primary text-primary-foreground flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold uppercase">
                {(a.label || a.email)[0]}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{a.label}</p>
                <p className="text-muted-foreground truncate text-xs">
                  {a.email} · {a.signature?.text.trim() ? 'com assinatura' : 'sem assinatura'}
                  {a.serverId ? ' · senha cifrada no servidor' : ''}
                </p>
              </div>
              <div className="flex gap-1">
                <Button size="sm" variant="outline" onClick={() => edit(a.id)}>
                  <PencilIcon /> Editar
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Desconectar ${a.email}`}
                  title="Desconectar"
                  onClick={() => setRemoving(a)}
                >
                  <Trash2Icon />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Button variant={accounts.length ? 'outline' : 'default'} onClick={() => edit(null)}>
        <MailPlusIcon /> {accounts.length ? 'Conectar outra conta' : 'Conectar conta de e-mail'}
      </Button>
      <p className="text-muted-foreground text-xs">
        Em "Editar" ficam o servidor, a senha do e-mail e a assinatura de cada conta.
      </p>

      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desconectar {removing?.email}?</AlertDialogTitle>
            <AlertDialogDescription>
              A conta e as cópias das mensagens guardadas neste navegador serão removidas. Nada é apagado no
              servidor de e-mail.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (!removing) return;
                await removeAccount(removing.id);
                toast.success('Conta desconectada');
              }}
            >
              Desconectar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
