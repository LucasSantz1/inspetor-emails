import { toast } from 'sonner';
import { create } from 'zustand';
import { useSettingsStore } from './settings-store';
import type { CrmConnection, CrmOperation, CrmRequest, CrmResponses } from '@/shared/crm-api';
import {
  findProvider,
  type CrmCapability,
  type CrmContact,
  type CrmProperty,
  type LeadInput,
  type PropertyQuery,
} from '@/shared/crm-providers';
import { callCrm, type RenewedToken } from '@/services/crm/crm-client';
import { MailApiError } from '@/services/mail/api-client';
import {
  integrationRepository,
  type Integration,
  type IntegrationInput,
  type IntegrationRepository,
} from '@/storage';
import { useAccountsStore } from './accounts-store';
import { canDo, useAuthStore } from './auth-store';
import { authApi, type StoredCrmIntegration } from '@/services/auth/auth-api';

/**
 * INT-05: com o login da equipe, o CRM é da empresa. Fica no servidor (chaves cifradas lá), o
 * administrador configura e a equipe toda usa. Sem login (código de acesso), vale o de antes: cada
 * navegador guarda as próprias integrações.
 */
export function companyMode(): boolean {
  const s = useAuthStore.getState();
  return s.mode === 'login' && !!s.user && !s.user.trocarSenha;
}

/** Quem pode adicionar, trocar chaves e remover integrações. Sem login, quem usa o navegador. */
export function canManageCrm(): boolean {
  return !companyMode() || canDo(useAuthStore.getState(), 'crm.integracoes');
}

/** Nas telas: o CRM é da empresa (login da equipe ligado)? */
export const useCompanyCrm = () => useAuthStore((s) => s.mode === 'login');
/** Nas telas: esta pessoa pode adicionar, trocar chaves e remover integrações? */
export const useCanManageCrm = () => useAuthStore((s) => s.mode !== 'login' || canDo(s, 'crm.integracoes'));

const fromServer = (s: StoredCrmIntegration): Integration => ({
  id: s.id,
  provider: s.provider,
  label: s.label,
  settings: s.settings,
  secret: null,
  secretKeys: s.secretKeys,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
  company: true,
});

const nonEmpty = (r: Readonly<Record<string, string>> = {}) =>
  Object.fromEntries(Object.entries(r).filter(([, v]) => v.trim()));

export interface SourceError {
  readonly integration: Integration;
  readonly message: string;
}

export interface ContactMatch {
  readonly integration: Integration;
  readonly contact: CrmContact;
}

export interface ContactLookup {
  readonly matches: ContactMatch[];
  readonly errors: SourceError[];
  /** Integrações consultadas (para dizer “não encontrado no Vista, HubSpot”). */
  readonly searched: Integration[];
}

export interface PropertyHit {
  readonly integration: Integration;
  readonly property: CrmProperty;
}

export interface PropertyLookup {
  readonly hits: PropertyHit[];
  readonly total: number;
  readonly errors: SourceError[];
}

/** Para onde vai o imóvel escolhido na busca. */
export type PropertyTarget =
  | { readonly kind: 'insert'; readonly cursor: number | null }
  | { readonly kind: 'reply'; readonly onPick: (text: string) => void; readonly label: string }
  | { readonly kind: 'browse' };

export type DialogSelection =
  { readonly kind: 'new'; readonly provider: string } | { readonly kind: 'edit'; readonly id: string } | null;

interface IntegrationsState {
  integrations: Integration[];
  loaded: boolean;
  selection: DialogSelection;
  propertyTarget: PropertyTarget | null;
  /** Token recém-gerado, mostrado na tela até a pessoa ocultar (só na memória desta aba). */
  freshToken: string | null;
  /** Aviso do último teste depois de salvar um token gerado (a tela da integração reabre ao salvar). */
  tokenNotice: { readonly id: string; readonly message: string } | null;

  load(): Promise<void>;
  save(input: IntegrationInput, id?: string): Promise<Integration>;
  remove(id: string): Promise<void>;
  /** Testa os dados do formulário (os segredos vazios usam os já salvos). */
  test(input: IntegrationInput, id?: string): Promise<CrmResponses['test']>;
  /** Mostra um segredo salvo (ex.: o token da API, que a pessoa quer ver e copiar). */
  revealSecret(id: string, key: string): Promise<string | null>;
  /** ImobiBrasil: gera o token da API com o login e a senha do CRM (a senha não é guardada). */
  imobibrasilToken(login: string, password: string): Promise<CrmResponses['imobibrasil-token']>;
  openDialog(selection?: DialogSelection): void;
  select(selection: DialogSelection): void;
  closeDialog(): void;

  searchContacts(query: string): Promise<ContactLookup>;
  searchProperties(query: PropertyQuery, integrationId?: string): Promise<PropertyLookup>;
  sendLead(integrationId: string, lead: LeadInput): Promise<string>;
  openPropertySearch(target: PropertyTarget): void;
  closePropertySearch(): void;
}

export function capableOf(list: readonly Integration[], capability: CrmCapability): Integration[] {
  return list.filter((i) => findProvider(i.provider)?.capabilities.includes(capability) ?? false);
}

/**
 * Quem recebe leads: ImobiBrasil com o token da API (cadastro de cliente em /pessoa/inserir) ou
 * com a API de Integração de Leads preenchida nas opções avançadas.
 */
export function canSendLead(i: Integration): boolean {
  if (!findProvider(i.provider)?.capabilities.includes('leads')) return false;
  if (i.provider === 'imobibrasil' && i.secretKeys.includes('apiToken')) return true;
  return i.secretKeys.includes('leadToken') && !!i.settings.leadWebsite && !!i.settings.leadOrigem;
}

function friendly(e: unknown): string {
  if (e instanceof MailApiError) {
    if (e.code === 'ACCESS_DENIED') useAccountsStore.getState().setAccessCodeRequested(true);
    return e.message;
  }
  return 'Erro inesperado.';
}

export function createIntegrationsStore(repo: IntegrationRepository = integrationRepository) {
  async function connectionOf(integration: Integration): Promise<CrmConnection> {
    // CRM da empresa: só o id; o servidor monta a conexão com as chaves guardadas lá.
    if (integration.company)
      return {
        provider: integration.provider,
        settings: {},
        secrets: {},
        integracaoServidor: integration.id,
      };
    return {
      provider: integration.provider,
      settings: { ...integration.settings },
      secrets: await repo.readIntegrationSecrets(integration),
    };
  }

  /**
   * Integração deste navegador cujo token o servidor renovou: guarda o novo cifrado aqui. (A da
   * empresa é guardada no próprio servidor; o token nem chega ao navegador.)
   */
  async function keepRenewed(integration: Integration, renewed: RenewedToken) {
    if (integration.company) return;
    const saved = await repo.saveIntegration(
      {
        provider: integration.provider,
        label: integration.label,
        settings: { ...integration.settings, apiTokenExp: renewed.apiTokenExp },
        secrets: { apiToken: renewed.apiToken },
      },
      integration.id,
    );
    store.setState((s) => ({
      integrations: s.integrations.map((i) => (i.id === saved.id ? { ...saved } : i)),
    }));
  }
  const crmFor = <Op extends CrmOperation>(integration: Integration, op: Op, body: CrmRequest<Op>) =>
    callCrm(op, body, fetch, (renewed) => void keepRenewed(integration, renewed).catch(() => undefined));

  const store = create<IntegrationsState>()((set, get) => ({
    integrations: [],
    loaded: false,
    selection: null,
    propertyTarget: null,
    freshToken: null,
    tokenNotice: null,

    async load() {
      let local: Integration[] = [];
      try {
        local = await repo.listIntegrations();
      } catch {
        /* cofre bloqueado: segue com as da empresa */
      }
      if (!companyMode()) {
        set({ integrations: local, loaded: true });
        return;
      }
      // Quem cuida do CRM leva para a empresa o que estava só neste navegador (com as chaves). Uma
      // que falhar fica aqui, funcionando, e é tentada de novo na próxima abertura.
      if (canManageCrm() && local.length) {
        const moved: Integration[] = [];
        for (const i of local) {
          try {
            await authApi.saveCrmIntegration({
              provider: i.provider,
              label: i.label,
              settings: i.settings,
              secrets: await repo.readIntegrationSecrets(i),
            });
            await repo.deleteIntegration(i.id);
            moved.push(i);
          } catch {
            /* fica no navegador */
          }
        }
        if (moved.length)
          toast.success(
            moved.length === 1
              ? `${moved[0]!.label} agora vale para a empresa toda`
              : `${moved.length} integrações deste navegador agora valem para a empresa toda`,
            { description: 'As chaves ficam cifradas no servidor e não estão mais neste navegador.' },
          );
        if (moved.length < local.length)
          toast.warning('Algumas integrações ficaram só neste navegador', {
            description: 'Elas continuam funcionando aqui. O app tenta levar para a empresa de novo depois.',
          });
        local = local.filter((i) => !moved.includes(i));
      }
      let company: Integration[] = [];
      try {
        company = (await authApi.crmIntegrations()).map(fromServer);
      } catch {
        /* servidor fora do ar agora: mostra ao menos as deste navegador */
      }
      set({ integrations: [...company, ...local], loaded: true });
    },

    async save(input, id) {
      const current = id ? get().integrations.find((i) => i.id === id) : undefined;
      // CRM da empresa: quem cuida do CRM (administrador e gestor). Os outros ainda podem conectar um
      // CRM só para si, neste navegador, como antes.
      if (companyMode() && (current ? current.company : canManageCrm())) {
        if (!canManageCrm()) throw new Error('Só administradores e gestores mudam o CRM da empresa.');
        const saved = fromServer(
          await authApi.saveCrmIntegration({
            ...(current ? { id: current.id } : {}),
            provider: input.provider,
            label: input.label,
            settings: nonEmpty(input.settings),
            secrets: nonEmpty(input.secrets),
            clearSecrets: input.clearSecrets ?? [],
          }),
        );
        set((s) => ({
          integrations: current
            ? s.integrations.map((i) => (i.id === saved.id ? saved : i))
            : [saved, ...s.integrations],
          selection: { kind: 'edit', id: saved.id },
        }));
        return saved;
      }
      const saved = await repo.saveIntegration(input, id);
      const company = get().integrations.filter((i) => i.company);
      set({
        integrations: [...company, ...(await repo.listIntegrations())],
        selection: { kind: 'edit', id: saved.id },
      });
      return saved;
    },

    async remove(id) {
      const current = get().integrations.find((i) => i.id === id);
      if (current?.company) await authApi.removeCrmIntegration(id);
      else await repo.deleteIntegration(id);
      set((s) => ({ integrations: s.integrations.filter((i) => i.id !== id), selection: null }));
    },

    async test(input, id) {
      const current = id ? get().integrations.find((i) => i.id === id) : undefined;
      if (current?.company) {
        // O servidor completa os segredos em branco com os guardados (só para administradores).
        return callCrm('test', {
          connection: {
            provider: input.provider,
            settings: nonEmpty(input.settings),
            secrets: nonEmpty(input.secrets),
            integracaoServidor: current.id,
            limparSegredos: [...(input.clearSecrets ?? [])],
          },
        });
      }
      const saved = current ? await repo.readIntegrationSecrets(current) : {};
      for (const key of input.clearSecrets ?? []) delete saved[key];
      const secrets = { ...saved };
      for (const [k, v] of Object.entries(input.secrets ?? {})) if (v.trim()) secrets[k] = v.trim();
      return callCrm('test', {
        connection: { provider: input.provider, settings: { ...input.settings }, secrets },
      });
    },

    async revealSecret(id, key) {
      const integration = get().integrations.find((i) => i.id === id);
      if (!integration) return null;
      if (integration.company) return (await authApi.revealCrmSecret(id, key)).valor;
      return (await repo.readIntegrationSecrets(integration))[key] ?? null;
    },

    async imobibrasilToken(login, password) {
      try {
        const r = await callCrm('imobibrasil-token', { login, password });
        set({ freshToken: r.token });
        return r;
      } catch (e) {
        throw new Error(friendly(e), { cause: e });
      }
    },

    /** Abre "Integrações" nas configurações (opcionalmente já num CRM). */
    openDialog: (selection = null) => {
      set({ selection });
      useSettingsStore.getState().openSettings('integracoes');
    },
    select: (selection) => set({ selection }),
    closeDialog: () => useSettingsStore.getState().closeSettings(),

    async searchContacts(query) {
      const searched = capableOf(get().integrations, 'contacts');
      const results = await Promise.all(
        searched.map(async (integration) => {
          try {
            const { contacts } = await crmFor(integration, 'contacts', {
              connection: await connectionOf(integration),
              query,
            });
            return { matches: contacts.map((contact) => ({ integration, contact })), error: null };
          } catch (e) {
            return { matches: [], error: { integration, message: friendly(e) } };
          }
        }),
      );
      return {
        matches: results.flatMap((r) => r.matches),
        errors: results.flatMap((r) => (r.error ? [r.error] : [])),
        searched,
      };
    },

    async searchProperties(query, integrationId) {
      const sources = capableOf(get().integrations, 'properties').filter(
        (i) => !integrationId || i.id === integrationId,
      );
      const results = await Promise.all(
        sources.map(async (integration) => {
          try {
            const r = await crmFor(integration, 'properties', {
              connection: await connectionOf(integration),
              query,
            });
            return {
              hits: r.properties.map((property) => ({ integration, property })),
              total: r.total,
              error: null,
            };
          } catch (e) {
            return { hits: [], total: 0, error: { integration, message: friendly(e) } };
          }
        }),
      );
      return {
        hits: results.flatMap((r) => r.hits),
        total: results.reduce((n, r) => n + r.total, 0),
        errors: results.flatMap((r) => (r.error ? [r.error] : [])),
      };
    },

    async sendLead(integrationId, lead) {
      const integration = get().integrations.find((i) => i.id === integrationId);
      if (!integration) throw new Error('Integração não encontrada.');
      try {
        const { message } = await crmFor(integration, 'lead', {
          connection: await connectionOf(integration),
          lead,
        });
        return message;
      } catch (e) {
        throw new Error(friendly(e), { cause: e });
      }
    },

    openPropertySearch: (propertyTarget) => set({ propertyTarget }),
    closePropertySearch: () => set({ propertyTarget: null }),
  }));
  return store;
}

export const useIntegrationsStore = createIntegrationsStore();

/** Atalho usado nas telas: avisa o erro sem travar o fluxo. */
export function notifyError(title: string, e: unknown) {
  toast.error(title, { description: e instanceof Error ? e.message : String(e) });
}
