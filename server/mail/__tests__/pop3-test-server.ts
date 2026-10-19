import { readFileSync } from 'node:fs';
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import path from 'node:path';
import { createServer as createTlsServer, TLSSocket } from 'node:tls';

const fixture = (name: string) => readFileSync(path.join(import.meta.dirname, 'fixtures', name));
export const TEST_TLS = { key: fixture('test-key.pem'), cert: fixture('test-cert.pem') };

export interface Pop3TestMessage {
  readonly uidl: string;
  readonly raw: string;
}

export interface Pop3TestServer {
  readonly port: number;
  /** Mensagens que continuam na caixa (exclusões só valem depois do QUIT). */
  readonly messages: Pop3TestMessage[];
  /** Comandos recebidos, com a senha mascarada. */
  readonly commands: string[];
  close(): Promise<void>;
}

export interface Pop3TestOptions {
  readonly messages: Pop3TestMessage[];
  /** `tls`: TLS direto (porta 995); `stls`: aceita STLS; `plain`: recusa STLS. */
  readonly mode?: 'plain' | 'tls' | 'stls';
  readonly user?: string;
  readonly password?: string;
  readonly supportsUidl?: boolean;
}

const stuff = (raw: string) =>
  raw
    .split('\r\n')
    .map((l) => (l.startsWith('.') ? `.${l}` : l))
    .join('\r\n');

/** Servidor POP3 de teste, só para os testes automatizados. */
export async function startPop3TestServer(options: Pop3TestOptions): Promise<Pop3TestServer> {
  const mode = options.mode ?? 'plain';
  const messages = [...options.messages];
  const commands: string[] = [];
  const user = options.user ?? 'testuser';
  const password = options.password ?? 'testpass';

  const session = (initial: Socket | TLSSocket) => {
    let socket: Socket | TLSSocket = initial;
    let authed = false;
    let givenUser = '';
    const deleted = new Set<number>();
    let buf = '';
    const send = (s: string) => socket.write(`${s}\r\n`);
    const msg = (n: number) =>
      n >= 1 && n <= messages.length && !deleted.has(n) ? messages[n - 1] : undefined;
    const live = () => messages.map((m, i) => [i + 1, m] as const).filter(([n]) => !deleted.has(n));

    const onLine = (line: string) => {
      const [cmd = '', ...args] = line.split(' ');
      const verb = cmd.toUpperCase();
      commands.push(verb === 'PASS' ? 'PASS ***' : line);
      if (verb === 'CAPA')
        return send('+OK\r\nUSER\r\nUIDL\r\nTOP\r\n' + (mode === 'stls' ? 'STLS\r\n.' : '.'));
      if (verb === 'STLS') {
        if (mode !== 'stls' || socket instanceof TLSSocket) return send('-ERR STLS indisponível');
        send('+OK Comece o TLS');
        socket.removeAllListeners('data');
        socket = new TLSSocket(socket, { isServer: true, ...TEST_TLS });
        socket.on('data', onData);
        return;
      }
      if (verb === 'USER') {
        givenUser = args.join(' ');
        return send('+OK');
      }
      if (verb === 'PASS') {
        if (givenUser === user && args.join(' ') === password) {
          authed = true;
          return send('+OK Logado');
        }
        return send(`-ERR [AUTH] Senha inválida para ${givenUser}`);
      }
      if (verb === 'QUIT') {
        if (authed) {
          for (const n of [...deleted].sort((a, b) => b - a)) messages.splice(n - 1, 1);
        }
        send('+OK Tchau');
        return socket.end();
      }
      if (!authed) return send('-ERR Faça login antes');
      const n = Number(args[0]);
      switch (verb) {
        case 'STAT': {
          const l = live();
          return send(`+OK ${l.length} ${l.reduce((t, [, m]) => t + Buffer.byteLength(m.raw), 0)}`);
        }
        case 'UIDL':
          if (options.supportsUidl === false) return send('-ERR UIDL não suportado');
          return send(
            `+OK\r\n${live()
              .map(([i, m]) => `${i} ${m.uidl}\r\n`)
              .join('')}.`,
          );
        case 'LIST':
          return send(
            `+OK\r\n${live()
              .map(([i, m]) => `${i} ${Buffer.byteLength(m.raw)}\r\n`)
              .join('')}.`,
          );
        case 'RETR': {
          const m = msg(n);
          return m ? send(`+OK\r\n${stuff(m.raw)}\r\n.`) : send('-ERR Mensagem não existe');
        }
        case 'TOP': {
          const m = msg(n);
          if (!m) return send('-ERR Mensagem não existe');
          const [head] = m.raw.split('\r\n\r\n');
          return send(`+OK\r\n${stuff(head!)}\r\n.`);
        }
        case 'DELE':
          if (!msg(n)) return send('-ERR Mensagem não existe');
          deleted.add(n);
          return send('+OK Marcada');
        case 'RSET':
          deleted.clear();
          return send('+OK');
        case 'NOOP':
          return send('+OK');
        default:
          return send('-ERR Comando desconhecido');
      }
    };

    function onData(chunk: Buffer) {
      buf += chunk.toString('latin1');
      let i: number;
      while ((i = buf.indexOf('\r\n')) !== -1) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        onLine(line);
      }
    }
    socket.on('data', onData);
    socket.on('error', () => undefined);
    send('+OK POP3 de teste pronto');
  };

  const server: Server = mode === 'tls' ? createTlsServer(TEST_TLS, session) : createServer(session);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as AddressInfo).port,
    messages,
    commands,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
