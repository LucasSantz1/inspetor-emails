/**
 * Canal de eventos do navegador (PLT-09): `GET /api/eventos`, em Server-Sent Events.
 *
 * Só com o login da equipe: a conexão usa o cookie de sessão (SameSite=Strict) e confere o cargo.
 * Enquanto a aba está aberta, o servidor vigia a Caixa de Entrada de cada conta IMAP da pessoa
 * (`server/mail/watch.ts`) e manda um aviso curto quando chega e-mail. A sessão é conferida de
 * novo a cada poucos minutos: quem sai, é desativado ou perde a sessão para de receber na hora.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { MailAccounts } from '../auth/mail-accounts.js';
import type { AuthService, SessionUser } from '../auth/service.js';
import { pode } from '../../src/shared/permissions.js';
import { WatchLimitError, type MailWatcher, type WatchEvent } from '../mail/watch.js';
import type { TeamBus, TeamEvent } from '../team/bus.js';
import type { SharedInboxes } from '../team/shared-inboxes.js';
import { NO_STORE } from './headers.js';

export interface EventsOptions {
  readonly auth: AuthService;
  readonly contas: MailAccounts;
  readonly watcher: MailWatcher;
  readonly token: string | undefined;
  /** Abas abertas ao mesmo tempo por pessoa (padrão 8). */
  readonly maxStreamsPerUser?: number;
  /** Comentário a cada tantos ms, para proxies não fecharem a conexão parada. */
  readonly heartbeatMs?: number;
  /** De quanto em quanto tempo a sessão é conferida de novo. */
  readonly recheckMs?: number;
  /** Caixa da equipe e avisos da equipe (PRD-02, PRD-03, PLT-16, SEC-10). */
  readonly caixas?: SharedInboxes;
  readonly bus?: TeamBus;
}

const streams = new Map<string, number>();

function reject(res: ServerResponse, status: number, code: string, message: string) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', NO_STORE);
  res.end(JSON.stringify({ ok: false, error: { code, message } }));
}

export async function handleEvents(req: IncomingMessage, res: ServerResponse, options: EventsOptions) {
  if (req.method !== 'GET') return reject(res, 405, 'BAD_REQUEST', 'Use GET.');
  if (String(req.headers['sec-fetch-site'] ?? '').toLowerCase() === 'cross-site')
    return reject(res, 403, 'ACCESS_DENIED', 'Pedido de outro site recusado.');
  const user: SessionUser | null = await options.auth.session(options.token);
  if (!user) return reject(res, 401, 'LOGIN_REQUIRED', 'Sua sessão terminou. Entre de novo.');
  if (user.trocarSenha) return reject(res, 403, 'TROCAR_SENHA', 'Crie a sua senha antes de continuar.');
  if (!pode(user.cargo, 'email.ler'))
    return reject(res, 403, 'PROIBIDO', 'Seu cargo não permite ler e-mails.');
  const open = streams.get(user.id) ?? 0;
  if (open >= (options.maxStreamsPerUser ?? 8))
    return reject(res, 429, 'RATE_LIMITED', 'Abas demais abertas. Feche alguma e recarregue.');
  streams.set(user.id, open + 1);

  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-transform');
  res.setHeader('Connection', 'keep-alive');
  // Proxies (nginx) não devem segurar os eventos em buffer.
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  let ended = false;
  const send = (event: string, data: unknown) => {
    if (!ended) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  const stops: (() => void)[] = [];
  const timers: NodeJS.Timeout[] = [];

  const finish = () => {
    if (ended) return;
    ended = true;
    for (const t of timers) clearInterval(t);
    for (const stop of stops) stop();
    const n = (streams.get(user.id) ?? 1) - 1;
    if (n > 0) streams.set(user.id, n);
    else streams.delete(user.id);
    res.end();
  };
  req.on('close', finish);
  res.on('error', finish);

  // Se a conexão cair, o navegador tenta de novo em 5 s.
  res.write('retry: 5000\n\n');

  const accounts = (await options.contas.list(user)).filter((a) => a.protocol === 'imap');
  const watched: string[] = [];
  for (const a of accounts) {
    try {
      stops.push(
        options.watcher.subscribe(
          user.id,
          a.id,
          () => options.contas.connection(user, a.id),
          (e: WatchEvent) => send(e.tipo, e),
        ),
      );
      watched.push(a.id);
    } catch (e) {
      if (!(e instanceof WatchLimitError)) throw e;
      send('estado', { tipo: 'estado', conta: a.id, estado: 'parado' });
    }
  }
  // Caixas da equipe: uma conexão IDLE por caixa, dividida por todas as pessoas que participam.
  let memberOf = new Set<string>();
  const sharedStops = new Map<string, () => void>();
  const watchShared = async () => {
    if (!options.caixas) return;
    const ids = await options.caixas.memberOf(user).catch(() => [...memberOf]);
    memberOf = new Set(ids);
    for (const [id, stop] of sharedStops)
      if (!memberOf.has(id)) {
        stop();
        sharedStops.delete(id);
      }
    for (const id of ids) {
      if (sharedStops.has(id) || ended) continue;
      try {
        sharedStops.set(
          id,
          options.watcher.subscribe(
            `caixa:${user.empresaId}`,
            id,
            () => options.caixas!.connection(user, id),
            (e: WatchEvent) => send(e.tipo, { ...e, caixa: true }),
          ),
        );
      } catch (e) {
        if (!(e instanceof WatchLimitError)) throw e;
        send('estado', { tipo: 'estado', conta: id, estado: 'parado', caixa: true });
      }
    }
  };
  stops.push(() => {
    for (const stop of sharedStops.values()) stop();
    sharedStops.clear();
  });
  await watchShared();
  if (options.bus) {
    // Só ids: quem recebe busca o resto pela API (com as permissões de sempre).
    stops.push(
      options.bus.subscribe(user.empresaId, (e: TeamEvent) => {
        switch (e.tipo) {
          case 'conversa':
          case 'nota':
            if (memberOf.has(e.caixa)) send(e.tipo, { tipo: e.tipo, caixa: e.caixa, chave: e.chave });
            return;
          case 'mencao':
            if (e.para.includes(user.id) && memberOf.has(e.caixa))
              send('mencao', { tipo: 'mencao', caixa: e.caixa, chave: e.chave, autor: e.autor });
            return;
          case 'caixas':
            void watchShared().then(() => send('caixas', { tipo: 'caixas' }));
            return;
          case 'empresa':
            send('empresa', { tipo: 'empresa', o: e.o });
            return;
        }
      }),
    );
  }
  send('pronto', { contas: watched, caixas: [...memberOf] });

  timers.push(setInterval(() => !ended && res.write(': ping\n\n'), options.heartbeatMs ?? 25_000));
  timers.push(
    setInterval(
      () => {
        void options.auth
          .session(options.token, { touch: false })
          .then((again) => {
            if (again?.id === user.id && !again.trocarSenha) return;
            send('sessao', { motivo: 'encerrada' });
            finish();
          })
          .catch(() => undefined);
      },
      options.recheckMs ?? 5 * 60_000,
    ),
  );
  for (const t of timers) t.unref?.();
}
