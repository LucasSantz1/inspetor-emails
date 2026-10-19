import { useAuthStore } from '@/state/auth-store';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  CheckCircle2Icon,
  InfoIcon,
  KeyRoundIcon,
  Loader2Icon,
  LockIcon,
  ShieldCheckIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { getAccessCode } from '@/services/mail/api-client';
import { securityChecks, type CheckLevel } from '@/services/security/checks';
import { WrongPassphraseError } from '@/storage';
import { passphraseProblem, passphraseStrength } from '@/storage/vault';
import { useAccountsStore } from '@/state/accounts-store';
import { useIntegrationsStore } from '@/state/integrations-store';
import { AUTO_LOCK_OPTIONS, useSecurityStore } from '@/state/security-store';

const LEVEL: Record<CheckLevel, { icon: typeof CheckCircle2Icon; cls: string; label: string }> = {
  ok: { icon: CheckCircle2Icon, cls: 'risk-ok', label: 'Em ordem' },
  alerta: { icon: TriangleAlertIcon, cls: 'risk-suspeito', label: 'Atenção' },
  info: { icon: InfoIcon, cls: '', label: 'Informação' },
};

const STRENGTH = ['Fraca demais', 'Fraca', 'Razoável', 'Boa', 'Forte'];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{title}</h3>
      {children}
    </section>
  );
}

function StrengthMeter({ value }: { value: string }) {
  const s = passphraseStrength(value);
  return (
    <div className="space-y-1" aria-live="polite">
      <div className="flex gap-1" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={cn(
              'h-1.5 flex-1 rounded-full',
              i <= s ? (s >= 3 ? 'bg-emerald-600' : 'bg-amber-500') : 'bg-muted',
            )}
          />
        ))}
      </div>
      <p className="text-muted-foreground text-xs">
        Força: {STRENGTH[s]}.{' '}
        {passphraseProblem(value) ?? 'Frases com 4 ou mais palavras são fortes e fáceis de lembrar.'}
      </p>
    </div>
  );
}

function EnableVault() {
  const enable = useSecurityStore((s) => s.enable);
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const problem = passphraseProblem(pass);
  const mismatch = confirm.length > 0 && confirm !== pass;

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (problem || mismatch || !understood) return;
        setBusy(true);
        void enable(pass, (done, total) => setProgress({ done, total }))
          .then(() => {
            toast.success('Cofre ativado', { description: 'Os dados deste navegador agora estão cifrados.' });
            setPass('');
            setConfirm('');
          })
          .catch((err: unknown) =>
            toast.error('Não foi possível ativar o cofre', { description: String(err) }),
          )
          .finally(() => {
            setBusy(false);
            setProgress(null);
          });
      }}
    >
      <p className="text-sm">
        Cifra os e-mails guardados, as senhas das contas e as chaves de CRM com uma senha só sua. Sem ela,
        quem abrir este navegador ou copiar os arquivos dele não lê nada.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="cofre-nova">Senha do cofre</Label>
          <Input
            id="cofre-nova"
            type="password"
            autoComplete="new-password"
            value={pass}
            onChange={(e) => setPass(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cofre-confirma">Repita a senha</Label>
          <Input
            id="cofre-confirma"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            aria-invalid={mismatch}
          />
        </div>
      </div>
      {pass && <StrengthMeter value={pass} />}
      {mismatch && <p className="text-destructive text-xs">As senhas não são iguais.</p>}
      <label className="flex items-start gap-2 text-sm">
        <Checkbox
          checked={understood}
          onCheckedChange={(v) => setUnderstood(v === true)}
          className="mt-0.5"
        />
        <span>
          Entendo que, se esquecer a senha, os dados deste navegador não podem ser recuperados (os e-mails das
          contas voltam ao sincronizar; as análises de arquivos, não).
        </span>
      </label>
      <Button type="submit" disabled={busy || !!problem || mismatch || !confirm || !understood}>
        {busy ? <Loader2Icon className="animate-spin" /> : <LockIcon />}
        {busy && progress ? `Cifrando ${progress.done} de ${progress.total}…` : 'Ativar cofre'}
      </Button>
    </form>
  );
}

function ManageVault() {
  const { lockNow, changePassphrase, autoLockMinutes, setAutoLock } = useSecurityStore();
  const [changing, setChanging] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const problem = passphraseProblem(next);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <Button onClick={lockNow}>
          <LockIcon /> Bloquear agora
        </Button>
        <div className="space-y-1.5">
          <Label htmlFor="cofre-auto">Bloquear sozinho após</Label>
          <Select value={String(autoLockMinutes)} onValueChange={(v) => setAutoLock(Number(v))}>
            <SelectTrigger id="cofre-auto" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {AUTO_LOCK_OPTIONS.map((m) => (
                <SelectItem key={m} value={String(m)}>
                  {m === 0 ? 'Nunca (não recomendado)' : `${m} minutos sem uso`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button variant="outline" onClick={() => setChanging((c) => !c)}>
          <KeyRoundIcon /> Trocar senha
        </Button>
      </div>
      {changing && (
        <form
          className="grid gap-3 rounded-md border p-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (problem) return;
            setBusy(true);
            void changePassphrase(current, next)
              .then(() => {
                toast.success('Senha do cofre trocada');
                setChanging(false);
                setCurrent('');
                setNext('');
              })
              .catch((err: unknown) =>
                toast.error(
                  err instanceof WrongPassphraseError
                    ? 'Senha atual incorreta'
                    : 'Não foi possível trocar a senha',
                ),
              )
              .finally(() => setBusy(false));
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="cofre-atual">Senha atual</Label>
            <Input
              id="cofre-atual"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cofre-trocar">Nova senha</Label>
            <Input
              id="cofre-trocar"
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          </div>
          {next && (
            <div className="sm:col-span-2">
              <StrengthMeter value={next} />
            </div>
          )}
          <Button
            type="submit"
            className="sm:col-span-2 sm:justify-self-start"
            disabled={busy || !current || !!problem}
          >
            {busy && <Loader2Icon className="animate-spin" />} Salvar nova senha
          </Button>
        </form>
      )}
    </div>
  );
}

function DataControls() {
  const { deleteOldAnalyses, wipeAll } = useSecurityStore();
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [text, setText] = useState('');
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          className="h-auto min-h-9 max-w-full shrink justify-start text-left whitespace-normal"
          onClick={() =>
            void deleteOldAnalyses(90).then((n) =>
              toast.success(
                n
                  ? `${n} ${n === 1 ? 'análise apagada' : 'análises apagadas'}`
                  : 'Nenhuma análise com mais de 90 dias',
              ),
            )
          }
        >
          <Trash2Icon /> Apagar análises de arquivos sem uso há 90 dias
        </Button>
        <Button variant="outline" className="text-destructive" onClick={() => setConfirmWipe((c) => !c)}>
          <Trash2Icon /> Apagar tudo deste navegador
        </Button>
      </div>
      {confirmWipe && (
        <div className="risk-golpe space-y-2 rounded-md border border-(--c)/40 bg-(--cs) p-3 text-sm">
          <p>
            Apaga e-mails, análises, contas e senhas salvas, integrações, cofre, tema e código de acesso{' '}
            <strong>deste navegador</strong>. Os e-mails continuam nos servidores; nada é apagado lá.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="apagar-tudo">Digite APAGAR</Label>
              <Input
                id="apagar-tudo"
                className="w-40 bg-white dark:bg-transparent"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </div>
            <Button
              variant="destructive"
              disabled={text.trim().toUpperCase() !== 'APAGAR'}
              onClick={() => void wipeAll()}
            >
              Apagar tudo
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Central de segurança: situação, cofre com senha, bloqueio automático e controle dos dados (LGPD). */
export function SecurityCenter() {
  const { centerOpen, closeCenter, vault, summary, autoLockMinutes } = useSecurityStore();
  const accounts = useAccountsStore((s) => s.accounts);
  const integrations = useIntegrationsStore((s) => s.integrations);
  const authUser = useAuthStore((s) => s.user);

  const checks = useMemo(
    () =>
      vault
        ? securityChecks({
            vault,
            accounts,
            integrations,
            accessCodeSaved: !!getAccessCode(),
            login: authUser ? { segundoFator: authUser.segundoFator } : null,
            summary,
            autoLockMinutes,
          })
        : [],
    [vault, accounts, integrations, summary, autoLockMinutes, authUser],
  );
  const alerts = checks.filter((c) => c.level === 'alerta').length;

  return (
    <Dialog open={centerOpen} onOpenChange={(o) => !o && closeCenter()}>
      <DialogContent className="max-h-[92vh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheckIcon className="size-5" /> Central de segurança
          </DialogTitle>
          <DialogDescription>
            {alerts
              ? `${alerts} ${alerts === 1 ? 'ponto pede' : 'pontos pedem'} atenção.`
              : 'Tudo em ordem por aqui.'}{' '}
            O servidor do app não guarda e-mails nem senhas: o que existe fica neste navegador.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          <Section title="Situação">
            <ul className="space-y-2">
              {checks.map((c) => {
                const meta = LEVEL[c.level];
                const Icon = meta.icon;
                return (
                  <li
                    key={c.id}
                    className={cn(
                      'flex gap-3 rounded-md border px-3 py-2 text-sm',
                      meta.cls && `${meta.cls} bg-(--cs)`,
                    )}
                  >
                    <Icon
                      className={cn(
                        'mt-0.5 size-4 shrink-0',
                        meta.cls ? 'text-(--ci)' : 'text-muted-foreground',
                      )}
                      aria-label={meta.label}
                    />
                    <div className="min-w-0">
                      <p className="font-medium">{c.title}</p>
                      <p className="text-muted-foreground">{c.detail}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Section>

          <Section title="Cofre com senha">{vault?.enabled ? <ManageVault /> : <EnableVault />}</Section>

          <Section title="Seus dados neste navegador">
            <DataControls />
          </Section>

          <p className="text-muted-foreground border-t pt-3 text-xs">
            Como o Inspetor protege os dados (ISO/IEC 27001, LGPD e OWASP): veja <code>docs/seguranca/</code>{' '}
            no código-fonte. Falhas de segurança: siga o SECURITY.md, nunca em issue pública.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
