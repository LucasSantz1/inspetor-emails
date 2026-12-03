/**
 * Token da API do ImobiBrasil: gerar com o login e a senha do acesso administrador do CRM,
 * ver, copiar, renovar e remover. A senha vai só no pedido de login; só fica guardada (cifrada,
 * como os outros segredos) se a pessoa marcar "Renovar sozinho". Gerado o token, ele é salvo mesmo
 * que o teste logo depois falhe: o resultado do teste vira aviso, não erro.
 */
import { useState } from 'react';
import {
  CheckCircle2Icon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  KeyRoundIcon,
  Loader2Icon,
  Trash2Icon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { copyToClipboard } from '@/lib/clipboard';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import { jwtExpiry } from '@/shared/jwt';
import type { Integration } from '@/storage';
import { useIntegrationsStore } from '@/state/integrations-store';

const fmt = (t: number) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
/** Os dois servidores do ImobiBrasil: cada conta fica num deles. */
const IMOBIBRASIL_SERVERS = {
  '1': 'https://api1.imobibrasil.app/v1/app/',
  '2': 'https://api2.imobibrasil.app/v1/app/',
} as const;
type Server = keyof typeof IMOBIBRASIL_SERVERS;

const mask = (token: string) => (token.length > 16 ? `${token.slice(0, 8)}…${token.slice(-6)}` : '••••••••');

export function ImobiBrasilToken({
  integration,
  values,
  setValue,
  cleared,
  setCleared,
  onGenerated,
  onSaveOption,
}: {
  integration?: Integration;
  values: Record<string, string>;
  setValue(key: string, value: string): void;
  cleared: boolean;
  setCleared(cleared: boolean): void;
  /** Depois de gerar: testa e salva (ativa) a integração com o token novo, mesmo se o teste falhar. */
  onGenerated(patch: Record<string, string>, clear?: readonly string[]): Promise<void>;
  /** Salva só uma opção (ex.: parar de renovar sozinho, apagando a senha guardada). */
  onSaveOption(patch: Record<string, string>, clear?: readonly string[]): Promise<void>;
}) {
  const { imobibrasilToken, revealSecret } = useIntegrationsStore();
  const [senha, setSenha] = useState('');
  const passwordSaved = !!integration?.secretKeys.includes('apiPassword');
  const [autoRenew, setAutoRenew] = useState(passwordSaved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShownState] = useState<string | null>(() => useIntegrationsStore.getState().freshToken);
  const setShown = (token: string | null) => {
    setShownState(token);
    if (!token) useIntegrationsStore.setState({ freshToken: null });
  };

  const server: Server = values.apiServer === '1' ? '1' : '2';
  const fresh = values.apiToken?.trim() || null;
  const saved = !cleared && !!integration?.secretKeys.includes('apiToken');
  const has = !!fresh || saved;
  const now = useNow();
  const exp = values.apiTokenExp ? Number(values.apiTokenExp) : fresh ? jwtExpiry(fresh) : null;
  const expired = exp !== null && exp <= now;

  const generate = async () => {
    if (!values.apiLogin?.trim() || !senha) return;
    setBusy(true);
    setError(null);
    let r;
    try {
      r = await imobibrasilToken(values.apiLogin.trim(), senha);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
      return;
    }
    // Daqui em diante o token existe: qualquer problema é ao salvar ou testar, e aparece como aviso.
    const password = senha;
    setSenha('');
    setValue('apiToken', r.token);
    setValue('apiTokenExp', r.expiresAt ? String(r.expiresAt) : '');
    setCleared(false);
    setShown(r.token);
    try {
      await onGenerated(
        {
          apiToken: r.token,
          apiTokenExp: r.expiresAt ? String(r.expiresAt) : '',
          apiServer: server,
          ...(autoRenew ? { apiPassword: password } : {}),
        },
        !autoRenew && passwordSaved ? ['apiPassword'] : [],
      );
    } finally {
      setBusy(false);
    }
  };

  const stopAutoRenew = async () => {
    setAutoRenew(false);
    if (passwordSaved) await onSaveOption({}, ['apiPassword']).catch(() => undefined);
  };

  const reveal = async () => {
    if (shown) return setShown(null);
    setShown(fresh ?? (integration ? await revealSecret(integration.id, 'apiToken') : null));
  };

  const copy = async () => {
    const token = shown ?? fresh ?? (integration ? await revealSecret(integration.id, 'apiToken') : null);
    if (token) await copyToClipboard(token, 'Token copiado');
  };

  return (
    <section className="space-y-3 rounded-md border p-3" aria-labelledby="imobibrasil-token-titulo">
      <div className="flex flex-wrap items-center gap-2">
        <h4 id="imobibrasil-token-titulo" className="flex items-center gap-2 text-sm font-semibold">
          <KeyRoundIcon className="size-4" aria-hidden /> Token da API
        </h4>
        {has && (
          <span
            className={cn(
              'rounded-full border px-2 py-0.5 text-xs font-medium',
              expired
                ? 'risk-golpe border-(--c)/40 bg-(--cs) text-(--ci)'
                : 'risk-ok border-(--c)/40 bg-(--cs) text-(--ci)',
            )}
          >
            {expired ? 'Vencido' : fresh && !saved ? 'Gerado' : 'Ativo'}
          </span>
        )}
      </div>

      {has && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <code
              className="bg-muted min-w-0 flex-1 rounded px-2 py-1.5 font-mono text-xs break-all"
              data-testid="imobibrasil-token"
            >
              {shown ??
                (fresh
                  ? mask(fresh)
                  : integration?.company
                    ? '•••••••• (cifrado no servidor)'
                    : '•••••••• (cifrado neste navegador)')}
            </code>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              onClick={reveal}
              aria-label={shown ? 'Ocultar token' : 'Mostrar token'}
            >
              {shown ? <EyeOffIcon /> : <EyeIcon />}
            </Button>
            <Button type="button" size="icon-sm" variant="ghost" onClick={copy} aria-label="Copiar token">
              <CopyIcon />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="Remover token"
              onClick={() => {
                setValue('apiToken', '');
                setValue('apiTokenExp', '');
                setShown(null);
                setCleared(true);
              }}
            >
              <Trash2Icon />
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">
            {exp ? `${expired ? 'Venceu em' : 'Vale até'} ${fmt(exp)}. ` : ''}
            Vai ao ImobiBrasil no cabeçalho <code>X-Authorization: Bearer …</code>, em{' '}
            <code>{IMOBIBRASIL_SERVERS[server].replace('https://', '')}</code>.
            {fresh && !saved && ' Clique em “Salvar” para guardar.'}
          </p>
        </div>
      )}

      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">Servidor da sua conta</legend>
        <div role="radiogroup" aria-label="Servidor da sua conta" className="flex flex-wrap gap-2">
          {(Object.keys(IMOBIBRASIL_SERVERS) as Server[]).map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={server === s}
              onClick={() => setValue('apiServer', s)}
              className={cn(
                'focus-visible:ring-ring rounded-md border px-3 py-1.5 text-left text-sm outline-none focus-visible:ring-2',
                server === s ? 'border-primary bg-primary/5 font-medium' : 'hover:bg-muted',
              )}
            >
              Servidor {s}
              <span className="text-muted-foreground block font-mono text-[11px] font-normal">
                {IMOBIBRASIL_SERVERS[s].replace('https://', '')}
              </span>
            </button>
          ))}
        </div>
        <p className="text-muted-foreground text-xs">
          Cada conta do ImobiBrasil fica num dos dois servidores. Se não souber qual é o seu, pergunte ao
          suporte ou teste: com o servidor errado, o teste avisa que o token foi recusado.
          {has && saved && ' Ao trocar, clique em “Salvar” para valer.'}
        </p>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="imobibrasil-login">Login do CRM</Label>
          <Input
            id="imobibrasil-login"
            value={values.apiLogin ?? ''}
            onChange={(e) => setValue('apiLogin', e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="imobibrasil-senha">Senha do CRM</Label>
          <Input
            id="imobibrasil-senha"
            type="password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            autoComplete="off"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void generate();
              }
            }}
          />
        </div>
        <Button
          type="button"
          onClick={() => void generate()}
          disabled={busy || !values.apiLogin?.trim() || !senha}
        >
          {busy ? <Loader2Icon className="animate-spin" /> : has ? <KeyRoundIcon /> : <CheckCircle2Icon />}{' '}
          {has ? 'Gerar novo token' : 'Gerar token'}
        </Button>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={autoRenew}
          onChange={(e) => (e.target.checked ? setAutoRenew(true) : void stopAutoRenew())}
        />
        <span>
          Renovar sozinho quando vencer
          <span className="text-muted-foreground block text-xs">
            {passwordSaved
              ? 'Senha do CRM guardada cifrada. Quando o ImobiBrasil recusar o token vencido, o app gera outro e continua. Desmarque para apagar a senha.'
              : 'Guarda a senha do CRM cifrada (como as outras chaves) para gerar um token novo quando o atual vencer, sem a API “cair”. Marque e gere o token.'}
          </span>
        </span>
      </label>
      {error && (
        <p role="alert" className="risk-golpe text-sm text-(--ci)">
          {error}
        </p>
      )}
      <p className="text-muted-foreground text-xs">
        Use o login e a senha do <strong>acesso administrador</strong> do CRM.{' '}
        {autoRenew
          ? 'Com “Renovar sozinho”, a senha fica guardada cifrada e só é usada para pedir um token novo ao ImobiBrasil.'
          : 'A senha vai só neste pedido ao ImobiBrasil e não fica salva em lugar nenhum.'}
      </p>
    </section>
  );
}
