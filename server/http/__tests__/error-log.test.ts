// @vitest-environment node
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ServerConfig } from '../../mail/config.js';
import { handleMailRequest } from '../../mail/handlers.js';
import {
  buildErrorReport,
  createErrorRef,
  scrubMessage,
  scrubStack,
} from '../../../src/shared/error-report.js';
import { createRequestHandler } from '../app.js';
import { reportServerError, setErrorSink } from '../error-log.js';

describe('erros com contexto e sem dados pessoais (PLT-04)', () => {
  let lines: string[];
  let previous: ReturnType<typeof setErrorSink>;
  beforeEach(() => {
    lines = [];
    previous = setErrorSink((l) => lines.push(l));
  });
  afterEach(() => setErrorSink(previous));

  it('código curto e legível', () => {
    expect(createErrorRef('E')).toMatch(/^E-[0-9A-F]{8}$/);
    expect(createErrorRef('C')).toMatch(/^C-[0-9A-F]{8}$/);
    expect(createErrorRef('E')).not.toBe(createErrorRef('E'));
  });

  it('a mensagem perde e-mails, endereços, IPs, documentos, chaves e textos citados', () => {
    // Chave "sk_live_…" inventada: o teste confere que o registro de erros apaga chaves.
    const fakeKey = 'sk_live_AbCdEfGhIjKlMnOpQrStUvWx'; // nosemgrep
    const msg = scrubMessage(
      `Falha ao ler "Proposta do apto 302" de joao.silva@cliente.com.br via https://crm.exemplo.com/api?token=abc em 10.0.0.12; CPF 123.456.789-09; chave ${fakeKey}`,
    );
    expect(msg).not.toMatch(/joao|cliente\.com|crm\.exemplo|10\.0\.0\.12|123\.456|sk_live|Proposta/);
    expect(msg).toContain('<e-mail>');
    expect(msg).toContain('<endereço>');
    expect(msg).toContain('<número>');
    expect(scrubMessage('x'.repeat(500)).length).toBeLessThanOrEqual(241);
  });

  it('a pilha guarda só arquivo:linha:coluna', () => {
    const stack =
      'TypeError: x\n    at parseThing (https://app.exemplo.com.br/assets/index-abc.js?v=1:10:20)\n    at /srv/app/dist-server/server/mail/imap.js:5:7';
    expect(scrubStack(stack)).toEqual(['parseThing index-abc.js:10:20', 'imap.js:5:7']);
  });

  it('o registro é uma linha JSON com código, rota e classe, sem o conteúdo', () => {
    const ref = reportServerError(
      'mail/fetch',
      new TypeError('Corpo de maria@ex.com.br inválido'),
      'INTERNAL',
    );
    const entry = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(entry).toMatchObject({
      tipo: 'erro',
      ref,
      onde: 'mail/fetch',
      classe: 'TypeError',
      codigo: 'INTERNAL',
    });
    expect(lines[0]).not.toContain('maria');
  });

  it('erro inesperado na API devolve código para o suporte e registra o mesmo código', async () => {
    const config = {
      accessCode: '',
      allowedHosts: [],
      allowPrivateHosts: false,
      crmAllowedHosts: [],
      get requireAccessCode(): boolean {
        throw new TypeError('quebrou lendo senha=segredo123 de ana@ex.com.br');
      },
    } as unknown as ServerConfig;
    const result = await handleMailRequest('verify', 'POST', {}, undefined, config);
    expect(result.status).toBe(500);
    const body = result.body as { ok: false; error: { code: string; ref?: string } };
    expect(body.error.code).toBe('INTERNAL');
    expect(body.error.ref).toMatch(/^E-/);
    expect(lines.join('\n')).toContain(body.error.ref!);
    expect(lines.join('\n')).not.toMatch(/segredo123|ana@/);
  });

  it('erros esperados (senha errada, dados inválidos) não poluem o registro', async () => {
    const config: ServerConfig = {
      accessCode: 'codigo',
      requireAccessCode: true,
      allowedHosts: [],
      allowPrivateHosts: false,
      crmAllowedHosts: [],
    };
    const result = await handleMailRequest('verify', 'POST', {}, 'errado', config);
    expect(result.status).toBe(401);
    expect(lines).toHaveLength(0);
  });

  it('o servidor HTTP responde 500 com código quando a rota quebra', async () => {
    const handler = createRequestHandler({
      http: {
        port: 0,
        host: '127.0.0.1',
        staticDir: '/nao-existe',
        trustProxy: false,
        rateLimitPerMinute: 100,
        maxBodyBytes: 1024,
        production: false,
      },
      mail: {
        accessCode: '',
        requireAccessCode: false,
        allowedHosts: [],
        allowPrivateHosts: false,
        crmAllowedHosts: [],
      },
      version: 'teste',
      accessGate: {
        check() {
          throw new Error('falha interna com cpf 111.222.333-44');
        },
      } as never,
    });
    const server: Server = createServer((req, res) => void handler(req, res));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/mail/connect`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      const body = (await res.json()) as { error: { code: string; ref: string; message: string } };
      expect(res.status).toBe(500);
      expect(body.error.ref).toMatch(/^E-/);
      expect(body.error.message).not.toContain('cpf');
      expect(lines.some((l) => l.includes(body.error.ref))).toBe(true);
      expect(lines.join('')).not.toContain('111.222');
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  it('relatório monta sem erro mesmo com valores estranhos', () => {
    expect(buildErrorReport('E-1', 'x', null).classe).toBe('object');
    expect(buildErrorReport('E-1', 'x', 'texto solto').mensagem).toBe('texto solto');
  });
});
