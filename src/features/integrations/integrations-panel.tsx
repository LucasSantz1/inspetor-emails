import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  ArrowLeftIcon,
  Building2Icon,
  CheckCircle2Icon,
  LockIcon,
  ExternalLinkIcon,
  Loader2Icon,
  PlugIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  CAPABILITY_LABELS,
  CATEGORY_LABELS,
  CRM_PROVIDERS,
  STATUS_LABELS,
  findProvider,
  isConnectable,
  type CrmCategory,
  type CrmField,
  type CrmProviderInfo,
} from '@/shared/crm-providers';
import type { Integration } from '@/storage';
import { ImobiBrasilToken } from './imobibrasil-token';
import { useCanManageCrm, useCompanyCrm, useIntegrationsStore } from '@/state/integrations-store';

const CATEGORY_ORDER: CrmCategory[] = ['imobiliario', 'geral', 'universal'];

function StatusBadge({ provider }: { provider: CrmProviderInfo }) {
  return (
    <Badge
      variant={provider.status === 'disponivel' ? 'secondary' : 'outline'}
      className={cn(provider.status === 'planejado' && 'text-muted-foreground')}
    >
      {STATUS_LABELS[provider.status]}
    </Badge>
  );
}

function Capabilities({ provider }: { provider: CrmProviderInfo }) {
  return (
    <span className="text-muted-foreground text-xs">
      {provider.capabilities.map((c) => CAPABILITY_LABELS[c]).join(' · ')}
    </span>
  );
}

/* ---------------- lista à esquerda ---------------- */

function Sidebar({ query, setQuery }: { query: string; setQuery(q: string): void }) {
  const { integrations, selection, select } = useIntegrationsStore();
  const company = useCompanyCrm();
  const manage = useCanManageCrm();
  const q = query.trim().toLowerCase();
  const catalog = CRM_PROVIDERS.filter((p) => !q || `${p.name} ${p.summary}`.toLowerCase().includes(q));
  return (
    <div className="flex min-h-0 flex-col gap-3">
      {integrations.length > 0 && (
        <section aria-label="Integrações conectadas">
          <h3 className="text-muted-foreground mb-1.5 text-xs font-medium tracking-wide uppercase">
            Conectadas
          </h3>
          <ul className="space-y-1">
            {integrations.map((i) => {
              const p = findProvider(i.provider);
              const active = selection?.kind === 'edit' && selection.id === i.id;
              return (
                <li key={i.id}>
                  <button
                    type="button"
                    onClick={() => select({ kind: 'edit', id: i.id })}
                    className={cn(
                      'hover:bg-muted flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm',
                      active ? 'border-primary bg-muted' : 'border-transparent',
                    )}
                  >
                    <CheckCircle2Icon
                      className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{i.label}</span>
                      {p && <Capabilities provider={p} />}
                    </span>
                    {company && (
                      <Badge variant="outline" className="shrink-0 text-[10px]">
                        {i.company ? 'Empresa' : 'Só aqui'}
                      </Badge>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {company && !manage && (
        <p className="text-muted-foreground flex gap-2 rounded-md border border-dashed p-3 text-xs">
          <Building2Icon className="mt-0.5 size-3.5 shrink-0" aria-hidden />O CRM da empresa é configurado
          pelo administrador ou gestor, e você usa sem precisar de chave. Se quiser, conecte outro só para
          você, neste navegador.
        </p>
      )}
      <section aria-label="Adicionar integração" className="min-h-0">
        <h3 className="text-muted-foreground mb-1.5 text-xs font-medium tracking-wide uppercase">
          Adicionar
        </h3>
        <div className="relative mb-2">
          <SearchIcon className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Procurar CRM"
            aria-label="Procurar CRM"
            className="h-8 pl-8"
          />
        </div>
        {CATEGORY_ORDER.map((cat) => {
          const items = catalog.filter((p) => p.category === cat);
          if (!items.length) return null;
          return (
            <div key={cat} className="mb-3">
              <p className="text-muted-foreground/80 px-1 pb-1 text-[11px] font-medium">
                {CATEGORY_LABELS[cat]}
              </p>
              <ul className="space-y-1">
                {items.map((p) => {
                  const active = selection?.kind === 'new' && selection.provider === p.id;
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => select({ kind: 'new', provider: p.id })}
                        className={cn(
                          'hover:bg-muted flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm',
                          active ? 'border-primary bg-muted' : 'border-transparent',
                          !isConnectable(p) && 'opacity-70',
                        )}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{p.name}</span>
                          <Capabilities provider={p} />
                        </span>
                        <StatusBadge provider={p} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </section>
    </div>
  );
}

/* ---------------- formulário ---------------- */

function FieldInput({
  field,
  value,
  saved,
  onChange,
}: {
  field: CrmField;
  value: string;
  saved: boolean;
  onChange(v: string): void;
}) {
  const id = `crm-field-${field.key}`;
  const placeholder =
    field.kind === 'secret' && saved ? '•••••••• salvo — deixe vazio para manter' : field.placeholder;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>
        {field.label}
        {field.required && <span className="text-destructive"> *</span>}
      </Label>
      {field.kind === 'textarea' ? (
        <Textarea
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="font-mono text-xs"
          rows={3}
          spellCheck={false}
        />
      ) : (
        <Input
          id={id}
          type={field.kind === 'secret' ? 'password' : field.kind === 'url' ? 'url' : 'text'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={field.kind === 'secret' ? 'new-password' : 'off'}
          spellCheck={false}
        />
      )}
      {field.help && <p className="text-muted-foreground text-xs">{field.help}</p>}
    </div>
  );
}

type TestState =
  | { status: 'idle' }
  | { status: 'testing' }
  | { status: 'ok'; message: string }
  | { status: 'error'; message: string }
  /** Token gerado e salvo, mas o teste logo depois não passou: aviso, não erro. */
  | { status: 'warn'; message: string };

/** Para quem usa o CRM da empresa sem configurar (corretor, gestor, auditor). */
function ReadOnlyIntegration({
  provider,
  integration,
}: {
  provider: CrmProviderInfo;
  integration?: Integration;
}) {
  const { select } = useIntegrationsStore();
  return (
    <div className="space-y-4">
      <div>
        <h3 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
          {integration?.label ?? provider.name} <StatusBadge provider={provider} />
        </h3>
        <p className="text-muted-foreground text-sm">{provider.summary}</p>
      </div>
      <p className="bg-muted/60 flex gap-2 rounded-md px-3 py-2 text-sm">
        <LockIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
        Configurado pelo administrador ou gestor para a empresa toda. As chaves ficam cifradas no servidor;
        para mudar algo, fale com eles.
      </p>
      <p className="text-muted-foreground text-sm">
        Você pode: <Capabilities provider={provider} />.
      </p>
      <div className="flex gap-2">
        <Button type="button" variant="ghost" size="sm" className="md:hidden" onClick={() => select(null)}>
          <ArrowLeftIcon /> Voltar à lista
        </Button>
      </div>
    </div>
  );
}

function ProviderForm({ provider, integration }: { provider: CrmProviderInfo; integration?: Integration }) {
  const manage = useCanManageCrm();
  // Só o CRM da empresa fica só para consulta; o que a pessoa conecta para si, ela edita.
  if (integration?.company && !manage)
    return <ReadOnlyIntegration provider={provider} integration={integration} />;
  return <EditableProviderForm provider={provider} integration={integration} />;
}

function EditableProviderForm({
  provider,
  integration,
}: {
  provider: CrmProviderInfo;
  integration?: Integration;
}) {
  const { save, remove, test, select } = useIntegrationsStore();
  const manage = useCanManageCrm();
  // Vai para a empresa (servidor) ou fica neste navegador?
  const company = useCompanyCrm() && (integration ? !!integration.company : manage);
  const [label, setLabel] = useState(integration?.label ?? provider.name);
  const [values, setValues] = useState<Record<string, string>>(() => ({ ...(integration?.settings ?? {}) }));
  const [testState, setTestState] = useState<TestState>({ status: 'idle' });
  // Aviso deixado ao salvar um token gerado: a tela reabre como a integração salva e mostra aqui.
  const notice = useIntegrationsStore((s) => s.tokenNotice);
  useEffect(() => {
    if (!notice || notice.id !== integration?.id) return;
    setTestState({ status: 'warn', message: notice.message });
    useIntegrationsStore.setState({ tokenNotice: null });
  }, [notice, integration?.id]);
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  /** Segredos que a pessoa removeu na tela (ex.: o token da API). */
  const [clearedToken, setClearedToken] = useState(false);

  const basic = provider.fields.filter((f) => !f.advanced && !f.hidden);
  const advanced = provider.fields.filter((f) => f.advanced && !f.hidden);
  const advancedFilled = advanced.some((f) => values[f.key] || integration?.secretKeys.includes(f.key));

  const input = (patch: Record<string, string> = {}, clear: readonly string[] = []) => {
    const settings: Record<string, string> = {};
    const secrets: Record<string, string> = {};
    for (const f of provider.fields) {
      const v = patch[f.key] ?? values[f.key] ?? '';
      if (f.kind === 'secret') secrets[f.key] = v;
      else settings[f.key] = v;
    }
    const clearSecrets = [...(clearedToken && !patch.apiToken ? ['apiToken'] : []), ...clear];
    return { provider: provider.id, label, settings, secrets, clearSecrets };
  };

  const missing = provider.fields.filter(
    (f) =>
      f.required &&
      !(values[f.key]?.trim() || (f.kind === 'secret' && integration?.secretKeys.includes(f.key))),
  );

  /** Testa; devolve `null` se passou ou a mensagem do problema. */
  const runTest = async (
    patch: Record<string, string> = {},
    clear: readonly string[] = [],
  ): Promise<string | null> => {
    setTestState({ status: 'testing' });
    try {
      const r = await test(input(patch, clear), integration?.id);
      setTestState({ status: 'ok', message: r.message });
      return null;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setTestState({ status: 'error', message });
      return message;
    }
  };

  /**
   * Salva. Com `fromToken` (token recém-gerado pelo ImobiBrasil), salva sempre: o login acabou de
   * devolver o token, então ele vale; o resultado do teste aparece como aviso, sem perguntar nada.
   */
  const onSave = async (
    patch: Record<string, string> = {},
    opts: { fromToken?: boolean; clear?: readonly string[] } = {},
  ) => {
    setSaving(true);
    try {
      const problem =
        testState.status === 'ok' && !Object.keys(patch).length && !opts.clear?.length
          ? null
          : await runTest(patch, opts.clear);
      const passed = problem === null;
      if (!passed && !opts.fromToken && !window.confirm('O teste falhou. Salvar mesmo assim?')) return;
      let saved;
      try {
        saved = await save(input(patch, opts.clear), integration?.id);
      } catch (e) {
        // O token foi gerado; o que falhou foi guardar. Não é "erro ao gerar".
        if (!opts.fromToken) throw e;
        toast.error('O token foi gerado, mas não deu para salvar', {
          description: `${e instanceof Error ? e.message : String(e)} Clique em “Salvar” para tentar de novo.`,
        });
        return;
      }
      if (!passed) {
        const message = `Token gerado e salvo. O teste feito logo depois não passou: ${problem}`;
        setTestState({ status: 'warn', message });
        // Na primeira vez a tela reabre já como a integração salva: o aviso vai junto.
        if (!integration) useIntegrationsStore.setState({ tokenNotice: { id: saved.id, message } });
      }
      setClearedToken(false);
      // Limpa os segredos digitados: a partir daqui ficam só cifrados (no navegador ou no servidor).
      setValues((v) =>
        Object.fromEntries(
          Object.entries(v).filter(([k]) => provider.fields.find((f) => f.key === k)?.kind !== 'secret'),
        ),
      );
      if (passed)
        toast.success(`${saved.label} conectado`, {
          description: 'Abra um e-mail para ver o cliente e buscar imóveis.',
        });
      else
        toast.warning('Token gerado e salvo', {
          description: 'O teste de conexão não passou agora (veja a mensagem na tela). O token foi guardado.',
        });
    } finally {
      setSaving(false);
    }
  };

  const setValue = (key: string, v: string) => {
    setValues((prev) => ({ ...prev, [key]: v }));
    setTestState({ status: 'idle' });
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave();
      }}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
            {provider.name} <StatusBadge provider={provider} />
          </h3>
          <p className="text-muted-foreground text-sm">{provider.summary}</p>
        </div>
        {provider.website && (
          <Button asChild variant="ghost" size="sm">
            <a href={provider.website} target="_blank" rel="noreferrer">
              Site <ExternalLinkIcon />
            </a>
          </Button>
        )}
      </div>

      {provider.status === 'beta' && (
        <p className="bg-muted/60 rounded-md px-3 py-2 text-xs">
          <strong>Beta:</strong> feito pela documentação pública do fornecedor e testado com um servidor
          simulado. Use “Testar conexão” — se algo não bater com a sua conta, a mensagem diz o que o CRM
          respondeu.
        </p>
      )}

      {provider.howTo.length > 0 && (
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          {provider.howTo.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}

      {provider.note && (
        <p className="risk-atencao flex gap-2 rounded-md border border-(--c)/40 bg-(--cs) px-3 py-2 text-xs">
          <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0 text-(--ci)" aria-hidden />
          {provider.note}
        </p>
      )}

      {!isConnectable(provider) ? (
        <p className="text-muted-foreground rounded-md border border-dashed p-4 text-sm">
          Esta integração ainda não conecta. Ela está no plano do projeto — e, por ser código aberto, qualquer
          pessoa pode contribuir com o conector (veja docs/integracoes-crm.md).
        </p>
      ) : (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="crm-label">Nome nesta tela</Label>
            <Input id="crm-label" value={label} onChange={(e) => setLabel(e.target.value)} />
          </div>
          {provider.id === 'imobibrasil' && (
            <ImobiBrasilToken
              integration={integration}
              values={values}
              setValue={setValue}
              cleared={clearedToken}
              setCleared={setClearedToken}
              onGenerated={(patch, clear) => onSave(patch, { fromToken: true, clear })}
              onSaveOption={(patch, clear) => onSave(patch, { clear })}
            />
          )}
          {basic.map((f) => (
            <FieldInput
              key={f.key}
              field={f}
              value={values[f.key] ?? ''}
              saved={!!integration?.secretKeys.includes(f.key)}
              onChange={(v) => setValue(f.key, v)}
            />
          ))}
          {advanced.length > 0 && (
            <details className="rounded-md border px-3 py-2" open={advancedFilled}>
              <summary className="cursor-pointer text-sm font-medium">Opções avançadas</summary>
              <div className="space-y-4 pt-3">
                {advanced.map((f) => (
                  <FieldInput
                    key={f.key}
                    field={f}
                    value={values[f.key] ?? ''}
                    saved={!!integration?.secretKeys.includes(f.key)}
                    onChange={(v) => setValue(f.key, v)}
                  />
                ))}
              </div>
            </details>
          )}

          {testState.status === 'ok' && (
            <p
              role="status"
              className="risk-ok flex items-center gap-2 rounded-md bg-(--cs) px-3 py-2 text-sm"
            >
              <CheckCircle2Icon className="size-4 text-(--ci)" /> {testState.message}
            </p>
          )}
          {testState.status === 'warn' && (
            <p
              role="status"
              className="risk-atencao flex items-start gap-2 rounded-md bg-(--cs) px-3 py-2 text-sm"
            >
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-(--ci)" /> {testState.message}
            </p>
          )}
          {testState.status === 'error' && (
            <p
              role="alert"
              className="risk-golpe flex items-start gap-2 rounded-md bg-(--cs) px-3 py-2 text-sm"
            >
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-(--ci)" /> {testState.message}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t pt-4">
            {integration &&
              (confirmRemove ? (
                <>
                  <span className="text-sm">Remover esta integração?</span>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() =>
                      void remove(integration.id).then(() => toast.success(`${integration.label} removido`))
                    }
                  >
                    Remover
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmRemove(false)}>
                    Cancelar
                  </Button>
                </>
              ) : (
                <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmRemove(true)}>
                  <Trash2Icon /> Remover
                </Button>
              ))}
            <div className="ml-auto flex gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={missing.length > 0 || testState.status === 'testing'}
                onClick={() => void runTest()}
              >
                {testState.status === 'testing' && <Loader2Icon className="animate-spin" />} Testar conexão
              </Button>
              <Button type="submit" disabled={missing.length > 0 || saving}>
                {saving && <Loader2Icon className="animate-spin" />} Salvar
              </Button>
            </div>
          </div>
          {missing.length > 0 && (
            <p className="text-muted-foreground text-right text-xs">
              Falta preencher: {missing.map((f) => f.label).join(', ')}.
            </p>
          )}
          <p className="text-muted-foreground text-xs">
            {company
              ? 'Vale para a empresa toda: a equipe usa sem ver as chaves. Elas ficam cifradas no servidor (cifra de envelope) e nunca voltam para o navegador de quem usa. Use chaves só de leitura sempre que o CRM permitir.'
              : 'Fica só neste navegador: as chaves ficam cifradas aqui e vão para o servidor do app apenas na hora da busca — nada é gravado no servidor. Use chaves só de leitura sempre que o CRM permitir.'}
          </p>
        </>
      )}
      <Button type="button" variant="ghost" size="sm" className="md:hidden" onClick={() => select(null)}>
        <ArrowLeftIcon /> Voltar à lista
      </Button>
    </form>
  );
}

function EmptyState() {
  const openNew = useIntegrationsStore((s) => s.select);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <PlugIcon className="text-muted-foreground size-8" />
      <div>
        <p className="font-medium">Ligue o e-mail ao seu CRM</p>
        <p className="text-muted-foreground mx-auto max-w-sm text-sm">
          Veja quem é o cliente ao abrir um e-mail e responda com os dados do imóvel sem sair daqui — sem
          abrir o CRM para procurar.
        </p>
      </div>
      <Button variant="outline" onClick={() => openNew({ kind: 'new', provider: 'feed-xml' })}>
        <PlusIcon /> Começar pelo XML de imóveis
      </Button>
    </div>
  );
}

/** Integrações: catálogo de CRMs, configuração e teste de cada conexão. */
export function IntegrationsPanel() {
  const { selection, integrations } = useIntegrationsStore();
  const [query, setQuery] = useState('');

  const current = useMemo(() => {
    if (!selection) return null;
    if (selection.kind === 'edit') {
      const integration = integrations.find((i) => i.id === selection.id);
      const provider = integration && findProvider(integration.provider);
      return integration && provider ? { provider, integration } : null;
    }
    const provider = findProvider(selection.provider);
    return provider ? { provider, integration: undefined } : null;
  }, [selection, integrations]);

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[16rem_1fr]">
      <div className={cn('min-w-0', current && 'max-lg:hidden')}>
        <Sidebar query={query} setQuery={setQuery} />
      </div>
      <div className={cn('min-w-0 lg:border-l lg:pl-5', !current && 'max-lg:hidden')}>
        {current ? (
          <ProviderForm
            key={current.integration?.id ?? current.provider.id}
            provider={current.provider}
            integration={current.integration}
          />
        ) : (
          <EmptyState />
        )}
      </div>
    </div>
  );
}
