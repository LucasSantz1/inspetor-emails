import { toast } from 'sonner';
import { create } from 'zustand';
import { useSettingsStore } from './settings-store';
import type { CrmConnection, CrmResponses } from '@/shared/crm-api';
import {
  findProvider,
  type CrmCapability,
  type CrmContact,
  type CrmProperty,
  type LeadInput,
  type PropertyQuery,
} from '@/shared/crm-providers';
import { callCrm } from '@/services/crm/crm-client';
import { MailApiError } from '@/services/mail/api-client';
import {
  integrationRepository,
  type Integration,
  type IntegrationInput,
  type IntegrationRepository,
} from '@/storage';
import { useAccountsStore } from './accounts-store';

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
    return {
      provider: integration.provider,
      settings: { ...integration.settings },
      secrets: await repo.readIntegrationSecrets(integration),
    };
  }

  return create<IntegrationsState>()((set, get) => ({
    integrations: [],
    loaded: false,
    selection: null,
    propertyTarget: null,
    freshToken: null,

    async load() {
      try {
        set({ integrations: await repo.listIntegrations(), loaded: true });
      } catch {
        set({ loaded: true });
      }
    },

    async save(input, id) {
      const saved = await repo.saveIntegration(input, id);
      set({ integrations: await repo.listIntegrations(), selection: { kind: 'edit', id: saved.id } });
      return saved;
    },

    async remove(id) {
      await repo.deleteIntegration(id);
      set({ integrations: await repo.listIntegrations(), selection: null });
    },

    async test(input, id) {
      const current = id ? get().integrations.find((i) => i.id === id) : undefined;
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
      return (await repo.readIntegrationSecrets(integration))[key] ?? null;
    },

    async imobibrasilToken(login, password) {
      try {
        const r = await callCrm('imobibrasil-token', { login, password });
        set({ freshToken: r.token });
        return r;
      } catch (e) {
        throw new Error(friendly(e));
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
            const { contacts } = await callCrm('contacts', {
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
            const r = await callCrm('properties', { connection: await connectionOf(integration), query });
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
        const { message } = await callCrm('lead', { connection: await connectionOf(integration), lead });
        return message;
      } catch (e) {
        throw new Error(friendly(e));
      }
    },

    openPropertySearch: (propertyTarget) => set({ propertyTarget }),
    closePropertySearch: () => set({ propertyTarget: null }),
  }));
}

export const useIntegrationsStore = createIntegrationsStore();

/** Atalho usado nas telas: avisa o erro sem travar o fluxo. */
export function notifyError(title: string, e: unknown) {
  toast.error(title, { description: e instanceof Error ? e.message : String(e) });
}
