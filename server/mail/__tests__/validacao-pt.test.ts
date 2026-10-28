// @vitest-environment node
/** Erros de validação da API saem em português (zod 4 com o idioma pt-BR). */
import { handleMailRequest } from '../handlers.js';
import type { ServerConfig } from '../config.js';

const config: ServerConfig = {
  accessCode: 'segredo',
  requireAccessCode: true,
  allowedHosts: [],
  allowPrivateHosts: true,
  crmAllowedHosts: [],
};

it('dado inválido vira mensagem em português, com o campo', async () => {
  const r = await handleMailRequest('domainAge', 'POST', { domains: [] }, 'segredo', config);
  expect(r.status).toBe(400);
  const message = (r.body as { error: { message: string } }).error.message;
  expect(message).toMatch(/^Dados inválidos em “domains”: /);
  expect(message).toMatch(/Pequeno demais/);
});
