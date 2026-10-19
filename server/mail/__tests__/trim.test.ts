// @vitest-environment node
import { trimLargeMessage } from '../trim.js';

it('remove conteúdo de anexos grandes preservando textos e nomes', () => {
  const big = Buffer.alloc(200_000, 'A').toString('base64');
  const raw = [
    'From: a@ex.com',
    'Subject: Com anexo',
    'Content-Type: multipart/mixed; boundary="X"',
    '',
    '--X',
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Corpo do e-mail',
    '--X',
    'Content-Type: application/pdf; name="contrato.pdf"',
    'Content-Disposition: attachment; filename="contrato.pdf"',
    'Content-Transfer-Encoding: base64',
    '',
    big,
    '--X--',
    '',
  ].join('\r\n');
  const out = trimLargeMessage(Buffer.from(raw), 50_000).toString('latin1');
  expect(out.length).toBeLessThan(2000);
  expect(out).toContain('Corpo do e-mail');
  expect(out).toContain('filename="contrato.pdf"');
  expect(out).toContain('x-inspetor-omitido');
  expect(out).toContain('--X--');
});
