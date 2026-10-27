/**
 * Configurações → Caixas da equipe (PRD-02): o administrador ou o gestor conecta a conta da empresa
 * (ex.: contato@) e escolhe quem participa. A senha vai cifrada para o servidor e não volta.
 */
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { InboxIcon, Loader2Icon, PencilIcon, PlusIcon, Trash2Icon, UsersIcon } from 'lucide-react';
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
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Field, ServerFields } from '@/features/accounts/account-dialog';
import { authApi, type TeamMember } from '@/services/auth/auth-api';
import { callMail } from '@/services/mail/api-client';
import { guessServers } from '@/services/mail/connection';
import { CARGO_LABEL } from '@/shared/permissions';
import type { SharedInboxInput, StoredSharedInbox } from '@/shared/team-api';
import { useAccountsStore } from '@/state/accounts-store';
import { useAuthStore } from '@/state/auth-store';
import { useTeamStore } from '@/state/team-store';

type Form = Omit<SharedInboxInput, 'membros' | 'signature'> & {
  membros: string[];
  password: string;
  signature: string;
};

const blank = (me: string | undefined): Form => ({
  rotulo: 'Contato',
  nomeExibicao: '',
  email: '',
  imap: { host: '', port: 993, secure: true, user: '' },
  smtp: { host: '', port: 465, secure: true, user: '' },
  allowInvalidCertificate: false,
  password: '',
  membros: me ? [me] : [],
  signature: '',
});

const fromStored = (s: StoredSharedInbox): Form => ({
  id: s.id,
  rotulo: s.rotulo,
  nomeExibicao: s.nomeExibicao,
  email: s.email,
  imap: s.imap,
  smtp: s.smtp,
  allowInvalidCertificate: s.allowInvalidCertificate,
  password: '',
  membros: s.membros.map((m) => m.id),
  signature: s.signature?.text ?? '',
});

function InboxForm({
  initial,
  team,
  onDone,
}: {
  initial: Form;
  team: readonly TeamMember[];
  onDone(): void;
}) {
  const [form, setForm] = useState<Form>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editing = !!initial.id;
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));

  const onEmail = (email: string) => {
    const guess = guessServers(email);
    set({
      email,
      ...(editing || form.imap.host ? {} : { imap: { ...form.imap, host: guess.imap.host, user: email } }),
      ...(editing || form.smtp.host ? {} : { smtp: { ...form.smtp, host: guess.smtp.host, user: email } }),
    });
  };

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const base = {
        email: form.email.trim(),
        protocol: 'imap' as const,
        imap: { ...form.imap, user: form.imap.user || form.email.trim() },
        smtp: { ...form.smtp, user: form.smtp.user || form.email.trim() },
        allowInvalidCertificate: form.allowInvalidCertificate,
      };
      // Confere a senha antes de guardar (sem a senha, mantém a que já está no servidor).
      if (form.password) await callMail('verify', { account: { ...base, password: form.password } });
      await authApi.saveSharedInbox({
        ...(form.id ? { id: form.id } : {}),
        rotulo: form.rotulo.trim() || 'Contato',
        nomeExibicao: form.nomeExibicao.trim(),
        email: base.email,
        imap: base.imap,
        smtp: base.smtp,
        allowInvalidCertificate: form.allowInvalidCertificate,
        signature: form.signature.trim()
          ? { text: form.signature.trim().slice(0, 1000), withLogo: true }
          : null,
        ...(form.password ? { password: form.password } : {}),
        membros: form.membros,
      });
      toast.success(editing ? 'Caixa da equipe atualizada' : 'Caixa da equipe criada', {
        description: 'Quem participa já vê a caixa na barra lateral.',
      });
      await useAccountsStore.getState().syncSharedInboxes();
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const active = team.filter((m) => m.ativo);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="caixa-email" label="E-mail da caixa">
          <Input
            id="caixa-email"
            type="email"
            value={form.email}
            onChange={(e) => onEmail(e.target.value)}
            placeholder="contato@suaempresa.com.br"
            required
          />
        </Field>
        <Field id="caixa-senha" label={editing ? 'Senha (deixe em branco para manter)' : 'Senha do e-mail'}>
          <Input
            id="caixa-senha"
            type="password"
            value={form.password}
            onChange={(e) => set({ password: e.target.value })}
            autoComplete="new-password"
            required={!editing}
          />
        </Field>
        <Field id="caixa-rotulo" label="Nome na barra lateral">
          <Input id="caixa-rotulo" value={form.rotulo} onChange={(e) => set({ rotulo: e.target.value })} />
        </Field>
        <Field
          id="caixa-nome"
          label="Nome do remetente"
          hint="Ex.: Imobiliária Exemplo. Vale para quem responder."
        >
          <Input
            id="caixa-nome"
            value={form.nomeExibicao}
            onChange={(e) => set({ nomeExibicao: e.target.value })}
          />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <ServerFields kind="imap" value={form.imap} onChange={(imap) => set({ imap })} />
        <ServerFields kind="smtp" value={form.smtp} onChange={(smtp) => set({ smtp })} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="caixa-assinatura">Assinatura da caixa</Label>
        <Textarea
          id="caixa-assinatura"
          value={form.signature}
          maxLength={1000}
          onChange={(e) => set({ signature: e.target.value })}
          placeholder={'Equipe Exemplo Imóveis\n(11) 0000-0000'}
          className="min-h-16"
        />
      </div>
      <fieldset className="space-y-2 rounded-lg border p-3">
        <legend className="flex items-center gap-1.5 px-1 text-sm font-medium">
          <UsersIcon className="size-4" aria-hidden /> Quem participa
        </legend>
        <p className="text-muted-foreground text-xs">
          Só quem está marcado vê a caixa, as conversas e as notas. Quem sair perde o acesso na hora (e a
          cópia das mensagens sai do navegador dela).
        </p>
        <ul className="grid gap-1.5 sm:grid-cols-2">
          {active.map((m) => (
            <li key={m.id}>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={form.membros.includes(m.id)}
                  onCheckedChange={(v) =>
                    set({
                      membros:
                        v === true ? [...form.membros, m.id] : form.membros.filter((id) => id !== m.id),
                    })
                  }
                />
                <span className="font-medium">{m.nome}</span>
                <span className="text-muted-foreground text-xs">
                  @{m.usuario} · {CARGO_LABEL[m.cargo]}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={form.allowInvalidCertificate}
          onCheckedChange={(v) => set({ allowInvalidCertificate: v === true })}
        />
        Aceitar certificado inválido do servidor (só se o provedor pedir)
      </label>
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={saving || !form.email.trim() || (!editing && !form.password)}>
          {saving && <Loader2Icon className="animate-spin" />} {editing ? 'Salvar' : 'Testar e criar'}
        </Button>
      </div>
    </form>
  );
}

export function SharedInboxesPanel() {
  const me = useAuthStore((s) => s.user);
  const inboxes = useTeamStore((s) => s.inboxes);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [editing, setEditing] = useState<Form | null>(null);
  const [removing, setRemoving] = useState<StoredSharedInbox | null>(null);

  const load = useCallback(async () => {
    await useTeamStore.getState().loadInboxes();
    try {
      setTeam(await authApi.team());
    } catch {
      /* sem permissão de ver a equipe: o formulário mostra só quem já participa */
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (editing)
    return (
      <InboxForm
        initial={editing}
        team={team}
        onDone={() => {
          setEditing(null);
          void load();
        }}
      />
    );

  return (
    <div className="max-w-3xl space-y-4">
      <p className="text-sm">
        Uma caixa da equipe é uma conta da empresa, como <strong>contato@</strong>, que várias pessoas atendem
        juntas. Cada conversa tem <strong>status</strong> (novo, em andamento, resolvido) e{' '}
        <strong>responsável</strong>; quem abre a resposta vê se outra pessoa já está respondendo, e a equipe
        combina pelas <strong>notas internas</strong>, que o cliente nunca vê.
      </p>
      {inboxes.length ? (
        <ul className="divide-y rounded-md border">
          {inboxes.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
              <span className="bg-primary/10 text-primary flex size-8 shrink-0 items-center justify-center rounded-full">
                <InboxIcon className="size-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">
                  {i.rotulo} <span className="text-muted-foreground font-normal">· {i.email}</span>
                </p>
                <p className="text-muted-foreground truncate text-xs">
                  {i.membros.length
                    ? i.membros.map((m) => m.nome.split(/\s+/)[0]).join(', ')
                    : 'Ninguém participa ainda'}
                  {!i.participo && ' · você não participa'}
                </p>
              </div>
              <div className="flex gap-1">
                <Button size="sm" variant="outline" onClick={() => setEditing(fromStored(i))}>
                  <PencilIcon /> Editar
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Remover a caixa ${i.email}`}
                  onClick={() => setRemoving(i)}
                >
                  <Trash2Icon />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground rounded-md border border-dashed p-4 text-sm">
          Nenhuma caixa da equipe ainda.
        </p>
      )}
      <Button onClick={() => setEditing(blank(me?.id))}>
        <PlusIcon /> Nova caixa da equipe
      </Button>

      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover a caixa {removing?.email}?</AlertDialogTitle>
            <AlertDialogDescription>
              Some da barra lateral de todo mundo, junto com status, responsáveis e notas. Nada é apagado no
              servidor de e-mail.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (!removing) return;
                try {
                  await authApi.removeSharedInbox(removing.id);
                  toast.success('Caixa da equipe removida');
                  await useAccountsStore.getState().syncSharedInboxes();
                  await load();
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : String(e));
                }
              }}
            >
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
