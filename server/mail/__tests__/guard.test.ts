// @vitest-environment node
import { readConfig } from '../config.js';
import { checkAccess, hostMatches, isPrivateAddress, resolveEndpoint } from '../guard.js';

const base = {
  accessCode: null,
  requireAccessCode: false,
  allowedHosts: [] as string[],
  allowPrivateHosts: false,
  crmAllowedHosts: [],
};

describe('proteções do servidor', () => {
  it('bloqueia endereços internos (SSRF)', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '::1',
      'fd00::1',
      '::ffff:10.0.0.1',
    ]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ['8.8.8.8', '200.147.67.142', '2804:14c::1'])
      expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it('recusa localhost e portas fora do padrão em produção', async () => {
    await expect(
      resolveEndpoint(base, { host: 'localhost', port: 993, secure: true, user: 'u' }, 'imap'),
    ).rejects.toMatchObject({ code: 'HOST_NOT_ALLOWED' });
    await expect(
      resolveEndpoint(base, { host: 'localhost', port: 22, secure: true, user: 'u' }, 'imap'),
    ).rejects.toMatchObject({ code: 'HOST_NOT_ALLOWED' });
  });

  it('respeita a lista de servidores permitidos (com curinga)', async () => {
    expect(hostMatches('server01.imobilivre.com.br', ['*.imobilivre.com.br'])).toBe(true);
    expect(hostMatches('imobilivre.com.br', ['*.imobilivre.com.br'])).toBe(true);
    expect(hostMatches('imobilivre.com.br.evil.com', ['*.imobilivre.com.br'])).toBe(false);
    await expect(
      resolveEndpoint(
        { ...base, allowedHosts: ['mail.permitido.com'] },
        { host: 'outro.com', port: 993, secure: true, user: 'u' },
        'imap',
      ),
    ).rejects.toMatchObject({ code: 'HOST_NOT_ALLOWED' });
  });

  it('código de acesso: obrigatório na Vercel, comparação exata', () => {
    expect(readConfig({ VERCEL: '1' } as NodeJS.ProcessEnv).requireAccessCode).toBe(true);
    expect(readConfig({} as NodeJS.ProcessEnv).requireAccessCode).toBe(false);
    expect(() => checkAccess({ ...base, requireAccessCode: true }, 'x')).toThrow(/APP_ACCESS_CODE/);
    const cfg = { ...base, accessCode: 'abc123', requireAccessCode: true };
    expect(() => checkAccess(cfg, 'abc12')).toThrow('Código de acesso inválido');
    expect(() => checkAccess(cfg, 'abc123')).not.toThrow();
  });
});
