/**
 * "Minha conta" (senha, segundo fator, sair) e "Equipe" (convidar, desativar) — PLT-05, PLT-06.
 */
import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CopyIcon, Loader2Icon, LogOutIcon, ShieldCheckIcon, UserPlusIcon, UsersIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { copyToClipboard } from '@/lib/clipboard';
import { cn } from '@/lib/utils';
import {
  authApi,
  AuthApiError,
  inviteLink,
  type Cargo,
  type InviteSummary,
  type TeamMember,
} from '@/services/auth/auth-api';
import { passwordProblem } from '@/shared/password-policy';
import { useAuthStore } from '@/state/auth-store';

const CARGO: Record<Cargo, string> = {
  admin: 'Administrador',
  gestor: 'Gestor',
  corretor: 'Corretor',
  auditor: 'Auditor',
};
const fmt = (t: number) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const describe = (e: unknown) => (e instanceof AuthApiError ? e.message : 'Não foi possível completar.');

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{title}</h3>
      {children}
    </section>
  );
}

function ChangePassword() {
  const user = useAuthStore((s) => s.user)!;
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [busy, setBusy] = useState(false);
  const problem = nova ? passwordProblem(nova, { email: user.email, name: user.nome }) : null;
  return (
    <form
      className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      onSubmit={async (e) => {
        e.preventDefault();
        if (problem || !atual) return;
        setBusy(true);
        try {
          await authApi.changePassword(atual, nova);
          toast.success('Senha trocada. As sessões em outros aparelhos foram encerradas.');
          setAtual('');
          setNova('');
        } catch (err) {
          toast.error(describe(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="senha-atual">Senha atual</Label>
        <Input
          id="senha-atual"
          type="password"
          autoComplete="current-password"
          value={atual}
          onChange={(e) => setAtual(e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="senha-nova">Nova senha</Label>
        <Input
          id="senha-nova"
          type="password"
          autoComplete="new-password"
          value={nova}
          onChange={(e) => setNova(e.target.value)}
        />
      </div>
      <Button type="submit" variant="outline" disabled={busy || !atual || !nova || !!problem}>
        Trocar senha
      </Button>
      {problem && <p className="text-muted-foreground text-xs sm:col-span-3">{problem}</p>}
    </form>
  );
}

function TwoFactor() {
  const user = useAuthStore((s) => s.user)!;
  const refresh = useAuthStore((s) => s.refresh);
  const [setup, setSetup] = useState<{ secret: string; svg: string } | null>(null);
  const [codigo, setCodigo] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [senha, setSenha] = useState('');
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    try {
      const { secret, uri } = await authApi.totpStart();
      const svg = await QRCode.toString(uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
      setSetup({ secret, svg: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` });
    } catch (e) {
      toast.error(describe(e));
    } finally {
      setBusy(false);
    }
  };

  if (codes)
    return (
      <div className="risk-atencao space-y-2 rounded-md border border-(--c)/40 bg-(--cs) p-3 text-sm">
        <p className="font-medium">Segundo fator ativo. Guarde estes códigos de recuperação:</p>
        <p className="text-muted-foreground">
          Cada um vale uma vez, se você perder o celular. Eles não aparecem de novo.
        </p>
        <ol className="grid grid-cols-2 gap-1 font-mono">
          {codes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ol>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => copyToClipboard(codes.join('\n'), 'Códigos copiados')}
          >
            <CopyIcon /> Copiar
          </Button>
          <Button size="sm" onClick={() => setCodes(null)}>
            Já guardei
          </Button>
        </div>
      </div>
    );

  if (user.segundoFator)
    return (
      <form
        className="space-y-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await authApi.totpDisable(senha);
            setSenha('');
            await refresh();
            toast.success('Segundo fator desativado.');
          } catch (err) {
            toast.error(describe(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="risk-ok flex items-center gap-2 text-sm text-(--ci)">
          <ShieldCheckIcon className="size-4" aria-hidden /> Ativo: o login pede o código do aplicativo.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1.5">
            <Label htmlFor="totp-senha">Senha (para desativar)</Label>
            <Input
              id="totp-senha"
              type="password"
              autoComplete="current-password"
              className="w-56"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
            />
          </div>
          <Button type="submit" variant="outline" disabled={busy || !senha}>
            Desativar
          </Button>
        </div>
      </form>
    );

  if (!setup)
    return (
      <div className="space-y-2">
        <p className="text-sm">Recomendado: além da senha, o login pede um código do celular.</p>
        <Button variant="outline" onClick={start} disabled={busy}>
          {busy ? <Loader2Icon className="animate-spin" /> : <ShieldCheckIcon />} Ativar segundo fator
        </Button>
      </div>
    );

  return (
    <form
      className="grid gap-4 sm:grid-cols-[auto_1fr]"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          const r = await authApi.totpConfirm(codigo);
          setCodes(r.recoveryCodes);
          setSetup(null);
          setCodigo('');
          await refresh();
        } catch (err) {
          toast.error(describe(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <img
        src={setup.svg}
        alt="QR Code para o aplicativo autenticador"
        className="size-40 rounded-md border bg-white p-1"
      />
      <div className="space-y-2 text-sm">
        <p>1. No celular, abra o aplicativo autenticador e leia este QR Code.</p>
        <p className="text-muted-foreground">
          Sem câmera? Digite a chave: <code className="font-mono text-xs break-all">{setup.secret}</code>
        </p>
        <p>2. Digite o código de 6 números que aparece:</p>
        <div className="flex gap-2">
          <Input
            id="totp-codigo"
            inputMode="numeric"
            autoComplete="one-time-code"
            className="w-32"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
          />
          <Button type="submit" disabled={busy || codigo.length < 6}>
            Confirmar
          </Button>
        </div>
      </div>
    </form>
  );
}

export function ProfileDialog() {
  const open = useAuthStore((s) => s.profileOpen);
  const close = useAuthStore((s) => s.closeProfile);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  if (!user) return null;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[92vh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Minha conta</DialogTitle>
          <DialogDescription>
            {user.nome} · {user.email} · {CARGO[user.cargo]} em {user.empresa}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-6">
          <Section title="Senha">
            <ChangePassword />
          </Section>
          <Section title="Segundo fator (aplicativo autenticador)">
            <TwoFactor />
          </Section>
          <div className="border-t pt-4">
            <Button variant="outline" onClick={() => void logout()}>
              <LogOutIcon /> Sair
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function InviteCreator({ onCreated }: { onCreated(): void }) {
  const [email, setEmail] = useState('');
  const [cargo, setCargo] = useState<Cargo>('corretor');
  const [dias, setDias] = useState('3');
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-3">
      <form
        className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const r = await authApi.createInvite({
              email: email.trim() || undefined,
              cargo,
              dias: Number(dias),
            });
            setLink(inviteLink(r.token));
            setEmail('');
            onCreated();
          } catch (err) {
            toast.error(describe(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="convite-email-novo">E-mail (opcional)</Label>
          <Input
            id="convite-email-novo"
            type="email"
            placeholder="pessoa@suaempresa.com.br"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="convite-cargo">Cargo</Label>
          <Select value={cargo} onValueChange={(v) => setCargo(v as Cargo)}>
            <SelectTrigger id="convite-cargo" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="corretor">Corretor</SelectItem>
              <SelectItem value="admin">Administrador</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="convite-dias">Vale por</Label>
          <Select value={dias} onValueChange={setDias}>
            <SelectTrigger id="convite-dias" className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">1 dia</SelectItem>
              <SelectItem value="3">3 dias</SelectItem>
              <SelectItem value="7">7 dias</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2Icon className="animate-spin" /> : <UserPlusIcon />} Gerar convite
        </Button>
      </form>
      {link && (
        <div className="risk-ok space-y-2 rounded-md border border-(--c)/40 bg-(--cs) p-3 text-sm">
          <p className="font-medium">Convite pronto. Envie o link para a pessoa (ele aparece só agora):</p>
          <p className="flex items-start gap-2">
            <code className="bg-background min-w-0 flex-1 rounded px-2 py-1 font-mono text-xs break-all">
              {link}
            </code>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Copiar link do convite"
              onClick={() => copyToClipboard(link, 'Link copiado')}
            >
              <CopyIcon />
            </Button>
          </p>
          <p className="text-muted-foreground text-xs">
            Mande por um canal de confiança (WhatsApp da empresa, pessoalmente).
          </p>
        </div>
      )}
    </div>
  );
}

const SITUACAO: Record<InviteSummary['situacao'], string> = {
  pendente: 'Pendente',
  usado: 'Usado',
  expirado: 'Vencido',
  revogado: 'Cancelado',
};

export function TeamDialog() {
  const open = useAuthStore((s) => s.teamOpen);
  const close = useAuthStore((s) => s.closeTeam);
  const me = useAuthStore((s) => s.user);
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [invites, setInvites] = useState<InviteSummary[]>([]);

  const load = useCallback(async () => {
    try {
      const [t, i] = await Promise.all([authApi.team(), authApi.invites()]);
      setTeam(t);
      setInvites(i);
    } catch (e) {
      toast.error(describe(e));
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  if (!me || me.cargo !== 'admin') return null;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[92vh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UsersIcon className="size-5" aria-hidden /> Equipe
          </DialogTitle>
          <DialogDescription>
            Quem acessa o Inspetor de {me.empresa}. Desativar encerra as sessões na hora.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-6">
          <Section title="Convidar">
            <InviteCreator onCreated={() => void load()} />
          </Section>
          <Section title="Pessoas">
            {!team ? (
              <Loader2Icon className="text-muted-foreground animate-spin" />
            ) : (
              <ul className="divide-y rounded-md border">
                {team.map((m) => (
                  <li
                    key={m.id}
                    className={cn(
                      'flex flex-wrap items-center gap-3 px-3 py-2 text-sm',
                      !m.ativo && 'opacity-60',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">
                        {m.nome}{' '}
                        {m.id === me.id && <span className="text-muted-foreground font-normal">(você)</span>}
                      </p>
                      <p className="text-muted-foreground truncate text-xs">
                        {m.email} · {CARGO[m.cargo]} ·{' '}
                        {m.segundoFator ? 'segundo fator ativo' : 'sem segundo fator'}
                        {m.ultimoAcesso ? ` · último acesso ${fmt(m.ultimoAcesso)}` : ' · ainda não entrou'}
                      </p>
                    </div>
                    {m.id !== me.id && (
                      <Button
                        size="sm"
                        variant={m.ativo ? 'outline' : 'secondary'}
                        onClick={async () => {
                          try {
                            await authApi.setActive(m.id, !m.ativo);
                            toast.success(
                              m.ativo
                                ? `${m.nome} desativado. As sessões foram encerradas.`
                                : `${m.nome} reativado.`,
                            );
                            await load();
                          } catch (e) {
                            toast.error(describe(e));
                          }
                        }}
                      >
                        {m.ativo ? 'Desativar' : 'Reativar'}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Section>
          {invites.length > 0 && (
            <Section title="Convites">
              <ul className="divide-y rounded-md border">
                {invites.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <p>
                        {i.email ?? 'Qualquer e-mail'} · {CARGO[i.cargo]}
                      </p>
                      <p className="text-muted-foreground text-xs">
                        {SITUACAO[i.situacao]} · criado {fmt(i.criadoEm)} · vale até {fmt(i.expiraEm)}
                      </p>
                    </div>
                    {i.situacao === 'pendente' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          await authApi.revokeInvite(i.id).catch((e) => toast.error(describe(e)));
                          await load();
                        }}
                      >
                        Cancelar
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
