import { useEffect, useState } from 'react';
import { KeyRoundIcon } from 'lucide-react';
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
import { getAccessCode, setAccessCode } from '@/services/mail/api-client';
import { useAccountsStore } from '@/state/accounts-store';

/** Código combinado com a equipe (variável APP_ACCESS_CODE na Vercel). */
export function AccessCodeDialog() {
  const open = useAccountsStore((s) => s.accessCodeRequested);
  const setOpen = useAccountsStore((s) => s.setAccessCodeRequested);
  const [code, setCode] = useState('');
  useEffect(() => {
    if (open) setCode(getAccessCode());
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setAccessCode(code);
            setOpen(false);
          }}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRoundIcon className="size-5" /> Código de acesso da equipe
            </DialogTitle>
            <DialogDescription>
              Para usar contas de e-mail, digite o código definido pelo administrador do app. Ele fica salvo
              neste navegador.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            type="password"
            autoFocus
            aria-label="Código de acesso"
          />
          <DialogFooter>
            <Button type="submit" disabled={!code.trim()}>
              Salvar código
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
