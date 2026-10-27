import { useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { AlertCircleIcon, ChevronRightIcon, Loader2Icon, LockIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import { Textarea } from '@/components/ui/textarea';
import { themeHasLogo } from '@/services/mail/signature-logo';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { guessServers } from '@/services/mail/connection';
import { useAccountsStore, type AccountFormValues } from '@/state/accounts-store';
import type { IncomingProtocol, ServerEndpoint } from '@/shared/mail-api';
import { useAccountDialog } from './account-dialog-store';

type Security = 'ssl' | 'starttls';
type ServerKind = IncomingProtocol | 'smtp';
const DEFAULT_PORTS: Record<ServerKind, Record<Security, number>> = {
  imap: { ssl: 993, starttls: 143 },
  pop3: { ssl: 995, starttls: 110 },
  smtp: { ssl: 465, starttls: 587 },
};
const TITLES: Record<ServerKind, string> = {
  imap: 'Recebimento (IMAP)',
  pop3: 'Recebimento (POP3)',
  smtp: 'Envio (SMTP)',
};

const blank = (): AccountFormValues => ({
  label: '',
  displayName: '',
  email: '',
  password: '',
  protocol: 'imap',
  imap: { host: '', port: 993, secure: true, user: '' },
  smtp: { host: '', port: 465, secure: true, user: '' },
  allowInvalidCertificate: false,
  signature: { text: '', withLogo: true },
});

export function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  );
}

export function ServerFields({
  kind,
  value,
  onChange,
}: {
  kind: ServerKind;
  value: ServerEndpoint;
  onChange(v: ServerEndpoint): void;
}) {
  const security: Security = value.secure ? 'ssl' : 'starttls';
  const title = TITLES[kind];
  return (
    <fieldset className="grid gap-3 rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">{title}</legend>
      <div className="grid grid-cols-[1fr_6rem] gap-2">
        <Field id={`${kind}-host`} label="Servidor">
          <Input
            id={`${kind}-host`}
            value={value.host}
            onChange={(e) => onChange({ ...value, host: e.target.value.trim() })}
            placeholder="mail.seudominio.com.br"
            autoCapitalize="off"
            spellCheck={false}
            required
          />
        </Field>
        <Field id={`${kind}-port`} label="Porta">
          <Input
            id={`${kind}-port`}
            type="number"
            inputMode="numeric"
            value={value.port}
            onChange={(e) => onChange({ ...value, port: Number(e.target.value) || 0 })}
            required
          />
        </Field>
      </div>
      <Field id={`${kind}-security`} label="Segurança">
        <Select
          value={security}
          onValueChange={(v: Security) =>
            onChange({ ...value, secure: v === 'ssl', port: DEFAULT_PORTS[kind][v] })
          }
        >
          <SelectTrigger id={`${kind}-security`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ssl">SSL/TLS (porta {DEFAULT_PORTS[kind].ssl})</SelectItem>
            <SelectItem value="starttls">STARTTLS (porta {DEFAULT_PORTS[kind].starttls})</SelectItem>
          </SelectContent>
        </Select>
      </Field>
    </fieldset>
  );
}

export function AccountDialog() {
  const { open, editingId, hide } = useAccountDialog();
  const accounts = useAccountsStore((s) => s.accounts);
  const saveAccount = useAccountsStore((s) => s.saveAccount);
  const editing = editingId ? accounts.find((a) => a.id === editingId) : undefined;

  const [values, setValues] = useState<AccountFormValues>(blank);
  const [advanced, setAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSaving(false);
    if (editing) {
      setValues({ ...editing, protocol: editing.protocol ?? 'imap', password: '' });
      setAdvanced(true);
    } else {
      setValues(blank());
      setAdvanced(false);
    }
  }, [open, editing]);

  const set = (patch: Partial<AccountFormValues>) => setValues((v) => ({ ...v, ...patch }));

  /** Ao trocar IMAP ↔ POP3, ajusta a porta padrão mantendo o tipo de segurança. */
  const setProtocol = (protocol: IncomingProtocol) =>
    setValues((v) => {
      const security: Security = v.imap.secure ? 'ssl' : 'starttls';
      const wasDefault = v.imap.port === DEFAULT_PORTS[v.protocol][security];
      return {
        ...v,
        protocol,
        imap: { ...v.imap, port: wasDefault ? DEFAULT_PORTS[protocol][security] : v.imap.port },
      };
    });

  /** Ao digitar o e-mail, sugere usuário e servidores (se ainda não foram editados). */
  const onEmailBlur = () => {
    const email = values.email.trim();
    if (!email.includes('@')) return;
    const guess = guessServers(email);
    setValues((v) => ({
      ...v,
      label: v.label || email.split('@')[0]!,
      imap: { ...v.imap, host: v.imap.host || guess.imap.host, user: v.imap.user || email },
      smtp: { ...v.smtp, host: v.smtp.host || guess.smtp.host, user: v.smtp.user || email },
    }));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const user = values.imap.user || values.email.trim();
      await saveAccount(
        {
          ...values,
          imap: { ...values.imap, user },
          smtp: { ...values.smtp, user: values.smtp.user || user },
        },
        editing?.id,
      );
      toast.success(editing ? 'Conta atualizada' : 'Conta conectada', {
        description: editing ? undefined : 'Baixando as mensagens mais recentes…',
      });
      hide();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setAdvanced(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && hide()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Editar conta ${editing.email}` : 'Conectar conta de e-mail'}
            </DialogTitle>
            <DialogDescription>
              Use o mesmo e-mail e senha do seu programa de e-mail (Thunderbird, Outlook) ou do webmail.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="acc-email" label="E-mail">
              <Input
                id="acc-email"
                type="email"
                autoComplete="username"
                value={values.email}
                onChange={(e) => set({ email: e.target.value })}
                onBlur={onEmailBlur}
                placeholder="contato@suaempresa.com.br"
                required
              />
            </Field>
            <Field
              id="acc-password"
              label="Senha"
              hint={editing ? 'Deixe em branco para manter a atual.' : undefined}
            >
              <Input
                id="acc-password"
                type="password"
                autoComplete="current-password"
                value={values.password}
                onChange={(e) => set({ password: e.target.value })}
                required={!editing}
              />
            </Field>
            <Field id="acc-name" label="Seu nome (aparece para quem recebe)">
              <Input
                id="acc-name"
                value={values.displayName}
                onChange={(e) => set({ displayName: e.target.value })}
                placeholder="Nome da empresa"
              />
            </Field>
            <Field id="acc-label" label="Nome da conta no app">
              <Input
                id="acc-label"
                value={values.label}
                onChange={(e) => set({ label: e.target.value })}
                placeholder="Contato"
              />
            </Field>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="acc-signature">Assinatura (opcional)</Label>
            <Textarea
              id="acc-signature"
              rows={3}
              maxLength={1000}
              value={values.signature?.text ?? ''}
              onChange={(e) =>
                set({ signature: { text: e.target.value, withLogo: values.signature?.withLogo ?? true } })
              }
              placeholder={'Nome Sobrenome\nCorretor · CRECI 00000\n(11) 0000-0000'}
            />
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                checked={values.signature?.withLogo ?? true}
                onCheckedChange={(c) =>
                  set({ signature: { text: values.signature?.text ?? '', withLogo: c === true } })
                }
                className="mt-0.5"
              />
              <span>
                Incluir a logo da empresa abaixo da assinatura
                <span className="text-muted-foreground block text-xs">
                  {themeHasLogo()
                    ? 'A logo do tema vai embutida na mensagem (não é link externo). Quem não vê imagens recebe a assinatura em texto.'
                    : 'Coloque a logo da empresa em Temas e logo da empresa para ela aparecer aqui.'}
                </span>
              </span>
            </label>
          </div>

          <button
            type="button"
            onClick={() => setAdvanced((a) => !a)}
            className="text-muted-foreground hover:text-foreground flex items-center gap-1 text-sm font-medium"
            aria-expanded={advanced}
          >
            <ChevronRightIcon className={`size-4 transition-transform ${advanced ? 'rotate-90' : ''}`} />
            Configurações do servidor
            {!advanced && values.imap.host && <span className="font-normal">({values.imap.host})</span>}
          </button>

          {advanced && (
            <div className="grid gap-3">
              <p className="text-muted-foreground text-xs">
                Dica: se <code className="font-mono">mail.seudominio</code> não funcionar, use o nome do
                servidor da hospedagem (por exemplo,{' '}
                <code className="font-mono">server01.imobilivre.com.br</code>), que costuma aparecer nas
                configurações de e-mail do painel.
              </p>
              <Field
                id="acc-protocol"
                label="Como receber os e-mails"
                hint={
                  values.protocol === 'pop3'
                    ? 'POP3 só traz a caixa de entrada. Pastas, Spam e “lida” ficam só neste navegador; as mensagens continuam no servidor até você excluir.'
                    : 'IMAP mantém pastas, Spam e “lida” iguais no webmail, no celular e aqui.'
                }
              >
                <Select value={values.protocol} onValueChange={(v: IncomingProtocol) => setProtocol(v)}>
                  <SelectTrigger id="acc-protocol">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="imap">IMAP (recomendado)</SelectItem>
                    <SelectItem value="pop3">POP3</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <ServerFields kind={values.protocol} value={values.imap} onChange={(imap) => set({ imap })} />
                <ServerFields kind="smtp" value={values.smtp} onChange={(smtp) => set({ smtp })} />
              </div>
              <Field id="acc-user" label="Usuário" hint="Normalmente é o próprio e-mail.">
                <Input
                  id="acc-user"
                  value={values.imap.user}
                  onChange={(e) =>
                    set({
                      imap: { ...values.imap, user: e.target.value },
                      smtp: { ...values.smtp, user: e.target.value },
                    })
                  }
                  placeholder={values.email}
                  autoCapitalize="off"
                />
              </Field>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  checked={values.allowInvalidCertificate}
                  onCheckedChange={(c) => set({ allowInvalidCertificate: c === true })}
                  className="mt-0.5"
                />
                <span>
                  Aceitar certificado de segurança inválido
                  <span className="text-muted-foreground block text-xs">
                    Só marque se o servidor der erro de certificado e você confiar nele. Reduz a proteção
                    contra interceptação.
                  </span>
                </span>
              </label>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="border-destructive/40 bg-destructive/5 text-destructive flex gap-2 rounded-lg border p-3 text-sm"
            >
              <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <LockIcon className="size-3.5" /> A senha fica cifrada neste navegador e só é usada para falar com
            o seu servidor de e-mail.
          </p>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={hide} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2Icon className="animate-spin" />}
              {saving ? 'Testando conexão…' : editing ? 'Testar e salvar' : 'Conectar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
