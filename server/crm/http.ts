import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import zlib from 'node:zlib';
import { hostMatches, isPrivateAddress } from '../mail/guard.js';
import { CrmError } from './errors.js';

export interface HttpPolicy {
  /** Só para desenvolvimento/testes: permite localhost, rede interna e http sem TLS. */
  readonly allowPrivateHosts: boolean;
  /** Vazio = qualquer endereço público. */
  readonly allowedHosts: readonly string[];
}

export interface RequestOptions {
  readonly method?: 'GET' | 'POST';
  readonly headers?: Record<string, string>;
  readonly body?: string;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
  /**
   * Endereço fixo do fornecedor (ex.: api.hubapi.com), escrito no código e não pelo usuário:
   * dispensa a lista CRM_ALLOWED_HOSTS. A proteção de rede interna continua valendo.
   */
  readonly fixedHost?: boolean;
  /** Aceita http:// (sem TLS). Só para fornecedores que ainda não oferecem https. */
  readonly allowHttp?: boolean;
}

export interface HttpResponse {
  readonly status: number;
  readonly headers: http.IncomingHttpHeaders;
  readonly body: Buffer;
  text(): string;
}

export type HttpClient = (url: string, options?: RequestOptions) => Promise<HttpResponse>;

const DEFAULT_TIMEOUT = 20_000;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const USER_AGENT = 'InspetorDeEmails/integracoes (+https://github.com/)';

class BlockedAddressError extends Error {
  readonly code = 'EBLOCKED';
}

function checkUrl(raw: string, policy: HttpPolicy, options: RequestOptions): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new CrmError('BAD_REQUEST', 'Endereço inválido. Ele precisa começar com https://');
  }
  const httpOk = options.allowHttp || policy.allowPrivateHosts;
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && httpOk)) {
    throw new CrmError('BAD_REQUEST', 'Use um endereço com https:// (conexão segura).');
  }
  if (url.username || url.password) {
    throw new CrmError('BAD_REQUEST', 'O endereço não pode conter usuário e senha.');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!options.fixedHost && policy.allowedHosts.length && !hostMatches(host, policy.allowedHosts)) {
    throw new CrmError(
      'HOST_NOT_ALLOWED',
      `O endereço “${host}” não está na lista de integrações permitidas (CRM_ALLOWED_HOSTS).`,
    );
  }
  if (!policy.allowPrivateHosts && (host === 'localhost' || (isIP(host) && isPrivateAddress(host)))) {
    throw new CrmError('HOST_NOT_ALLOWED', `O endereço “${host}” é de rede interna e foi bloqueado.`);
  }
  return url;
}

/** Resolve o nome e recusa IPs internos no mesmo passo da conexão (evita troca de DNS no meio). */
function safeLookup(policy: HttpPolicy): LookupFunction {
  return (hostname, options, callback) => {
    dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, '', 0);
      const list = addresses as unknown as LookupAddress[];
      if (!list.length) return callback(new Error('sem endereço'), '', 0);
      if (!policy.allowPrivateHosts && list.some((a) => isPrivateAddress(a.address))) {
        return callback(new BlockedAddressError(`bloqueado: ${hostname}`), '', 0);
      }
      if ((options as { all?: boolean }).all)
        return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
      const first = list.find((a) => a.family === 4) ?? list[0]!;
      callback(null, first.address, first.family);
    });
  };
}

function translateNetworkError(error: unknown, host: string): CrmError {
  if (error instanceof CrmError) return error;
  const e = (error ?? {}) as { code?: string; message?: string };
  if (e.code === 'EBLOCKED') {
    return new CrmError(
      'HOST_NOT_ALLOWED',
      `O endereço “${host}” aponta para uma rede interna e foi bloqueado.`,
    );
  }
  if (e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN') {
    return new CrmError(
      'CONNECTION_FAILED',
      `O endereço “${host}” não foi encontrado. Confira se está correto.`,
    );
  }
  if (e.code === 'ETIMEDOUT' || e.code === 'TIMEOUT') {
    return new CrmError('TIMEOUT', `“${host}” demorou demais para responder. Tente de novo em instantes.`);
  }
  if (/CERT|SSL|TLS/i.test(e.code ?? '') || /certificate/i.test(e.message ?? '')) {
    return new CrmError('CONNECTION_FAILED', `O certificado de segurança de “${host}” não é válido.`);
  }
  return new CrmError('CONNECTION_FAILED', `Não foi possível conectar a “${host}”.`);
}

function once(
  url: URL,
  options: RequestOptions,
  policy: HttpPolicy,
): Promise<HttpResponse & { location?: string }> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const lib = url.protocol === 'https:' ? https : http;
  const headers: Record<string, string> = {
    'User-Agent': USER_AGENT,
    'Accept-Encoding': 'gzip, deflate, br',
    ...options.headers,
  };
  if (options.body !== undefined) headers['Content-Length'] = String(Buffer.byteLength(options.body));

  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      req.destroy();
      reject(translateNetworkError(error, url.hostname));
    };
    const timer = setTimeout(() => fail({ code: 'TIMEOUT' }), timeoutMs);
    const req = lib.request(
      url,
      { method: options.method ?? 'GET', headers, lookup: safeLookup(policy), agent: false },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          settled = true;
          clearTimeout(timer);
          return resolve({
            status,
            headers: res.headers,
            body: Buffer.alloc(0),
            text: () => '',
            location: res.headers.location,
          });
        }
        const encoding = String(res.headers['content-encoding'] ?? '').toLowerCase();
        const stream =
          encoding === 'gzip' || encoding === 'deflate'
            ? res.pipe(zlib.createUnzip())
            : encoding === 'br'
              ? res.pipe(zlib.createBrotliDecompress())
              : res;
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            fail(
              new CrmError(
                'PAYLOAD_TOO_LARGE',
                `A resposta passou de ${Math.round(maxBytes / 1024 / 1024)} MB, o limite das integrações.`,
              ),
            );
            return;
          }
          chunks.push(chunk);
        });
        stream.on('error', fail);
        stream.on('end', () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          const body = Buffer.concat(chunks);
          resolve({ status, headers: res.headers, body, text: () => body.toString('utf8') });
        });
      },
    );
    req.on('error', fail);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

/**
 * Cliente HTTP das integrações. Protege contra SSRF (bloqueia rede interna mesmo depois de
 * redirecionamentos), exige https, limita tempo e tamanho e descompacta gzip/brotli.
 */
export function createHttpClient(policy: HttpPolicy): HttpClient {
  return async (raw, options = {}) => {
    let url = checkUrl(raw, policy, options);
    let current = options;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await once(url, current, policy);
      if (!res.location) return res;
      if (hop === MAX_REDIRECTS) break;
      // Redirecionamento: valida o novo endereço de novo (lista de hosts e rede interna).
      url = checkUrl(new URL(res.location, url).toString(), policy, { ...current, fixedHost: false });
      if (res.status === 301 || res.status === 302 || res.status === 303) {
        const { body: _body, ...rest } = current;
        current = { ...rest, method: 'GET' };
      }
    }
    throw new CrmError('BAD_RESPONSE', 'O endereço redirecionou vezes demais.');
  };
}

/** Converte a resposta HTTP de um CRM em erro com mensagem clara, se não for 2xx. */
export function ensureOk(res: HttpResponse, crmName: string): HttpResponse {
  if (res.status >= 200 && res.status < 300) return res;
  if (res.status === 401 || res.status === 403) {
    throw new CrmError(
      'AUTH_FAILED',
      `O ${crmName} recusou a chave de acesso. Confira se ela está correta e ativa.`,
    );
  }
  if (res.status === 404) {
    throw new CrmError('BAD_RESPONSE', `O ${crmName} respondeu “não encontrado” (404). Confira o endereço.`);
  }
  if (res.status === 429) {
    throw new CrmError(
      'RATE_LIMITED',
      `O ${crmName} pediu para esperar (muitos pedidos). Tente em 1 minuto.`,
    );
  }
  if (res.status >= 500) {
    throw new CrmError('CONNECTION_FAILED', `O ${crmName} está com problema agora (erro ${res.status}).`);
  }
  throw new CrmError('BAD_RESPONSE', `O ${crmName} recusou o pedido (erro ${res.status}).`);
}

export function parseJson(res: HttpResponse, crmName: string): unknown {
  try {
    return JSON.parse(res.text());
  } catch {
    throw new CrmError('BAD_RESPONSE', `O ${crmName} não respondeu em JSON. Confira o endereço da API.`);
  }
}

export async function getJson(
  client: HttpClient,
  url: string,
  crmName: string,
  options: RequestOptions = {},
): Promise<unknown> {
  const res = await client(url, {
    ...options,
    headers: { Accept: 'application/json', ...options.headers },
  });
  return parseJson(ensureOk(res, crmName), crmName);
}
