import type { CrmContact } from '../../../src/shared/crm-providers.js';
import { ENDPOINTS } from '../endpoints.js';
import { CrmError } from '../errors.js';
import { getJson } from '../http.js';
import { pick, toText } from '../normalize.js';
import { digitsOf, isEmailQuery, isPhoneQuery, type ConnectorContext, type CrmConnector } from '../types.js';

/** CRMs de vendas: só clientes (contatos). Todos usam endereço fixo do fornecedor. */

const MAX_RESULTS = 10;

function secret(ctx: ConnectorContext, key: string, label: string): string {
  const v = ctx.secrets[key]?.trim();
  if (!v) throw new CrmError('BAD_REQUEST', `Informe ${label}.`);
  return v;
}

const unique = (list: (string | undefined)[]) => [...new Set(list.filter((x): x is string => !!x))];

/** Lista que pode vir como ["a@b"] ou [{ value: "a@b" }] ou [{ email: "a@b" }]. */
function values(list: unknown, ...keys: string[]): string[] {
  if (!Array.isArray(list)) return [];
  return unique(
    list.map((item) => {
      if (typeof item === 'string') return item.trim() || undefined;
      for (const k of ['value', 'VALUE', ...keys]) {
        const v = toText((item as Record<string, unknown>)?.[k]);
        if (v) return v;
      }
      return undefined;
    }),
  );
}

/* ---------------- HubSpot ---------------- */

const HUBSPOT_PROPS = ['firstname', 'lastname', 'email', 'phone', 'mobilephone', 'company'];

function hubspotContact(r: Record<string, unknown>, portalId: string | undefined): CrmContact {
  const p = (r.properties ?? {}) as Record<string, unknown>;
  const id = String(r.id ?? '');
  const name =
    [toText(p.firstname), toText(p.lastname)].filter(Boolean).join(' ') || toText(p.email) || '(sem nome)';
  return {
    id,
    name,
    emails: unique([toText(p.email)]),
    phones: unique([toText(p.mobilephone), toText(p.phone)]),
    ...(toText(p.company) ? { company: toText(p.company) } : {}),
    ...(portalId && /^\d+$/.test(portalId)
      ? { url: `https://app.hubspot.com/contacts/${portalId}/record/0-1/${encodeURIComponent(id)}` }
      : {}),
  };
}

export const hubspotConnector: CrmConnector = {
  async test(ctx) {
    const token = secret(ctx, 'token', 'o token do aplicativo privado');
    await getJson(ctx.http, `${ENDPOINTS.hubspot}/crm/v3/objects/contacts?limit=1`, ctx.name, {
      fixedHost: true,
      headers: { Authorization: `Bearer ${token}` },
    });
    return { message: 'Conectado ao HubSpot.' };
  },
  async searchContacts(ctx, query) {
    const token = secret(ctx, 'token', 'o token do aplicativo privado');
    const body = isEmailQuery(query)
      ? { filterGroups: [{ filters: [{ propertyName: 'email', operator: 'EQ', value: query.trim() }] }] }
      : { query: query.trim() };
    const res = await getJson(ctx.http, `${ENDPOINTS.hubspot}/crm/v3/objects/contacts/search`, ctx.name, {
      method: 'POST',
      fixedHost: true,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, properties: HUBSPOT_PROPS, limit: MAX_RESULTS }),
    });
    const results = pick(res, 'results');
    if (!Array.isArray(results)) throw new CrmError('BAD_RESPONSE', 'Resposta inesperada do HubSpot.');
    return results.map((r) => hubspotContact(r as Record<string, unknown>, ctx.settings.portalId?.trim()));
  },
};

/* ---------------- Pipedrive ---------------- */

function pipedriveBase(ctx: ConnectorContext): string {
  const domain =
    ctx.settings.domain
      ?.trim()
      .toLowerCase()
      .replace(/\.pipedrive\.com.*$/, '')
      .replace(/^https?:\/\//, '') ?? '';
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(domain))
    throw new CrmError('BAD_REQUEST', 'Subdomínio do Pipedrive inválido.');
  return ENDPOINTS.pipedrive.replace('{domain}', domain);
}

export const pipedriveConnector: CrmConnector = {
  async test(ctx) {
    const token = secret(ctx, 'token', 'o token da API');
    const u = new URL(`${pipedriveBase(ctx)}/api/v1/users/me`);
    u.searchParams.set('api_token', token);
    const body = await getJson(ctx.http, u.toString(), ctx.name, { fixedHost: true });
    const company = toText(pick(body, 'data.company_name'));
    return { message: company ? `Conectado ao Pipedrive de ${company}.` : 'Conectado ao Pipedrive.' };
  },
  async searchContacts(ctx, query) {
    const token = secret(ctx, 'token', 'o token da API');
    const base = pipedriveBase(ctx);
    const u = new URL(`${base}/api/v2/persons/search`);
    u.searchParams.set('term', query.trim());
    u.searchParams.set('limit', String(MAX_RESULTS));
    if (isEmailQuery(query)) {
      u.searchParams.set('fields', 'email');
      u.searchParams.set('exact_match', 'true');
    }
    u.searchParams.set('api_token', token);
    const body = await getJson(ctx.http, u.toString(), ctx.name, { fixedHost: true });
    const items = pick(body, 'data.items');
    if (!Array.isArray(items)) throw new CrmError('BAD_RESPONSE', 'Resposta inesperada do Pipedrive.');
    return items.map((entry) => {
      const item = ((entry as Record<string, unknown>).item ?? entry) as Record<string, unknown>;
      const id = String(item.id ?? '');
      const company = toText(pick(item, 'organization.name'));
      return {
        id,
        name: toText(item.name) ?? '(sem nome)',
        emails: values(item.emails),
        phones: values(item.phones),
        ...(company ? { company } : {}),
        url: `${base}/person/${encodeURIComponent(id)}`,
      };
    });
  },
};

/* ---------------- RD Station CRM ---------------- */

export const rdstationConnector: CrmConnector = {
  async test(ctx) {
    const u = new URL(`${ENDPOINTS.rdstation}/api/v1/contacts`);
    u.searchParams.set('token', secret(ctx, 'token', 'o token'));
    u.searchParams.set('limit', '1');
    await getJson(ctx.http, u.toString(), ctx.name, { fixedHost: true });
    return { message: 'Conectado ao RD Station CRM.' };
  },
  async searchContacts(ctx, query) {
    const u = new URL(`${ENDPOINTS.rdstation}/api/v1/contacts`);
    u.searchParams.set('token', secret(ctx, 'token', 'o token'));
    u.searchParams.set('q', query.trim());
    u.searchParams.set('limit', '20');
    const body = await getJson(ctx.http, u.toString(), ctx.name, { fixedHost: true });
    const list = pick(body, 'contacts');
    if (!Array.isArray(list)) throw new CrmError('BAD_RESPONSE', 'Resposta inesperada do RD Station CRM.');
    const contacts: CrmContact[] = list.map((raw) => {
      const r = raw as Record<string, unknown>;
      const company = toText(pick(r, 'organization.name'));
      return {
        id: String(r.id ?? r._id ?? ''),
        name: toText(r.name) ?? '(sem nome)',
        emails: values(r.emails, 'email'),
        phones: values(r.phones, 'phone'),
        ...(company ? { company } : {}),
      };
    });
    // A busca do RD é por nome; para e-mail, confirmamos o endereço aqui.
    if (isEmailQuery(query)) {
      const wanted = query.trim().toLowerCase();
      return contacts.filter((c) => c.emails.some((e) => e.toLowerCase() === wanted)).slice(0, MAX_RESULTS);
    }
    return contacts.slice(0, MAX_RESULTS);
  },
};

/* ---------------- Bitrix24 ---------------- */

function bitrixBase(ctx: ConnectorContext): URL {
  const raw = secret(ctx, 'webhookUrl', 'a URL do webhook').replace(/\/+$/, '') + '/';
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new CrmError('BAD_REQUEST', 'URL do webhook do Bitrix24 inválida.');
  }
  if (!/\/rest\/\d+\/[A-Za-z0-9]+\/$/.test(url.pathname)) {
    throw new CrmError('BAD_REQUEST', 'A URL do webhook deve terminar com /rest/número/código/.');
  }
  return url;
}

async function bitrixList(
  ctx: ConnectorContext,
  filter: Record<string, string>,
): Promise<Record<string, unknown>[]> {
  const base = bitrixBase(ctx);
  const body = await getJson(ctx.http, new URL('crm.contact.list.json', base).toString(), ctx.name, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filter,
      select: ['ID', 'NAME', 'LAST_NAME', 'EMAIL', 'PHONE', 'COMPANY_TITLE'],
      start: 0,
    }),
  });
  const error = toText(pick(body, 'error_description')) ?? toText(pick(body, 'error'));
  if (error) {
    if (/auth|token|invalid_credentials|insufficient_scope/i.test(error)) {
      throw new CrmError('AUTH_FAILED', 'O Bitrix24 recusou o webhook. Confira a URL e a permissão “CRM”.');
    }
    throw new CrmError('BAD_RESPONSE', `O Bitrix24 recusou a busca: ${error.slice(0, 200)}`);
  }
  const result = pick(body, 'result');
  if (!Array.isArray(result)) throw new CrmError('BAD_RESPONSE', 'Resposta inesperada do Bitrix24.');
  return result as Record<string, unknown>[];
}

export const bitrixConnector: CrmConnector = {
  async test(ctx) {
    await bitrixList(ctx, { ID: '0' });
    return { message: 'Conectado ao Bitrix24.' };
  },
  async searchContacts(ctx, query) {
    const q = query.trim();
    let rows: Record<string, unknown>[];
    if (isEmailQuery(q)) rows = await bitrixList(ctx, { EMAIL: q });
    else if (isPhoneQuery(q)) rows = await bitrixList(ctx, { PHONE: digitsOf(q) });
    else {
      rows = await bitrixList(ctx, { '%NAME': q });
      if (!rows.length) rows = await bitrixList(ctx, { '%LAST_NAME': q });
    }
    const origin = bitrixBase(ctx).origin;
    return rows.slice(0, MAX_RESULTS).map((r) => {
      const id = String(r.ID ?? '');
      const company = toText(r.COMPANY_TITLE);
      return {
        id,
        name: [toText(r.NAME), toText(r.LAST_NAME)].filter(Boolean).join(' ') || '(sem nome)',
        emails: values(r.EMAIL),
        phones: values(r.PHONE),
        ...(company ? { company } : {}),
        url: `${origin}/crm/contact/details/${encodeURIComponent(id)}/`,
      };
    });
  },
};
