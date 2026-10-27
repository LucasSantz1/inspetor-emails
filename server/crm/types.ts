import type { CrmContact, CrmProperty, CrmProviderInfo, LeadInput } from '../../src/shared/crm-providers.js';
import type { HttpClient } from './http.js';
import type { ParsedPropertyQuery } from './normalize.js';

export interface ConnectorContext {
  readonly settings: Readonly<Record<string, string>>;
  readonly secrets: Readonly<Record<string, string>>;
  readonly http: HttpClient;
  readonly info: CrmProviderInfo;
  /** Nome para as mensagens (“o Vista recusou…”); usa o nome dado pelo usuário quando houver. */
  readonly name: string;
  /**
   * O que mudou durante o pedido e precisa ser guardado (ex.: o ImobiBrasil renovou o token sozinho).
   * Opcional: quem chama decide onde guardar (servidor, para o CRM da empresa; navegador, senão).
   */
  readonly session?: CrmSession;
}

export interface CrmSession {
  /** Token renovado pelo próprio conector (com o login e a senha do CRM guardados, se permitido). */
  renewed?: { readonly apiToken: string; readonly apiTokenExp: string };
}

export interface PropertyResult {
  readonly properties: CrmProperty[];
  readonly total: number;
}

/**
 * Um conector traduz a API de um CRM para o formato comum (CrmContact / CrmProperty).
 * Implemente só o que o CRM oferece; o catálogo (`crm-providers.ts`) diz o que aparece na tela.
 */
export interface CrmConnector {
  test(ctx: ConnectorContext): Promise<{ message: string }>;
  searchContacts?(ctx: ConnectorContext, query: string): Promise<CrmContact[]>;
  searchProperties?(ctx: ConnectorContext, query: ParsedPropertyQuery): Promise<PropertyResult>;
  sendLead?(ctx: ConnectorContext, lead: LeadInput): Promise<{ message: string }>;
}

export const isEmailQuery = (q: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q.trim());
export const digitsOf = (q: string) => q.replace(/\D/g, '');
export const isPhoneQuery = (q: string) => /^[\d\s()+.-]+$/.test(q.trim()) && digitsOf(q).length >= 8;

export const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
