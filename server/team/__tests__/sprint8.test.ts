// @vitest-environment node
/**
 * Sprint 8: caixa da equipe com responsável, status e aviso de resposta em duplicidade (PRD-02),
 * notas internas com menções (PRD-03), tema da empresa (PLT-16) e política do cofre (SEC-10).
 */
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Db } from '../../db/db.js';
import { createRequestHandler } from '../../http/app.js';
import type { ServerConfig } from '../../mail/config.js';
import { createMailWatcher } from '../../mail/watch.js';
import { startTestServers, type TestServers } from '../../mail/__tests__/test-servers.js';
import { testDb } from '../../auth/__tests__/pglite.js';
import type { Keyring } from '../../auth/crypto.js';
import { AuthError, createAuthService, type AuthService, type SessionUser } from '../../auth/service.js';
import { createMemoryTeamBus, type TeamBus, type TeamEvent } from '../bus.js';
import { createCompanySettings, deviceComplies } from '../company-settings.js';
import {
  conversationKeyOf,
  createSharedInboxes,
  mentionedUsernames,
  replyConversationKey,
  REPLYING_TTL_MS,
  rotateSharedInboxKeys,
} from '../shared-inboxes.js';
import { conversationRoot } from '../../../src/shared/conversation-key.js';

const LIGHT = { N: 1024, r: 8, p: 1, keylen: 64 } as const;
const IP = '203.0.113.9';
const mail: ServerConfig = {
  accessCode: 'codigo-da-instalacao-123',
  requireAccessCode: true,
  allowedHosts: [],
  allowPrivateHosts: true,
  crmAllowedHosts: [],
};

let db: Db;
let auth: AuthService;
let ring: Keyring;
let bus: TeamBus;
let events: TeamEvent[];
let clock: number;

beforeEach(async () => {
  ({ db } = await testDb());
  ring = { current: randomBytes(32), previous: [] };
  auth = createAuthService(db, { masterKey: ring.current, keyring: ring, passwordParams: LIGHT });
  bus = createMemoryTeamBus();
  events = [];
  clock = Date.parse('2026-10-27T12:00:00Z');
});
afterEach(() => db.close());

async function admin() {
  const { token } = await auth.setup(
    { empresa: 'Exemplo', nome: 'Paula Admin', usuario: 'paula', senha: 'cavalo azul bateria grampo' },
    IP,
  );
  return { token, user: (await auth.session(token))! };
}

async function person(by: SessionUser, usuario: string, cargo: 'gestor' | 'corretor' | 'auditor') {
  const { senhaTemporaria } = await auth.createUser(by, { nome: `Pessoa ${usuario}`, usuario, cargo }, IP);
  const { token } = await auth.login({ usuario, senha: senhaTemporaria }, IP);
  await auth.firstPassword((await auth.session(token))!, 'bonde amarelo trilho 88', IP);
  return { token, user: (await auth.session(token))! };
}

const errorCode = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return 'OK';
  } catch (e) {
    if (e instanceof AuthError) return e.code;
    throw e;
  }
};

const inbox = (port: { imap: number; smtp: number }, membros: string[]) => ({
  rotulo: 'Contato',
  nomeExibicao: 'Imobiliária Exemplo',
  email: 'contato@imobiliaria.test',
  imap: { host: '127.0.0.1', port: port.imap, secure: false, user: 'testuser' },
  smtp: { host: '127.0.0.1', port: port.smtp, secure: false, user: 'testuser' },
  password: 'testpass',
  membros,
});

const KEY = conversationKeyOf('msg-3@test');

describe('chave da conversa', () => {
  it('é a mesma para a mensagem recebida e para a resposta (References / In-Reply-To)', () => {
    expect(conversationRoot({ messageId: '<Msg-3@Test>' })).toBe('msg-3@test');
    expect(replyConversationKey({ inReplyTo: '<msg-3@test>', references: ['<msg-3@test>'] })).toBe(KEY);
    expect(replyConversationKey({ references: '<msg-3@test> <resp-1@test>' })).toBe(KEY);
    expect(replyConversationKey({ inReplyTo: '<msg-3@test>' })).toBe(KEY);
    expect(replyConversationKey({})).toBeNull();
    expect(KEY).toBe(createHash('sha256').update('msg-3@test').digest('hex'));
  });

  it('menções: @usuario no começo, no meio e com pontuação; e-mail não conta', () => {
    expect(mentionedUsernames('@rui veja, e @Ana.Paula: liga pro cliente. ana@x.com não')).toEqual([
      'rui',
      'ana.paula',
    ]);
  });
});

describe('caixa da equipe (PRD-02)', () => {
  it('administrador cria; só quem participa vê e abre; senha cifrada e fora da resposta', async () => {
    const a = await admin();
    const rui = await person(a.user, 'rui', 'corretor');
    const bia = await person(a.user, 'bia', 'corretor');
    const caixas = createSharedInboxes(auth, bus);
    const { id } = await caixas.save(a.user, inbox({ imap: 1, smtp: 2 }, [rui.user.id]), IP);

    expect((await caixas.list(rui.user)).map((c) => c.id)).toEqual([id]);
    expect(await caixas.list(bia.user)).toEqual([]);
    // Administrador vê todas para configurar, mas não participa (e não abre) se não estiver na lista.
    const [forAdmin] = await caixas.list(a.user);
    expect(forAdmin).toMatchObject({ participo: false, membros: [{ usuario: 'rui' }] });
    expect(JSON.stringify(forAdmin)).not.toContain('testpass');
    expect(await errorCode(() => caixas.connection(a.user, id))).toBe('NAO_ENCONTRADO');
    expect(await errorCode(() => caixas.connection(bia.user, id))).toBe('NAO_ENCONTRADO');
    expect((await caixas.connection(rui.user, id)).password).toBe('testpass');

    // Corretor não configura.
    expect(await errorCode(() => caixas.save(rui.user, inbox({ imap: 1, smtp: 2 }, []), IP))).toBe(
      'PROIBIDO',
    );
    // Mudar para onde a senha vai exige a senha de novo.
    const moved = { ...inbox({ imap: 9, smtp: 2 }, [rui.user.id]), id, password: '' };
    expect(await errorCode(() => caixas.save(a.user, moved, IP))).toBe('INVALIDO');

    const { rows } = await db.asOwner.query<Record<string, unknown>>('SELECT * FROM caixas_compartilhadas');
    expect(JSON.stringify(rows)).not.toContain('testpass');
    // A cifra amarra a senha à caixa e à empresa; a rotação recifra sem perder nada.
    const next: Keyring = { current: randomBytes(32), previous: [ring.current] };
    expect(await db.ownerTx((q) => rotateSharedInboxKeys(q, next))).toBe(1);
    const rotated = createSharedInboxes(
      createAuthService(db, {
        masterKey: next.current,
        keyring: { current: next.current, previous: [] },
        passwordParams: LIGHT,
      }),
      bus,
    );
    expect((await rotated.connection(rui.user, id)).password).toBe('testpass');

    const trail = await auth.listAudit(a.user, { acao: 'caixa' }, IP);
    expect(trail.map((t) => t.acao)).toContain('caixa.criada');
  });

  it('status e responsável; quem responde precisa participar; auditor só consulta', async () => {
    const a = await admin();
    const rui = await person(a.user, 'rui', 'corretor');
    const ana = await person(a.user, 'ana', 'corretor');
    const fora = await person(a.user, 'fora', 'corretor');
    const audi = await person(a.user, 'audi', 'auditor');
    bus.subscribe(a.user.empresaId, (e) => events.push(e));
    const caixas = createSharedInboxes(auth, bus, () => clock);
    const { id } = await caixas.save(
      a.user,
      inbox({ imap: 1, smtp: 2 }, [rui.user.id, ana.user.id, audi.user.id]),
      IP,
    );

    const s = await caixas.update(rui.user, id, KEY, { responsavelId: ana.user.id, status: 'andamento' }, IP);
    expect(s).toMatchObject({
      status: 'andamento',
      responsavel: { usuario: 'ana' },
      statusPor: { usuario: 'rui' },
    });
    expect(events).toContainEqual({ tipo: 'conversa', empresa: a.user.empresaId, caixa: id, chave: KEY });
    expect(await errorCode(() => caixas.update(rui.user, id, KEY, { responsavelId: fora.user.id }, IP))).toBe(
      'INVALIDO',
    );
    expect(await errorCode(() => caixas.update(audi.user, id, KEY, { status: 'resolvido' }, IP))).toBe(
      'PROIBIDO',
    );
    expect(await errorCode(() => caixas.update(fora.user, id, KEY, { status: 'resolvido' }, IP))).toBe(
      'NAO_ENCONTRADO',
    );
    // O auditor lê o estado.
    expect((await caixas.conversations(audi.user, id))[0]).toMatchObject({ chave: KEY, status: 'andamento' });
    await caixas.update(ana.user, id, KEY, { status: 'resolvido', responsavelId: null }, IP);
    expect((await caixas.conversations(rui.user, id))[0]).toMatchObject({
      status: 'resolvido',
      responsavel: null,
    });
  });

  it('aviso de resposta em duplicidade: "está respondendo" (vence sozinho) e "já respondeu"', async () => {
    const a = await admin();
    const rui = await person(a.user, 'rui', 'corretor');
    const ana = await person(a.user, 'ana', 'corretor');
    const caixas = createSharedInboxes(auth, bus, () => clock);
    const { id } = await caixas.save(a.user, inbox({ imap: 1, smtp: 2 }, [rui.user.id, ana.user.id]), IP);

    expect((await caixas.replying(rui.user, id, KEY, true)).respondendo).toBeNull();
    expect((await caixas.replying(ana.user, id, KEY, true)).respondendo).toMatchObject({ usuario: 'rui' });
    // O primeiro fica: Ana abrir a resposta não apaga o aviso de que Rui está respondendo.
    expect((await caixas.conversations(ana.user, id))[0]!.respondendo).toMatchObject({ usuario: 'rui' });
    clock += REPLYING_TTL_MS + 1000;
    expect((await caixas.conversations(ana.user, id))[0]!.respondendo).toBeNull();

    await caixas.replying(rui.user, id, KEY, true);
    await caixas.recordReply(rui.user, id, KEY);
    const after = (await caixas.conversations(ana.user, id))[0]!;
    expect(after).toMatchObject({
      status: 'andamento',
      responsavel: { usuario: 'rui' },
      ultimaResposta: { por: { usuario: 'rui' }, em: clock },
      respondendo: null,
    });
  });
});

describe('notas internas e menções (PRD-03)', () => {
  it('nota com @menção avisa só quem participa; ler a conversa marca a menção como lida', async () => {
    const a = await admin();
    const rui = await person(a.user, 'rui', 'corretor');
    const ana = await person(a.user, 'ana', 'corretor');
    const fora = await person(a.user, 'fora', 'corretor');
    const audi = await person(a.user, 'audi', 'auditor');
    bus.subscribe(a.user.empresaId, (e) => events.push(e));
    const caixas = createSharedInboxes(auth, bus);
    const { id } = await caixas.save(
      a.user,
      inbox({ imap: 1, smtp: 2 }, [rui.user.id, ana.user.id, audi.user.id]),
      IP,
    );

    const note = await caixas.addNote(
      rui.user,
      id,
      KEY,
      '@ana cliente quer visitar sábado; @fora e @rui não contam. CPF 123.456.789-00',
      IP,
    );
    expect(note.mencoes.map((m) => m.usuario)).toEqual(['ana']);
    expect(events).toContainEqual(
      expect.objectContaining({
        tipo: 'mencao',
        caixa: id,
        chave: KEY,
        para: [ana.user.id],
        autor: 'Pessoa rui',
      }),
    );
    expect((await caixas.conversations(ana.user, id))[0]).toMatchObject({ notas: 1, mencoesNaoLidas: 1 });
    const pending = await caixas.mentions(ana.user);
    expect(pending).toEqual([
      expect.objectContaining({ caixa: id, chave: KEY, autor: expect.objectContaining({ usuario: 'rui' }) }),
    ]);
    expect(await caixas.mentions(fora.user)).toEqual([]);

    const notes = await caixas.notes(ana.user, id, KEY);
    expect(notes).toEqual([expect.objectContaining({ texto: note.texto, minha: false })]);
    expect(await caixas.mentions(ana.user)).toEqual([]);
    expect(await errorCode(() => caixas.notes(fora.user, id, KEY))).toBe('NAO_ENCONTRADO');

    // Auditor lê, mas não escreve; só quem escreveu apaga.
    expect((await caixas.notes(audi.user, id, KEY)).length).toBe(1);
    expect(await errorCode(() => caixas.addNote(audi.user, id, KEY, 'oi', IP))).toBe('PROIBIDO');
    expect(await errorCode(() => caixas.removeNote(ana.user, note.id, IP))).toBe('NAO_ENCONTRADO');
    await caixas.removeNote(rui.user, note.id, IP);
    expect(await caixas.notes(rui.user, id, KEY)).toEqual([]);

    // O texto da nota não vai para a trilha.
    const trail = await auth.listAudit(a.user, { acao: 'conversa' }, IP);
    expect(trail.map((t) => t.acao)).toEqual(
      expect.arrayContaining(['conversa.nota', 'conversa.nota_apagada']),
    );
    expect(JSON.stringify(trail)).not.toContain('123.456.789');
  });
});

describe('tema da empresa (PLT-16) e política do cofre (SEC-10)', () => {
  const tema = {
    format: 1,
    id: 'exemplo-imoveis',
    name: 'Exemplo Imóveis',
    colors: { light: { primary: '#0b5cad' }, dark: { primary: '#6cb4ff' } },
    brand: { name: 'Exemplo Imóveis' },
  };

  it('só o administrador define o tema; todos recebem; tema inválido é recusado', async () => {
    const a = await admin();
    const rui = await person(a.user, 'rui', 'corretor');
    const gestor = await person(a.user, 'gil', 'gestor');
    bus.subscribe(a.user.empresaId, (e) => events.push(e));
    const empresa = createCompanySettings(auth, bus);
    expect((await empresa.read(rui.user)).tema).toBeNull();
    expect(await errorCode(() => empresa.setTheme(gestor.user, tema, IP))).toBe('PROIBIDO');
    await empresa.setTheme(a.user, tema, IP);
    expect((await empresa.read(rui.user)).tema).toMatchObject({
      id: 'exemplo-imoveis',
      brand: { name: 'Exemplo Imóveis' },
    });
    expect(events).toContainEqual({ tipo: 'empresa', empresa: a.user.empresaId, o: 'tema' });
    expect(
      await errorCode(() =>
        empresa.setTheme(a.user, { ...tema, colors: { light: { primary: 'red;} body{display:none' } } }, IP),
      ),
    ).toBe('INVALIDO');
    await empresa.setTheme(a.user, null, IP);
    expect((await empresa.read(rui.user)).tema).toBeNull();
  });

  it('política: exige cofre e bloqueio máximo; cada navegador informa; relatório de quem cumpre', async () => {
    const a = await admin();
    const rui = await person(a.user, 'rui', 'corretor');
    const ana = await person(a.user, 'ana', 'corretor');
    await person(a.user, 'novo', 'corretor');
    const empresa = createCompanySettings(auth, bus);
    expect(
      await errorCode(() => empresa.setPolicy(rui.user, { exigirCofre: true, bloqueioMaxMin: 15 }, IP)),
    ).toBe('PROIBIDO');
    await empresa.setPolicy(a.user, { exigirCofre: true, bloqueioMaxMin: 15 }, IP);

    expect(
      await empresa.reportVault(rui.user, {
        dispositivo: 'navegador-rui-1',
        navegador: 'Chrome',
        cofre: true,
        bloqueioMin: 5,
      }),
    ).toMatchObject({ cumpre: true, politica: { exigirCofre: true, bloqueioMaxMin: 15 } });
    expect(
      (
        await empresa.reportVault(ana.user, {
          dispositivo: 'navegador-ana-1',
          navegador: 'Firefox',
          cofre: true,
          bloqueioMin: 0,
        })
      ).cumpre,
    ).toBe(false);
    await empresa.reportVault(a.user, { dispositivo: 'navegador-paula', cofre: true, bloqueioMin: 15 });

    const report = await empresa.compliance(a.user);
    const by = Object.fromEntries(report.pessoas.map((p) => [p.usuario, p.situacao]));
    expect(by).toEqual({ paula: 'cumpre', rui: 'cumpre', ana: 'nao-cumpre', novo: 'sem-registro' });
    expect(await errorCode(() => empresa.compliance(rui.user))).toBe('PROIBIDO');

    expect(
      deviceComplies({ exigirCofre: false, bloqueioMaxMin: null }, { cofre: false, bloqueioMin: 0 }),
    ).toBe(true);
    expect(
      deviceComplies({ exigirCofre: true, bloqueioMaxMin: null }, { cofre: false, bloqueioMin: 5 }),
    ).toBe(false);
    expect(deviceComplies({ exigirCofre: true, bloqueioMaxMin: 30 }, { cofre: true, bloqueioMin: 60 })).toBe(
      false,
    );
  });
});

describe('relatório do cofre com navegadores antigos', () => {
  it('só os navegadores usados na última semana contam; sem nenhum recente, vale o mais novo', async () => {
    const a = await admin();
    const rui = await person(a.user, 'rui', 'corretor');
    const empresa = createCompanySettings(auth, bus, () => clock);
    await empresa.setPolicy(a.user, { exigirCofre: true, bloqueioMaxMin: null }, IP);
    // Navegador velho, sem cofre (10 dias atrás); o atual, com cofre.
    await empresa.reportVault(rui.user, { dispositivo: 'navegador-velho', cofre: false, bloqueioMin: 0 });
    clock += 10 * 86_400_000;
    await empresa.reportVault(rui.user, { dispositivo: 'navegador-novo', cofre: true, bloqueioMin: 15 });
    let row = (await empresa.compliance(a.user)).pessoas.find((p) => p.usuario === 'rui')!;
    expect(row.situacao).toBe('cumpre');
    expect(row.navegadores.map((n) => [n.cofre, n.antigo])).toEqual([
      [true, false],
      [false, true],
    ]);
    // Duas semanas sem abrir: vale o mais novo (que cumpre).
    clock += 14 * 86_400_000;
    row = (await empresa.compliance(a.user)).pessoas.find((p) => p.usuario === 'rui')!;
    expect(row.situacao).toBe('cumpre');
  });
});

describe('caixa da equipe pela API HTTP', () => {
  let servers: TestServers;
  let server: Server;
  let base: string;

  beforeEach(async () => {
    servers = await startTestServers();
    const handler = createRequestHandler({
      http: {
        port: 0,
        host: '127.0.0.1',
        staticDir: '/nao-existe',
        trustProxy: false,
        rateLimitPerMinute: 1000,
        maxBodyBytes: 1024 * 1024,
        production: true,
      },
      mail,
      serveSite: false,
      auth,
      bus,
      watcher: createMailWatcher(mail, { lingerMs: 0 }),
    });
    server = createServer((req, res) => void handler(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await servers.close();
  });

  const post = async (path: string, body: unknown, token: string) => {
    const r = await fetch(base + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `__Host-inspetor_sessao=${token}` },
      body: JSON.stringify(body),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- respostas variam por rota
    return { status: r.status, body: (await r.json()) as any };
  };

  it('participante lê e responde pela caixa; a resposta marca a conversa; quem não participa não abre', async () => {
    const a = await admin();
    const rui = await person(a.user, 'rui', 'corretor');
    const bia = await person(a.user, 'bia', 'corretor');
    const saved = await post(
      '/api/auth/caixa-salvar',
      inbox({ imap: servers.imapPort, smtp: servers.smtpPort }, [rui.user.id]),
      a.token,
    );
    expect(saved.status).toBe(200);
    const caixa = saved.body.data.id as string;
    const ref = { caixaServidor: caixa };

    const sync = await post('/api/mail/sync', { account: ref, mailbox: 'INBOX' }, rui.token);
    expect(sync.body).toMatchObject({ ok: true, data: { total: 3 } });
    expect((await post('/api/mail/sync', { account: ref, mailbox: 'INBOX' }, bia.token)).status).toBe(404);
    expect(
      (await post('/api/mail/folder', { account: ref, folder: { do: 'create', name: 'X' } }, rui.token))
        .status,
    ).toBe(403);

    const sent = await post(
      '/api/mail/send',
      {
        account: ref,
        message: {
          fromName: 'Imobiliária Exemplo',
          to: ['z@ex.test'],
          subject: 'Re: Reunião',
          text: 'Confirmado.',
          inReplyTo: '<msg-3@test>',
          references: ['<msg-3@test>'],
        },
      },
      rui.token,
    );
    expect(sent.body.ok).toBe(true);
    expect(servers.received.at(-1)!.from).toBe('contato@imobiliaria.test');

    const states = await post('/api/auth/conversas', { caixa }, rui.token);
    expect(states.body.data).toEqual([
      expect.objectContaining({
        chave: KEY,
        status: 'andamento',
        responsavel: expect.objectContaining({ usuario: 'rui' }),
        ultimaResposta: expect.objectContaining({ por: expect.objectContaining({ usuario: 'rui' }) }),
      }),
    ]);
    const trail = await auth.listAudit(a.user, { acao: 'email.enviado' }, IP);
    expect(trail[0]!.detalhes).toMatchObject({ caixa });
  });

  /** Lê o fluxo SSE e junta os eventos (nome + dados). */
  async function listen(token: string, signal: AbortSignal) {
    const r = await fetch(`${base}/api/eventos`, {
      headers: { cookie: `__Host-inspetor_sessao=${token}` },
      signal,
    });
    const got: { event: string; data: Record<string, unknown> }[] = [];
    const reader = r.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    void (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let i: number;
          while ((i = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, i);
            buffer = buffer.slice(i + 2);
            const event = /^event: (.+)$/m.exec(block)?.[1];
            const data = /^data: (.+)$/m.exec(block)?.[1];
            if (event && data) got.push({ event, data: JSON.parse(data) as Record<string, unknown> });
          }
        }
      } catch {
        /* abortado */
      }
    })();
    return got;
  }
  const until = async (fn: () => boolean) => {
    for (let i = 0; i < 200 && !fn(); i++) await new Promise((r) => setTimeout(r, 25));
    expect(fn()).toBe(true);
  };

  it('avisos em tempo real: nota e menção só para quem participa (e a menção só para quem foi citado)', async () => {
    const a = await admin();
    const rui = await person(a.user, 'rui', 'corretor');
    const ana = await person(a.user, 'ana', 'corretor');
    const bia = await person(a.user, 'bia', 'corretor');
    const caixa = (
      await post(
        '/api/auth/caixa-salvar',
        inbox({ imap: servers.imapPort, smtp: servers.smtpPort }, [rui.user.id, ana.user.id]),
        a.token,
      )
    ).body.data.id as string;
    const abort = new AbortController();
    const forAna = await listen(ana.token, abort.signal);
    const forRui = await listen(rui.token, abort.signal);
    const forBia = await listen(bia.token, abort.signal);
    await until(() => [forAna, forRui, forBia].every((l) => l.some((e) => e.event === 'pronto')));
    expect(forAna.find((e) => e.event === 'pronto')!.data).toMatchObject({ caixas: [caixa] });
    // A caixa da equipe também é vigiada (IMAP IDLE), uma conexão para todos.
    await until(() =>
      forAna.some((e) => e.event === 'estado' && e.data.caixa === true && e.data.estado === 'ouvindo'),
    );

    await post('/api/auth/nota-criar', { caixa, chave: KEY, texto: '@ana pode ligar?' }, rui.token);
    await until(() => forAna.some((e) => e.event === 'mencao'));
    expect(forAna.find((e) => e.event === 'mencao')!.data).toEqual({
      tipo: 'mencao',
      caixa,
      chave: KEY,
      autor: 'Pessoa rui',
    });
    await until(() => forRui.some((e) => e.event === 'nota'));
    expect(forRui.some((e) => e.event === 'mencao')).toBe(false);
    expect(forBia.some((e) => ['nota', 'mencao', 'conversa'].includes(e.event))).toBe(false);
    // Nenhum aviso leva o texto da nota.
    expect(JSON.stringify([...forAna, ...forRui])).not.toContain('pode ligar');
    abort.abort();
  });

  it('tema com logo passa do limite normal de corpo; política e relatório pela API', async () => {
    const a = await admin();
    const logo = `data:image/png;base64,${Buffer.alloc(150_000, 1).toString('base64')}`;
    const tema = { format: 1, id: 'com-logo', name: 'Com logo', colors: {}, brand: { name: 'X', logo } };
    const r = await post('/api/auth/empresa-tema', { tema }, a.token);
    expect(r.body).toMatchObject({ ok: true, data: { tema: { id: 'com-logo' } } });
    expect((await post('/api/auth/empresa', {}, a.token)).body.data.tema.brand.logo).toBe(logo);
    await post('/api/auth/empresa-politica', { exigirCofre: true, bloqueioMaxMin: 30 }, a.token);
    expect(
      (
        await post(
          '/api/auth/cofre-situacao',
          { dispositivo: 'abcdefgh12', cofre: false, bloqueioMin: 0 },
          a.token,
        )
      ).body.data,
    ).toMatchObject({ cumpre: false });
    expect((await post('/api/auth/cofre-relatorio', {}, a.token)).body.data.pessoas[0]).toMatchObject({
      situacao: 'nao-cumpre',
    });
  });
});
