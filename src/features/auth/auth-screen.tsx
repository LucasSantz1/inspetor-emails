/**
 * Telas de entrada, simples como um webmail: usuário e senha (e o código do celular, só para
 * quem ligou a verificação em duas etapas). Também: primeiro acesso da instalação, criação da
 * senha pessoal (quem entrou com a senha temporária) e "dados de outra pessoa neste navegador".
 */
import { useState } from 'react';
import {
  ArrowLeftIcon,
  EyeIcon,
  EyeOffIcon,
  KeyRoundIcon,
  Loader2Icon,
  LogInIcon,
  ShieldCheckIcon,
  SmartphoneIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { BrandMark } from '@/features/theme/brand-mark';
import { authApi, AuthApiError, suggestUsername } from '@/services/auth/auth-api';
import { passwordProblem } from '@/shared/password-policy';
import { useAuthStore } from '@/state/auth-store';
import { useSecurityStore } from '@/state/security-store';

function Frame({
  title,
  subtitle,
  icon,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <main className="bg-muted/40 flex min-h-svh items-center justify-center p-4">
      <div className="bg-card w-full max-w-sm space-y-5 rounded-xl border p-6 shadow-sm">
        <BrandMark />
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 text-lg font-semibold">
            {icon} {title}
          </h1>
          {subtitle && <p className="text-muted-foreground text-sm">{subtitle}</p>}
        </div>
        {children}
      </div>
    </main>
  );
}

type FieldProps = React.ComponentProps<typeof Input> & { label: string; hint?: string | null };

function Field({ label, hint, id, ...rest }: FieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...rest} />
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  );
}

/** Campo de senha com "mostrar/ocultar", para conferir o que foi digitado. */
function PasswordField({ label, hint, id, ...rest }: Omit<FieldProps, 'type'>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input id={id} type={visible ? 'text' : 'password'} className="pr-10" {...rest} />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="absolute top-1/2 right-1 -translate-y-1/2"
          aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
          aria-pressed={visible}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? <EyeOffIcon /> : <EyeIcon />}
        </Button>
      </div>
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
  const [usuario, setUsuario] = useState('');
  const [senha, setSenha] = useState('');
  const [codigo, setCodigo] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const { busy, error, setError, run } = useSubmit();

  const submit = () =>
    run(async () => {
      try {
        await authApi.login({ usuario, senha, codigo: needsCode ? codigo : undefined });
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
    <Frame
      title={needsCode ? 'Código de verificação' : 'Entrar'}
      icon={needsCode ? <SmartphoneIcon className="size-5" aria-hidden /> : undefined}
      subtitle={
        needsCode
          ? 'Abra o aplicativo autenticador no celular e digite os 6 números.'
          : expired
            ? 'Sua sessão terminou. Entre de novo para continuar.'
            : undefined
      }
    >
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
              id="login-usuario"
              label="Usuário"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={usuario}
              onChange={(e) => setUsuario(e.target.value)}
              required
              autoFocus
            />
            <PasswordField
              id="login-senha"
              label="Senha"
              autoComplete="current-password"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              required
            />
          </>
        ) : (
          <Field
            id="login-codigo"
            label="Código"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            hint="Sem o celular? Use um dos códigos de recuperação que você guardou."
            required
            autoFocus
          />
        )}
        <ErrorLine text={error} />
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? <Loader2Icon className="animate-spin" /> : <LogInIcon />}{' '}
          {needsCode ? 'Confirmar' : 'Entrar'}
        </Button>
        {needsCode && (
          <Button
            type="button"
            variant="ghost"
            className="w-full"
            onClick={() => {
              setNeedsCode(false);
              setCodigo('');
              setSenha('');
              setError(null);
            }}
          >
            <ArrowLeftIcon /> Voltar
          </Button>
        )}
      </form>
      {!needsCode && (
        <p className="text-muted-foreground text-xs">
          Esqueceu a senha ou ainda não tem acesso? Fale com o administrador da sua empresa.
        </p>
      )}
    </Frame>
  );
}

function NewPasswordFields({
  senha,
  setSenha,
  confirma,
  setConfirma,
  context,
  label = 'Senha',
}: {
  senha: string;
  setSenha(v: string): void;
  confirma: string;
  setConfirma(v: string): void;
  context: { email?: string; name?: string; user?: string };
  label?: string;
}) {
  const problem = senha ? passwordProblem(senha, context) : null;
  return (
    <>
      <PasswordField
        id="nova-senha"
        label={label}
        autoComplete="new-password"
        value={senha}
        onChange={(e) => setSenha(e.target.value)}
        hint={problem ?? 'Pelo menos 12 caracteres. Dica: três ou quatro palavras que só você junta.'}
        required
      />
      <PasswordField
        id="confirma-senha"
        label="Repita a senha"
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
  const [usuario, setUsuario] = useState('');
  const [usuarioEditado, setUsuarioEditado] = useState(false);
  const [senha, setSenha] = useState('');
  const [confirma, setConfirma] = useState('');
  const [codigo, setCodigo] = useState('');
  const { busy, error, run } = useSubmit();
  const valid = !passwordProblem(senha, { user: usuario, name: nome }) && senha === confirma;

  return (
    <Frame
      title="Configurar o Inspetor"
      icon={<ShieldCheckIcon className="size-5" aria-hidden />}
      subtitle="Só na primeira vez: crie o administrador. Depois ele cadastra o resto da equipe."
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid)
            void run(async () => {
              await authApi.setup({ empresa, nome, usuario, senha, codigo });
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
          onChange={(e) => {
            setNome(e.target.value);
            if (!usuarioEditado) setUsuario(suggestUsername(e.target.value));
          }}
          required
        />
        <Field
          id="setup-usuario"
          label="Seu usuário"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={usuario}
          onChange={(e) => {
            setUsuarioEditado(true);
            setUsuario(e.target.value.toLowerCase());
          }}
          hint="É o que você digita para entrar. Sem espaço nem acento."
          required
        />
        <NewPasswordFields
          senha={senha}
          setSenha={setSenha}
          confirma={confirma}
          setConfirma={setConfirma}
          context={{ user: usuario, name: nome }}
        />
        <PasswordField
          id="setup-codigo"
          label="Código da instalação"
          value={codigo}
          onChange={(e) => setCodigo(e.target.value)}
          hint="Está no arquivo .env do servidor (APP_ACCESS_CODE). Prova que é você quem instalou."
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

/** Entrou com a senha temporária: cria a própria antes de usar o app. */
export function FirstPasswordScreen() {
  const user = useAuthStore((s) => s.user)!;
  const refresh = useAuthStore((s) => s.refresh);
  const logout = useAuthStore((s) => s.logout);
  const [senha, setSenha] = useState('');
  const [confirma, setConfirma] = useState('');
  const { busy, error, run } = useSubmit();
  const context = { user: user.usuario, name: user.nome, email: user.email ?? undefined };
  const valid = !passwordProblem(senha, context) && senha === confirma;
  return (
    <Frame
      title={`Olá, ${user.nome.split(/\s+/)[0]}!`}
      icon={<KeyRoundIcon className="size-5" aria-hidden />}
      subtitle="Você entrou com uma senha temporária. Crie agora a sua senha; só você vai saber."
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid)
            void run(async () => {
              await authApi.firstPassword(senha);
              await refresh();
            });
        }}
      >
        <NewPasswordFields
          senha={senha}
          setSenha={setSenha}
          confirma={confirma}
          setConfirma={setConfirma}
          context={context}
          label="Nova senha"
        />
        <ErrorLine text={error} />
        <Button type="submit" className="w-full" disabled={busy || !valid}>
          {busy ? <Loader2Icon className="animate-spin" /> : <KeyRoundIcon />} Salvar e continuar
        </Button>
        <Button type="button" variant="ghost" className="w-full" onClick={() => void logout()}>
          Sair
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
  return needsSetup ? <SetupForm /> : <LoginForm />;
}
