/**
 * Token da API do ImobiBrasil: gerar com o login e a senha do acesso administrador do CRM,
 * ver, copiar, renovar e remover. A senha vai só no pedido de login e não é guardada; o token
 * fica cifrado neste navegador junto com os outros segredos da integração.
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
import { cn } from '@/lib/utils';
import { jwtExpiry } from '@/shared/jwt';
import type { Integration } from '@/storage';
import { useIntegrationsStore } from '@/state/integrations-store';

const fmt = (t: number) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const mask = (token: string) => (token.length > 16 ? `${token.slice(0, 8)}…${token.slice(-6)}` : '••••••••');

export function ImobiBrasilToken({
  integration,
  values,
  setValue,
  cleared,
  setCleared,
  onGenerated,
}: {
  integration?: Integration;
  values: Record<string, string>;
  setValue(key: string, value: string): void;
  cleared: boolean;
  setCleared(cleared: boolean): void;
  /** Depois de gerar: testa e salva (ativa) a integração com o token novo. */
  onGenerated(patch: Record<string, string>): Promise<void>;
}) {
  const { imobibrasilToken, revealSecret } = useIntegrationsStore();
  const [senha, setSenha] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShownState] = useState<string | null>(() => useIntegrationsStore.getState().freshToken);
  const setShown = (token: string | null) => {
    setShownState(token);
    if (!token) useIntegrationsStore.setState({ freshToken: null });
  };

  const fresh = values.apiToken?.trim() || null;
  const saved = !cleared && !!integration?.secretKeys.includes('apiToken');
  const has = !!fresh || saved;
  const exp = values.apiTokenExp ? Number(values.apiTokenExp) : fresh ? jwtExpiry(fresh) : null;
  const expired = exp !== null && exp <= Date.now();

  const generate = async () => {
    if (!values.apiLogin?.trim() || !senha) return;
    setBusy(true);
    setError(null);
    try {
      const r = await imobibrasilToken(values.apiLogin.trim(), senha);
      setSenha('');
      setValue('apiToken', r.token);
      setValue('apiTokenExp', r.expiresAt ? String(r.expiresAt) : '');
      setCleared(false);
      setShown(r.token);
      await onGenerated({ apiToken: r.token, apiTokenExp: r.expiresAt ? String(r.expiresAt) : '' });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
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
              {shown ?? (fresh ? mask(fresh) : '•••••••• (cifrado neste navegador)')}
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
            Vai ao ImobiBrasil no cabeçalho <code>X-Authorization: Bearer …</code>, em
            <code> api2.imobibrasil.app/v1/app/</code>.
            {fresh && !saved && ' Clique em “Salvar” para guardar.'}
          </p>
        </div>
      )}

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
      {error && (
        <p role="alert" className="risk-golpe text-sm text-(--ci)">
          {error}
        </p>
      )}
      <p className="text-muted-foreground text-xs">
        Use o login e a senha do <strong>acesso administrador</strong> do CRM. A senha vai só neste pedido ao
        ImobiBrasil e não fica salva em lugar nenhum.
      </p>
    </section>
  );
}
