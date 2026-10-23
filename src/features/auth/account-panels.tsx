/**
 * Seções "Minha conta" (senha, verificação em duas etapas opcional, sair) e "Equipe" (cadastrar pessoas
 * com senha temporária, gerar nova senha, desativar) — PLT-05, PLT-06.
 */
import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  CopyIcon,
  KeyRoundIcon,
  Loader2Icon,
  LogOutIcon,
  MoreHorizontalIcon,
  ShieldCheckIcon,
  ShieldOffIcon,
  UserCheckIcon,
  UserCogIcon,
  UserPlusIcon,
  UserXIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { copyToClipboard } from '@/lib/clipboard';
import { cn } from '@/lib/utils';
import {
  authApi,
  AuthApiError,
  suggestUsername,
  type Cargo,
  type TeamMember,
  type TemporaryAccess,
} from '@/services/auth/auth-api';
import { passwordProblem } from '@/shared/password-policy';
import { CARGOS, CARGO_DESCRICAO, CARGO_LABEL, cargosGeridosPor, pode } from '@/shared/permissions';
import { useAuthStore } from '@/state/auth-store';

const CARGO = CARGO_LABEL;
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
  const problem = nova
    ? passwordProblem(nova, { email: user.email ?? undefined, user: user.usuario, name: user.nome })
    : null;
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
        <p className="font-medium">Pronto, ligada. Guarde estes códigos de recuperação:</p>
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
            toast.success('Verificação em duas etapas desligada.');
          } catch (err) {
            toast.error(describe(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="risk-ok flex items-center gap-2 text-sm text-(--ci)">
          <ShieldCheckIcon className="size-4" aria-hidden /> Ligada: o login pede o código do celular.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1.5">
            <Label htmlFor="totp-senha">Sua senha (para desligar)</Label>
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
            Desligar
          </Button>
        </div>
      </form>
    );

  if (!setup)
    return (
      <div className="space-y-2">
        <p className="text-sm">
          Opcional. Além da senha, o login pede um código que aparece no celular: mesmo que alguém descubra a
          sua senha, não consegue entrar.
        </p>
        <Button variant="outline" onClick={start} disabled={busy}>
          {busy ? <Loader2Icon className="animate-spin" /> : <ShieldCheckIcon />} Ligar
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
        <p>
          1. No celular, abra um aplicativo autenticador (Google Authenticator, Microsoft Authenticator ou
          Authy) e leia este QR Code.
        </p>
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

/** Minha conta: trocar senha, verificação em duas etapas e sair. */
export function ProfilePanel() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  if (!user) return null;
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 rounded-md border p-3">
        <span
          className="bg-primary text-primary-foreground flex size-10 shrink-0 items-center justify-center rounded-full font-semibold"
          aria-hidden
        >
          {user.nome.trim().charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium">{user.nome}</p>
          <p className="text-muted-foreground truncate">
            usuário <strong className="font-mono">{user.usuario}</strong> · {CARGO[user.cargo]} em{' '}
            {user.empresa}
          </p>
        </div>
        <Button variant="outline" onClick={() => void logout()}>
          <LogOutIcon /> Sair
        </Button>
      </div>
      <Section title="Trocar senha">
        <ChangePassword />
      </Section>
      <Section title="Verificação em duas etapas">
        <TwoFactor />
      </Section>
    </div>
  );
}

/** Usuário e senha temporária para passar à pessoa. Aparece uma vez só. */
function AccessCard({ nome, access, onClose }: { nome: string; access: TemporaryAccess; onClose(): void }) {
  const text = `Acesso ao Inspetor de E-mails\nEndereço: ${location.origin}\nUsuário: ${access.usuario}\nSenha temporária: ${access.senhaTemporaria}\nNo primeiro acesso você cria a sua senha.`;
  return (
    <div className="risk-ok space-y-3 rounded-md border border-(--c)/40 bg-(--cs) p-3 text-sm" role="status">
      <p className="font-medium">Passe estes dados para {nome}:</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">Usuário</dt>
        <dd className="font-mono" data-testid="acesso-usuario">
          {access.usuario}
        </dd>
        <dt className="text-muted-foreground">Senha temporária</dt>
        <dd className="font-mono" data-testid="acesso-senha">
          {access.senhaTemporaria}
        </dd>
      </dl>
      <p className="text-muted-foreground text-xs">
        No primeiro acesso, {nome.split(/\s+/)[0]} cria a própria senha e esta deixa de valer. Ela não aparece
        de novo aqui; mande por um canal de confiança (pessoalmente, WhatsApp da empresa).
      </p>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" onClick={() => copyToClipboard(text, 'Dados de acesso copiados')}>
          <CopyIcon /> Copiar
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Fechar
        </Button>
      </div>
    </div>
  );
}

function AddPerson({
  onAdded,
  cargos,
}: {
  onAdded(nome: string, access: TemporaryAccess): void;
  /** Cargos que quem está cadastrando pode dar (gestor: corretor e auditor). */
  cargos: readonly Cargo[];
}) {
  const [nome, setNome] = useState('');
  const [usuario, setUsuario] = useState('');
  const [edited, setEdited] = useState(false);
  const [cargo, setCargo] = useState<Cargo>('corretor');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          const r = await authApi.addPerson({ nome: nome.trim(), usuario: usuario.trim(), cargo });
          onAdded(nome.trim(), r);
          setNome('');
          setUsuario('');
          setEdited(false);
          setCargo('corretor');
        } catch (err) {
          toast.error(describe(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="pessoa-nome">Nome</Label>
        <Input
          id="pessoa-nome"
          value={nome}
          placeholder="Ana Souza"
          onChange={(e) => {
            setNome(e.target.value);
            if (!edited) setUsuario(suggestUsername(e.target.value));
          }}
          required
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="pessoa-usuario">Usuário</Label>
        <Input
          id="pessoa-usuario"
          value={usuario}
          placeholder="ana.souza"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => {
            setEdited(true);
            setUsuario(e.target.value.toLowerCase());
          }}
          required
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="pessoa-cargo">Cargo</Label>
        <Select value={cargo} onValueChange={(v) => setCargo(v as Cargo)}>
          <SelectTrigger id="pessoa-cargo" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {cargos.map((c) => (
              <SelectItem key={c} value={c}>
                {CARGO[c]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-muted-foreground max-w-56 text-xs">{CARGO_DESCRICAO[cargo]}</p>
      </div>
      <Button type="submit" disabled={busy || !nome.trim() || usuario.trim().length < 3}>
        {busy ? <Loader2Icon className="animate-spin" /> : <UserPlusIcon />} Adicionar
      </Button>
    </form>
  );
}

function status(m: TeamMember) {
  if (!m.ativo) return 'desativado';
  if (m.aguardandoPrimeiroAcesso) return 'aguardando o primeiro acesso';
  const parts = [m.segundoFator ? 'duas etapas ligada' : 'só senha'];
  parts.push(m.ultimoAcesso ? `último acesso ${fmt(m.ultimoAcesso)}` : 'ainda não entrou');
  return parts.join(' · ');
}

/** Equipe: cadastrar pessoas, gerar nova senha, desligar duas etapas, desativar. */
export function TeamPanel() {
  const me = useAuthStore((s) => s.user);
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [shown, setShown] = useState<{ nome: string; access: TemporaryAccess } | null>(null);

  const load = useCallback(async () => {
    try {
      setTeam(await authApi.team());
    } catch (e) {
      toast.error(describe(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      if (done) toast.success(done);
      await load();
    } catch (e) {
      toast.error(describe(e));
    }
  };

  if (!me || !pode(me.cargo, 'equipe.ver')) return null;
  const geridos = cargosGeridosPor(me.cargo);
  const mudaCargos = pode(me.cargo, 'equipe.cargos');
  return (
    <div className="space-y-6">
      <Section title="Adicionar pessoa">
        <AddPerson
          cargos={geridos}
          onAdded={(nome, access) => {
            setShown({ nome, access });
            void load();
          }}
        />
        {shown && <AccessCard nome={shown.nome} access={shown.access} onClose={() => setShown(null)} />}
      </Section>
      <Section title="Pessoas">
        {!team ? (
          <Loader2Icon className="text-muted-foreground animate-spin" />
        ) : (
          <ul className="divide-y rounded-md border">
            {team.map((m) => (
              <li
                key={m.id}
                className={cn('flex items-center gap-3 px-3 py-2 text-sm', !m.ativo && 'opacity-60')}
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {m.nome}{' '}
                    {m.id === me.id && <span className="text-muted-foreground font-normal">(você)</span>}
                  </p>
                  <p className="text-muted-foreground truncate text-xs">
                    <span className="font-mono">{m.usuario}</span> · {CARGO[m.cargo]} · {status(m)}
                  </p>
                </div>
                {m.id !== me.id && geridos.includes(m.cargo) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Ações para ${m.nome}`}>
                        <MoreHorizontalIcon />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {m.ativo && (
                        <DropdownMenuItem
                          onSelect={() =>
                            void act(async () => {
                              const access = await authApi.resetPassword(m.id);
                              setShown({ nome: m.nome, access });
                            })
                          }
                        >
                          <KeyRoundIcon /> Gerar nova senha
                        </DropdownMenuItem>
                      )}
                      {m.ativo && m.segundoFator && (
                        <DropdownMenuItem
                          onSelect={() =>
                            void act(
                              () => authApi.resetTwoFactor(m.id),
                              `Verificação em duas etapas de ${m.nome} desligada.`,
                            )
                          }
                        >
                          <ShieldOffIcon /> Desligar duas etapas (perdeu o celular)
                        </DropdownMenuItem>
                      )}
                      {m.ativo && mudaCargos && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
                            Mudar cargo
                          </DropdownMenuLabel>
                          {CARGOS.filter((c) => c !== m.cargo).map((c) => (
                            <DropdownMenuItem
                              key={c}
                              onSelect={() =>
                                void act(
                                  () => authApi.setRole(m.id, c),
                                  `${m.nome} agora é ${CARGO[c].toLowerCase()}.`,
                                )
                              }
                            >
                              <UserCogIcon /> {CARGO[c]}
                            </DropdownMenuItem>
                          ))}
                        </>
                      )}
                      {m.ativo && <DropdownMenuSeparator />}
                      <DropdownMenuItem
                        variant={m.ativo ? 'destructive' : undefined}
                        onSelect={() =>
                          void act(
                            () => authApi.setActive(m.id, !m.ativo),
                            m.ativo
                              ? `${m.nome} desativado. O acesso foi encerrado na hora.`
                              : `${m.nome} reativado.`,
                          )
                        }
                      >
                        {m.ativo ? <UserXIcon /> : <UserCheckIcon />} {m.ativo ? 'Desativar' : 'Reativar'}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
