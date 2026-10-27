import { ZodError } from 'zod';
import {
  crmRequestSchemas,
  type CrmApiResult,
  type CrmOperation,
  type CrmResponses,
} from '../../src/shared/crm-api.js';
import { findProvider, isConnectable, type CrmProviderInfo } from '../../src/shared/crm-providers.js';
import { readConfig, type ServerConfig } from '../mail/config.js';
import { MailError } from '../mail/errors.js';
import { checkAccess } from '../mail/guard.js';
import { reportServerError } from '../http/error-log.js';
import { CrmError } from './errors.js';
import { createHttpClient, type HttpClient } from './http.js';
import { customConnector } from './providers/custom.js';
import { feedConnector } from './providers/feed.js';
import { imobibrasilConnector, imobibrasilLogin } from './providers/imobibrasil.js';
import { jetimobConnector } from './providers/jetimob.js';
import {
  bitrixConnector,
  hubspotConnector,
  pipedriveConnector,
  rdstationConnector,
} from './providers/sales-crms.js';
import { vistaConnector } from './providers/vista.js';
import type { ConnectorContext, CrmConnector, CrmSession } from './types.js';

/** Conectores por id do catálogo (`src/shared/crm-providers.ts`). */
export const CONNECTORS: Readonly<Record<string, CrmConnector>> = {
  imobibrasil: imobibrasilConnector,
  kenlo: feedConnector,
  'feed-xml': feedConnector,
  vista: vistaConnector,
  jetimob: jetimobConnector,
  hubspot: hubspotConnector,
  pipedrive: pipedriveConnector,
  'rdstation-crm': rdstationConnector,
  bitrix24: bitrixConnector,
  custom: customConnector,
};

type Parsed<Op extends CrmOperation> = ReturnType<(typeof crmRequestSchemas)[Op]['parse']>;

function context(
  connection: Parsed<'test'>['connection'],
  http: HttpClient,
  session?: CrmSession,
): { ctx: ConnectorContext; connector: CrmConnector; info: CrmProviderInfo } {
  const info = findProvider(connection.provider);
  const connector = CONNECTORS[connection.provider];
  if (!info || !connector || !isConnectable(info)) {
    throw new CrmError('NOT_SUPPORTED', 'Esta integração ainda não está disponível.');
  }
  // Só os campos do catálogo passam; o resto é descartado.
  const settings: Record<string, string> = {};
  const secrets: Record<string, string> = {};
  for (const field of info.fields) {
    const value =
      (field.kind === 'secret' ? connection.secrets : connection.settings)[field.key]?.trim() ?? '';
    if (field.required && !value) throw new CrmError('BAD_REQUEST', `Preencha “${field.label}”.`);
    if (value) (field.kind === 'secret' ? secrets : settings)[field.key] = value;
  }
  const custom = (info.id === 'custom' || info.id === 'feed-xml') && settings.name ? settings.name : '';
  return {
    ctx: { settings, secrets, http, info, name: custom || info.name, ...(session ? { session } : {}) },
    connector,
    info,
  };
}

type Handlers = {
  [Op in CrmOperation]: (body: unknown, http: HttpClient, session: CrmSession) => Promise<CrmResponses[Op]>;
};

const handlers: Handlers = {
  async test(body, http, session) {
    const { connection } = crmRequestSchemas.test.parse(body);
    const { ctx, connector, info } = context(connection, http, session);
    const { message } = await connector.test(ctx);
    return { capabilities: [...info.capabilities], message };
  },
  async contacts(body, http, session) {
    const { connection, query } = crmRequestSchemas.contacts.parse(body);
    const { ctx, connector } = context(connection, http, session);
    if (!connector.searchContacts)
      throw new CrmError('NOT_SUPPORTED', `O ${ctx.name} não oferece busca de clientes aqui.`);
    return { contacts: await connector.searchContacts(ctx, query) };
  },
  async properties(body, http, session) {
    const { connection, query } = crmRequestSchemas.properties.parse(body);
    const { ctx, connector } = context(connection, http, session);
    if (!connector.searchProperties)
      throw new CrmError('NOT_SUPPORTED', `O ${ctx.name} não oferece busca de imóveis.`);
    return connector.searchProperties(ctx, query);
  },
  async lead(body, http, session) {
    const { connection, lead } = crmRequestSchemas.lead.parse(body);
    const { ctx, connector } = context(connection, http, session);
    if (!connector.sendLead) throw new CrmError('NOT_SUPPORTED', `O ${ctx.name} não recebe leads por aqui.`);
    return connector.sendLead(ctx, lead);
  },
  async 'imobibrasil-token'(body, http) {
    const { login, password } = crmRequestSchemas['imobibrasil-token'].parse(body);
    return imobibrasilLogin(http, login, password);
  },
};

export const CRM_OPERATIONS = Object.keys(handlers) as CrmOperation[];

export interface CrmHttpResult {
  readonly status: number;
  /** `renovado`: o conector renovou o token no meio do pedido; quem chamou guarda o novo. */
  readonly body: CrmApiResult<unknown> & { renovado?: CrmSession['renewed'] };
}

/** Ponto de entrada das integrações (servidor próprio, Vercel e `npm run dev`). */
export async function handleCrmRequest(
  operation: string,
  method: string,
  body: unknown,
  accessCode: string | undefined,
  config: ServerConfig = readConfig(),
  http: HttpClient = createHttpClient({
    allowPrivateHosts: config.allowPrivateHosts,
    allowedHosts: config.crmAllowedHosts,
  }),
): Promise<CrmHttpResult> {
  const session: CrmSession = {};
  const withRenewal = (r: CrmHttpResult): CrmHttpResult =>
    session.renewed ? { status: r.status, body: { ...r.body, renovado: session.renewed } } : r;
  return withRenewal(await run());

  async function run(): Promise<CrmHttpResult> {
    try {
      if (method !== 'POST') throw new CrmError('BAD_REQUEST', 'Use o método POST.');
      // Object.hasOwn, e não `in`: nomes do protótipo (constructor, toString…) não são operações.
      if (!Object.hasOwn(handlers, operation))
        throw new CrmError('BAD_REQUEST', `Operação desconhecida: ${operation.slice(0, 40)}`);
      checkAccess(config, accessCode);
      const data = await handlers[operation as CrmOperation](body, http, session);
      return { status: 200, body: { ok: true, data } };
    } catch (error) {
      if (error instanceof ZodError) {
        const first = error.issues[0];
        return {
          status: 400,
          body: {
            ok: false,
            error: {
              code: 'BAD_REQUEST',
              message: `Dados inválidos${first ? ` em “${first.path.join('.')}”: ${first.message}` : ''}.`,
            },
          },
        };
      }
      if (error instanceof MailError && error.code === 'ACCESS_DENIED') {
        return { status: 401, body: { ok: false, error: { code: 'ACCESS_DENIED', message: error.message } } };
      }
      const crmError =
        error instanceof CrmError ? error : new CrmError('INTERNAL', 'Erro inesperado na integração.');
      const ref =
        crmError.status >= 500
          ? reportServerError(`crm/${operation.slice(0, 40)}`, error, crmError.code)
          : undefined;
      return {
        status: crmError.status,
        body: {
          ok: false,
          error: { code: crmError.code, message: crmError.message, ...(ref ? { ref } : {}) },
        },
      };
    }
  }
}
