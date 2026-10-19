import { createHash } from 'node:crypto';
import { connect as netConnect, isIP, type Socket } from 'node:net';
import { connect as tlsConnect, type TLSSocket } from 'node:tls';
import {
  MAIL_LIMITS,
  type FetchedMessage,
  type MailAccountConnection,
  type MailAction,
  type MailboxInfo,
  type MailResponses,
  type RemoteMessageMeta,
} from '../../src/shared/mail-api.js';
import type { ServerConfig } from './config.js';
import { MailError, toMailError } from './errors.js';
import { resolveEndpoint, type ResolvedEndpoint } from './guard.js';
import { trimLargeMessage } from './trim.js';

/**
 * Cliente POP3 mínimo (RFC 1939, STLS da RFC 2595), sem dependências.
 *
 * POP3 só tem a caixa de entrada: não há pastas, marcadores de lida nem "mover para Spam" no
 * servidor. O app trata a conta como uma única pasta "Entrada" e guarda o estado de lida no
 * navegador. Apagar (DELE) só vale quando a sessão termina com QUIT.
 */

const CONNECTION_TIMEOUT_MS = 12_000;
const SOCKET_TIMEOUT_MS = 40_000;
/** Acima disso, a mensagem não é baixada inteira: vêm só os cabeçalhos (TOP n 0). */
export const POP3_MAX_FULL_MESSAGE_BYTES = 25 * 1024 * 1024;
/** POP3 só tem a caixa de entrada; o app usa este caminho fixo. */
export const POP3_INBOX = 'INBOX';

/**
 * Teto do que fica acumulado esperando o fim de uma resposta. Um servidor defeituoso ou
 * malicioso que mande dados sem fim derrubaria o processo por falta de memória.
 */
export const POP3_MAX_BUFFER_BYTES = POP3_MAX_FULL_MESSAGE_BYTES + 2 * 1024 * 1024;

const CRLF = Buffer.from('\r\n');
const TERMINATOR = Buffer.from('\r\n.\r\n');

interface Pending {
  readonly multiline: boolean;
  resolve(value: { status: string; body: Buffer }): void;
  reject(error: unknown): void;
}

export interface Pop3ConnectOptions {
  /** Exige TLS: sem TLS direto, a sessão precisa aceitar STLS antes do login. */
  readonly requireTls: boolean;
  readonly rejectUnauthorized: boolean;
  readonly timeoutMs?: number;
}

/** Erro de protocolo com a resposta do servidor (já sem a senha). */
class Pop3ProtocolError extends Error {
  constructor(
    message: string,
    readonly authenticationFailed = false,
  ) {
    super(message);
    this.name = 'Pop3ProtocolError';
  }
}

/** Remove o "ponto de escape" do início das linhas (byte-stuffing do POP3). */
export function unstuffDots(body: Buffer): Buffer {
  const parts: Buffer[] = [];
  let start = 0;
  if (body[0] === 0x2e && body[1] === 0x2e) start = 1;
  let from = start;
  for (;;) {
    const i = body.indexOf('\r\n..', from);
    if (i === -1) break;
    parts.push(body.subarray(start, i + 2));
    start = i + 3;
    from = start;
  }
  parts.push(body.subarray(start));
  return parts.length === 1 ? parts[0]! : Buffer.concat(parts);
}

/**
 * Identificador numérico estável para o app a partir do UIDL (texto do servidor).
 * 52 bits do SHA-256: cabe num número do JavaScript e a chance de colisão é desprezível.
 */
export function pop3Uid(uidl: string): number {
  const hex = createHash('sha256').update(uidl).digest('hex').slice(0, 13);
  return Number.parseInt(hex, 16) || 1;
}

export class Pop3Client {
  private socket: Socket | TLSSocket;
  private buffer: Buffer = Buffer.alloc(0);
  private pending: Pending | null = null;
  private closed = false;
  private failure: Error | null = null;

  private constructor(socket: Socket | TLSSocket) {
    this.socket = socket;
    this.attach(socket);
  }

  /** Conecta, lê a saudação e, se preciso, ativa o TLS com STLS. */
  static async connect(ep: ResolvedEndpoint, options: Pop3ConnectOptions): Promise<Pop3Client> {
    const servername = isIP(ep.servername) ? undefined : ep.servername;
    const timeout = options.timeoutMs ?? CONNECTION_TIMEOUT_MS;
    const socket = await new Promise<Socket | TLSSocket>((resolve, reject) => {
      const s = ep.secure
        ? tlsConnect({
            host: ep.address,
            port: ep.port,
            servername,
            rejectUnauthorized: options.rejectUnauthorized,
            minVersion: 'TLSv1.2',
          })
        : netConnect({ host: ep.address, port: ep.port });
      const timer = setTimeout(() => {
        s.destroy();
        reject(Object.assign(new Error('Tempo esgotado ao conectar'), { code: 'CONNECT_TIMEOUT' }));
      }, timeout);
      s.once(ep.secure ? 'secureConnect' : 'connect', () => {
        clearTimeout(timer);
        resolve(s);
      });
      s.once('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
    });
    const client = new Pop3Client(socket);
    socket.setTimeout(SOCKET_TIMEOUT_MS);
    try {
      await client.read(false);
      if (!ep.secure && options.requireTls) await client.startTls(ep, options);
    } catch (e) {
      client.close();
      throw e;
    }
    return client;
  }

  private attach(socket: Socket | TLSSocket) {
    socket.on('data', (chunk: Buffer) => {
      if (this.buffer.length + chunk.length > POP3_MAX_BUFFER_BYTES) {
        this.fail(Object.assign(new Error('Resposta do servidor POP3 grande demais'), { code: 'EMSGSIZE' }));
        socket.destroy();
        return;
      }
      this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
      this.drain();
    });
    socket.on('timeout', () =>
      this.fail(Object.assign(new Error('O servidor parou de responder'), { code: 'ETIMEDOUT' })),
    );
    socket.on('error', (e) => this.fail(e));
    socket.on('close', () =>
      this.fail(Object.assign(new Error('Conexão encerrada'), { code: 'ECONNRESET' })),
    );
  }

  private fail(error: Error) {
    if (this.closed && !this.pending) return;
    this.failure ??= error;
    const p = this.pending;
    this.pending = null;
    p?.reject(error);
  }

  private drain() {
    const p = this.pending;
    if (!p) return;
    const lineEnd = this.buffer.indexOf(CRLF);
    if (lineEnd === -1) return;
    const status = this.buffer.subarray(0, lineEnd).toString('latin1');
    const ok = status.startsWith('+OK');
    if (!ok || !p.multiline) {
      this.buffer = this.buffer.subarray(lineEnd + 2);
      this.pending = null;
      if (ok) p.resolve({ status, body: Buffer.alloc(0) });
      else p.reject(new Pop3ProtocolError(status.replace(/^-ERR\s*/, '') || 'Erro do servidor'));
      return;
    }
    // Resposta de várias linhas: termina em CRLF . CRLF (o CRLF da linha de status conta).
    const end = this.buffer.indexOf(TERMINATOR, lineEnd);
    if (end === -1) return;
    const body = unstuffDots(this.buffer.subarray(lineEnd + 2, end + 2));
    this.buffer = this.buffer.subarray(end + TERMINATOR.length);
    this.pending = null;
    p.resolve({ status, body });
  }

  private read(multiline: boolean): Promise<{ status: string; body: Buffer }> {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      this.pending = { multiline, resolve, reject };
      this.drain();
    });
  }

  private async command(line: string, multiline = false) {
    if (this.pending) throw new Error('Comando POP3 já em andamento');
    const reply = this.read(multiline);
    this.socket.write(`${line}\r\n`);
    return reply;
  }

  private async startTls(ep: ResolvedEndpoint, options: Pop3ConnectOptions) {
    try {
      await this.command('STLS');
    } catch {
      throw new MailError(
        'TLS_FAILED',
        'O servidor de recebimento (POP3) não oferece conexão segura nesta porta. Use SSL/TLS na porta 995.',
      );
    }
    const plain = this.socket;
    plain.removeAllListeners('data');
    plain.removeAllListeners('timeout');
    plain.removeAllListeners('error');
    plain.removeAllListeners('close');
    const servername = isIP(ep.servername) ? undefined : ep.servername;
    const secure = await new Promise<TLSSocket>((resolve, reject) => {
      const s = tlsConnect({
        socket: plain,
        servername,
        rejectUnauthorized: options.rejectUnauthorized,
        minVersion: 'TLSv1.2',
      });
      s.once('secureConnect', () => resolve(s));
      s.once('error', reject);
    });
    this.socket = secure;
    this.buffer = Buffer.alloc(0);
    secure.setTimeout(SOCKET_TIMEOUT_MS);
    this.attach(secure);
  }

  async login(user: string, password: string) {
    try {
      await this.command(`USER ${user}`);
      await this.command(`PASS ${password}`);
    } catch (e) {
      if (e instanceof Pop3ProtocolError) {
        // Nunca repassa a resposta do servidor, que pode ecoar o usuário.
        throw new Pop3ProtocolError('Login recusado', true);
      }
      throw e;
    }
  }

  async stat(): Promise<{ count: number; size: number }> {
    const { status } = await this.command('STAT');
    const [, count = '0', size = '0'] = status.split(/\s+/);
    return { count: Number(count) || 0, size: Number(size) || 0 };
  }

  /** Número da mensagem nesta sessão → identificador permanente (UIDL). */
  async uidl(): Promise<Map<number, string>> {
    let body: Buffer;
    try {
      ({ body } = await this.command('UIDL', true));
    } catch (e) {
      if (e instanceof Pop3ProtocolError)
        throw new MailError(
          'BAD_REQUEST',
          'O servidor POP3 não informa identificadores das mensagens (UIDL). Use IMAP nesta conta.',
        );
      throw e;
    }
    const map = new Map<number, string>();
    for (const line of body.toString('latin1').split('\r\n')) {
      const m = /^(\d+)\s+(\S+)/.exec(line);
      if (m) map.set(Number(m[1]), m[2]!);
    }
    return map;
  }

  /** Número da mensagem → tamanho em bytes. */
  async list(): Promise<Map<number, number>> {
    const { body } = await this.command('LIST', true);
    const map = new Map<number, number>();
    for (const line of body.toString('latin1').split('\r\n')) {
      const m = /^(\d+)\s+(\d+)/.exec(line);
      if (m) map.set(Number(m[1]), Number(m[2]));
    }
    return map;
  }

  async retr(n: number): Promise<Buffer> {
    return (await this.command(`RETR ${n}`, true)).body;
  }

  async top(n: number, lines: number): Promise<Buffer> {
    return (await this.command(`TOP ${n} ${lines}`, true)).body;
  }

  async dele(n: number) {
    await this.command(`DELE ${n}`);
  }

  /** Encerra a sessão confirmando as exclusões (estado UPDATE da RFC 1939). */
  async quit() {
    if (this.closed) return;
    try {
      await this.command('QUIT');
    } finally {
      this.close();
    }
  }

  /** Fecha sem QUIT: exclusões marcadas nesta sessão são descartadas pelo servidor. */
  close() {
    this.closed = true;
    this.socket.destroy();
  }
}

/** Abre uma sessão POP3, executa `fn` e encerra. Só confirma exclusões se tudo deu certo. */
export async function withPop3<T>(
  config: ServerConfig,
  account: MailAccountConnection,
  fn: (client: Pop3Client) => Promise<T>,
): Promise<T> {
  const ep = await resolveEndpoint(config, account.imap, 'pop3');
  let client: Pop3Client | undefined;
  try {
    client = await Pop3Client.connect(ep, {
      // Sem TLS direto, exige STLS — a senha nunca trafega aberta (exceto em testes locais).
      requireTls: !ep.secure && !config.allowPrivateHosts,
      rejectUnauthorized: !account.allowInvalidCertificate,
    });
    await client.login(ep.user, account.password);
  } catch (e) {
    client?.close();
    throw toMailError(e, 'pop3');
  }
  try {
    const result = await fn(client);
    await client.quit();
    return result;
  } catch (e) {
    client.close();
    throw toMailError(e, 'pop3');
  }
}

function assertInbox(mailbox: string) {
  if (mailbox !== POP3_INBOX)
    throw new MailError('MAILBOX_NOT_FOUND', 'Contas POP3 só têm a caixa de entrada.');
}

export async function pop3Mailboxes(client: Pop3Client): Promise<MailboxInfo[]> {
  const { count } = await client.stat();
  return [
    { path: POP3_INBOX, name: 'INBOX', delimiter: '/', specialUse: 'inbox', total: count, unseen: null },
  ];
}

/** Lista as mensagens (das mais antigas para as mais novas), como o `sync` do IMAP. */
export async function pop3Sync(client: Pop3Client, mailbox: string): Promise<MailResponses['sync']> {
  assertInbox(mailbox);
  const ids = await client.uidl();
  const sizes = await client.list();
  const all = [...ids.entries()].sort((a, b) => a[0] - b[0]);
  const window = all.slice(-MAIL_LIMITS.syncMetadataLimit);
  const seen = new Set<number>();
  const messages: RemoteMessageMeta[] = [];
  for (const [n, uidl] of window) {
    const uid = pop3Uid(uidl);
    if (seen.has(uid)) continue;
    seen.add(uid);
    messages.push({ uid, flags: [], size: sizes.get(n) ?? 0, internalDate: null });
  }
  return {
    uidValidity: 'pop3',
    total: all.length,
    messages,
    truncated: all.length > window.length,
    protocol: 'pop3',
  };
}

/** Número da mensagem nesta sessão para cada identificador pedido. */
async function numbersFor(client: Pop3Client, uids: readonly number[]): Promise<Map<number, number>> {
  const wanted = new Set(uids);
  const byUid = new Map<number, number>();
  for (const [n, uidl] of await client.uidl()) {
    const uid = pop3Uid(uidl);
    if (wanted.has(uid) && !byUid.has(uid)) byUid.set(uid, n);
  }
  return byUid;
}

export async function pop3Fetch(
  client: Pop3Client,
  mailbox: string,
  uids: number[],
): Promise<MailResponses['fetch']> {
  assertInbox(mailbox);
  const numbers = await numbersFor(client, uids);
  const sizes = await client.list();
  const budget = MAIL_LIMITS.maxResponseRawBytes;
  const batch: number[] = [];
  const remaining: number[] = [];
  let used = 0;
  for (const uid of [...new Set(uids)]) {
    const n = numbers.get(uid);
    if (n === undefined) continue; // apagada no servidor nesse meio-tempo
    const size = Math.min(sizes.get(n) ?? 0, budget);
    if (batch.length && used + size > budget) remaining.push(uid);
    else {
      batch.push(uid);
      used += size;
    }
  }
  const messages: FetchedMessage[] = [];
  for (const uid of batch) {
    const n = numbers.get(uid)!;
    const size = sizes.get(n) ?? 0;
    let source: Buffer;
    let trimmed = false;
    if (size > POP3_MAX_FULL_MESSAGE_BYTES) {
      // Grande demais até para baixar: só os cabeçalhos, suficientes para a análise de risco.
      source = Buffer.concat([await client.top(n, 0), Buffer.from('\r\n')]);
      trimmed = true;
    } else {
      source = await client.retr(n);
      if (source.length > budget) {
        source = trimLargeMessage(source, budget);
        trimmed = true;
      }
    }
    messages.push({
      uid,
      flags: [],
      size: size || source.length,
      internalDate: null,
      sourceBase64: source.toString('base64'),
      trimmed,
    });
  }
  return { messages, remaining };
}

/** Ações possíveis no POP3: excluir. Lida/não lida ficam só no navegador. */
export async function pop3Action(
  client: Pop3Client,
  mailbox: string,
  uids: number[],
  action: MailAction,
): Promise<MailResponses['action']> {
  assertInbox(mailbox);
  if (action !== 'delete') throw pop3Unsupported(action);
  const numbers = await numbersFor(client, uids);
  for (const n of numbers.values()) await client.dele(n);
  return { done: numbers.size, movedTo: null };
}

export function pop3Unsupported(action: MailAction): MailError {
  if (action === 'seen' || action === 'unseen')
    return new MailError('BAD_REQUEST', 'POP3 não guarda “lida” no servidor; o app guarda neste navegador.');
  return new MailError(
    'BAD_REQUEST',
    'Contas POP3 não têm pastas no servidor (Spam, Lixeira). Use “Excluir do servidor” ou configure a conta como IMAP.',
  );
}
