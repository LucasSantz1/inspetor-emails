/**
 * "Cadastrar cliente": confere o que vai para o CRM antes de enviar. Nome e e-mail vêm do
 * remetente e a origem é "E-mail"; tipo de pessoa e telefone podem ser completados aqui.
 */
import { useState } from 'react';
import { Loader2Icon, UserPlusIcon } from 'lucide-react';
import { toast } from 'sonner';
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
import { cn } from '@/lib/utils';
import type { Integration } from '@/storage';
import { useIntegrationsStore } from '@/state/integrations-store';
import type { LeadDraft } from './lead';

export function LeadDialog({
  target,
  draft,
  open,
  onOpenChange,
}: {
  target: Integration;
  draft: LeadDraft;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const sendLead = useIntegrationsStore((s) => s.sendLead);
  const [name, setName] = useState(draft.name);
  const [personType, setPersonType] = useState<'F' | 'J'>('F');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const isImobibrasilApi = target.provider === 'imobibrasil' && target.secretKeys.includes('apiToken');

  const submit = async () => {
    setBusy(true);
    try {
      const message = await sendLead(target.id, {
        name: name.trim(),
        email: draft.email,
        message: draft.message,
        phone: phone.trim() || undefined,
        personType,
      });
      toast.success(message);
      onOpenChange(false);
    } catch (e) {
      toast.error('Cliente não cadastrado', { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlusIcon className="size-5" aria-hidden /> Cadastrar cliente no {target.label}
          </DialogTitle>
          <DialogDescription>
            Confira os dados. Nome e e-mail vieram do e-mail recebido; o resto é opcional.
          </DialogDescription>
        </DialogHeader>
        <form
          id="lead-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) void submit();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="lead-nome">Nome</Label>
            <Input
              id="lead-nome"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={120}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-email">E-mail</Label>
            <Input id="lead-email" value={draft.email} readOnly className="bg-muted/50" />
          </div>
          {isImobibrasilApi && (
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">Tipo de pessoa</legend>
              <div role="radiogroup" aria-label="Tipo de pessoa" className="flex gap-2">
                {(
                  [
                    ['F', 'Pessoa física'],
                    ['J', 'Pessoa jurídica'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={personType === value}
                    onClick={() => setPersonType(value)}
                    className={cn(
                      'focus-visible:ring-ring flex-1 rounded-md border px-3 py-2 text-sm outline-none focus-visible:ring-2',
                      personType === value ? 'border-primary bg-primary/5 font-medium' : 'hover:bg-muted',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="lead-telefone">Telefone (opcional)</Label>
            <Input
              id="lead-telefone"
              type="tel"
              inputMode="tel"
              placeholder="(12) 99999-0000"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              maxLength={40}
            />
          </div>
          <p className="text-muted-foreground text-xs">
            Vai também: origem de captação <strong>E-mail</strong>
            {isImobibrasilApi
              ? ', cadastro como cliente ativo e o assunto e o começo da mensagem em “Mais informações”.'
              : ' e o assunto e o começo da mensagem.'}
          </p>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancelar
          </Button>
          <Button type="submit" form="lead-form" disabled={busy || !name.trim()}>
            {busy ? <Loader2Icon className="animate-spin" /> : <UserPlusIcon />} Cadastrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
