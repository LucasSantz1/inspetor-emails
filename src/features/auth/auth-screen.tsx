/**
 * Telas de entrada do login da equipe (PLT-05, PLT-06): primeiro acesso, entrar (com segundo
 * fator quando ativo), aceitar convite e "dados de outra pessoa neste navegador".
 */
import { useEffect, useState } from 'react';
import {
  KeyRoundIcon,
  Loader2Icon,
  LogInIcon,
  ShieldCheckIcon,
  TriangleAlertIcon,
  UserPlusIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { BrandMark } from '@/features/theme/brand-mark';
import { authApi, AuthApiError, type Cargo } from '@/services/auth/auth-api';
import { passwordProblem } from '@/shared/password-policy';
import { useAuthStore } from '@/state/auth-store';
import { useSecurityStore } from '@/state/security-store';

const CARGO_LABEL: Record<Cargo, string> = {
  admin: 'administrador',
  gestor: 'gestor',
  corretor: 'corretor',
  auditor: 'auditor',
};

function Frame({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <main className="bg-muted/40 flex min-h-svh items-center justify-center p-4">
      <div className="bg-card w-full max-w-sm space-y-5 rounded-xl border p-6 shadow-sm">
        <BrandMark />
        <h1 className="flex items-center gap-2 text-lg font-semibold">
          {icon} {title}
        </h1>
        {children}
      </div>
    </main>
  );
}

function Field(props: React.ComponentProps<typeof Input> & { label: string; hint?: string | null }) {
  const { label, hint, id, ...rest } = props;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...rest} />
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  );
}

function ErrorLine({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p role="alert" className="risk-golpe flex items-start gap-2 text-sm text-(--ci)">
      <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden /> {text}
    </p>
  );
}

const describe = (e: unknown) =>
  e instanceof AuthApiError ? e.message : 'Não foi possível completar. Tente de novo.';

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

function LoginForm() {
  const refresh = useAuthStore((s) => s.refresh);
  const expired = useAuthStore((s) => s.expired);
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [codigo, setCodigo] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const { busy, error, setError, run } = useSubmit();

  const submit = () =>
    run(async () => {
      try {
        await authApi.login({ email, senha, codigo: needsCode ? codigo : undefined });
        await refresh();
      } catch (e) {
        if (e instanceof AuthApiError && (e.code as string) === 'SEGUNDO_FATOR' && !needsCode) {
          setNeedsCode(true);
          setError(null);
          return;
        }
        setCodigo('');
        throw e;
      }
    });

  return (
    <Frame title="Entrar" icon={<LogInIcon className="size-5" aria-hidden />}>
      {expired && (
        <p className="text-muted-foreground text-sm">Sua sessão terminou. Entre de novo para continuar.</p>
      )}
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {!needsCode ? (
          <>
            <Field
              id="login-email"
              label="E-mail"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
            />
            <Field
              id="login-senha"
              label="Senha"
              type="password"
              autoComplete="current-password"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              required
            />
          </>
        ) : (
          <Field
            id="login-codigo"
            label="Código do aplicativo autenticador"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            hint="Os 6 números do aplicativo (Google ou Microsoft Authenticator, Authy…). Sem o celular, use um código de recuperação."
            required
            autoFocus
          />
        )}
        <ErrorLine text={error} />
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? <Loader2Icon className="animate-spin" /> : <LogInIcon />}{' '}
          {needsCode ? 'Confirmar' : 'Entrar'}
        </Button>
      </form>
      <p className="text-muted-foreground text-xs">
        Esqueceu a senha? Peça ao administrador da sua empresa um novo convite.
      </p>
    </Frame>
  );
}

function PasswordFields({
  senha,
  setSenha,
  confirma,
  setConfirma,
  context,
}: {
  senha: string;
  setSenha(v: string): void;
  confirma: string;
  setConfirma(v: string): void;
  context: { email?: string; name?: string };
}) {
  const problem = senha ? passwordProblem(senha, context) : null;
  return (
    <>
      <Field
        id="nova-senha"
        label="Senha"
        type="password"
        autoComplete="new-password"
        value={senha}
        onChange={(e) => setSenha(e.target.value)}
        hint={problem ?? 'Pelo menos 12 caracteres. Dica: três ou quatro palavras que só você junta.'}
        required
      />
      <Field
        id="confirma-senha"
        label="Repita a senha"
        type="password"
        autoComplete="new-password"
        value={confirma}
        onChange={(e) => setConfirma(e.target.value)}
        hint={confirma && confirma !== senha ? 'As senhas não são iguais.' : null}
        required
      />
    </>
  );
}

function SetupForm() {
  const refresh = useAuthStore((s) => s.refresh);
  const [empresa, setEmpresa] = useState('');
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [confirma, setConfirma] = useState('');
  const [codigo, setCodigo] = useState('');
  const { busy, error, run } = useSubmit();
  const valid = !passwordProblem(senha, { email, name: nome }) && senha === confirma;

  return (
    <Frame title="Primeiro acesso" icon={<ShieldCheckIcon className="size-5" aria-hidden />}>
      <p className="text-muted-foreground text-sm">
        Crie o administrador da empresa. Depois, convide a equipe pelo menu "Equipe".
      </p>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid)
            void run(async () => {
              await authApi.setup({ empresa, nome, email, senha, codigo });
              await refresh();
            });
        }}
      >
        <Field
          id="setup-empresa"
          label="Nome da empresa"
          value={empresa}
          onChange={(e) => setEmpresa(e.target.value)}
          required
          autoFocus
        />
        <Field
          id="setup-nome"
          label="Seu nome"
          autoComplete="name"
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          required
        />
        <Field
          id="setup-email"
          label="Seu e-mail"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <PasswordFields
          senha={senha}
          setSenha={setSenha}
          confirma={confirma}
          setConfirma={setConfirma}
          context={{ email, name: nome }}
        />
        <Field
          id="setup-codigo"
          label="Código de acesso da instalação"
          type="password"
          value={codigo}
          onChange={(e) => setCodigo(e.target.value)}
          hint="O APP_ACCESS_CODE do arquivo .env do servidor. Só quem instalou sabe."
          required
        />
        <ErrorLine text={error} />
        <Button type="submit" className="w-full" disabled={busy || !valid}>
          {busy ? <Loader2Icon className="animate-spin" /> : <ShieldCheckIcon />} Criar administrador
        </Button>
      </form>
    </Frame>
  );
}

function InviteForm({ token }: { token: string }) {
  const refresh = useAuthStore((s) => s.refresh);
  const clearInvite = useAuthStore((s) => s.clearInvite);
  const [info, setInfo] = useState<Awaited<ReturnType<typeof authApi.inviteInfo>> | null | 'erro'>(null);
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [confirma, setConfirma] = useState('');
  const { busy, error, run } = useSubmit();

  useEffect(() => {
    authApi
      .inviteInfo(token)
      .then((i) => {
        setInfo(i);
        if (i.email) setEmail(i.email);
      })
      .catch(() => setInfo('erro'));
  }, [token]);

  if (info === null)
    return (
      <Frame title="Convite" icon={<UserPlusIcon className="size-5" aria-hidden />}>
        <Loader2Icon className="text-muted-foreground mx-auto animate-spin" />
      </Frame>
    );
  if (info === 'erro')
    return (
      <Frame title="Convite inválido" icon={<UserPlusIcon className="size-5" aria-hidden />}>
        <p className="text-muted-foreground text-sm">
          Este convite foi usado, cancelado ou venceu. Peça um novo ao administrador da sua empresa.
        </p>
        <Button variant="outline" className="w-full" onClick={clearInvite}>
          Ir para a tela de entrada
        </Button>
      </Frame>
    );

  const valid = !passwordProblem(senha, { email, name: nome }) && senha === confirma;
  return (
    <Frame title={`Entrar na equipe ${info.empresa}`} icon={<UserPlusIcon className="size-5" aria-hidden />}>
      <p className="text-muted-foreground text-sm">
        Você foi convidado como {CARGO_LABEL[info.cargo]}. O convite vale até{' '}
        {new Date(info.expiraEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.
      </p>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid)
            void run(async () => {
              await authApi.acceptInvite({ token, nome, email, senha });
              clearInvite();
              await refresh();
            });
        }}
      >
        <Field
          id="convite-nome"
          label="Seu nome"
          autoComplete="name"
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          required
          autoFocus
        />
        <Field
          id="convite-email"
          label="Seu e-mail"
          type="email"
          autoComplete="username"
          value={email}
          readOnly={!!info.email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <PasswordFields
          senha={senha}
          setSenha={setSenha}
          confirma={confirma}
          setConfirma={setConfirma}
          context={{ email, name: nome }}
        />
        <ErrorLine text={error} />
        <Button type="submit" className="w-full" disabled={busy || !valid}>
          {busy ? <Loader2Icon className="animate-spin" /> : <UserPlusIcon />} Criar meu acesso
        </Button>
      </form>
    </Frame>
  );
}

/** Este navegador tem dados de outra pessoa: só segue depois de apagá-los. */
export function OtherUserScreen() {
  const otherUser = useAuthStore((s) => s.otherUser);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const acceptLocalData = useAuthStore((s) => s.acceptLocalData);
  const wipeAll = useSecurityStore((s) => s.wipeAll);
  const [busy, setBusy] = useState(false);
  return (
    <Frame title="Dados de outra pessoa" icon={<KeyRoundIcon className="size-5" aria-hidden />}>
      <p className="text-sm">
        Este navegador guarda e-mails e contas de <strong>{otherUser?.nome}</strong>. Para entrar como{' '}
        <strong>{user?.nome}</strong>, eles serão apagados deste navegador. Os e-mails continuam no servidor
        de e-mail; nada é apagado lá.
      </p>
      <div className="flex flex-col gap-2">
        <Button
          variant="destructive"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            acceptLocalData();
            await wipeAll();
          }}
        >
          Apagar e entrar
        </Button>
        <Button variant="outline" onClick={() => void logout()}>
          Sair
        </Button>
      </div>
    </Frame>
  );
}

export function AuthScreen() {
  const needsSetup = useAuthStore((s) => s.needsSetup);
  const inviteToken = useAuthStore((s) => s.inviteToken);
  if (inviteToken) return <InviteForm token={inviteToken} />;
  return needsSetup ? <SetupForm /> : <LoginForm />;
}
