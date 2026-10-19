// @vitest-environment node
/** Parte do e-mail montado (texto, HTML ou a logo), decodificada. Sem depender do leitor do app. */
function part(raw: string, type: string): { headers: string; body: string } | null {
  const boundary = /boundary="?([^";\r\n]+)"?/i.exec(raw)?.[1];
  const chunks = boundary
    ? raw.split(new RegExp(`--${boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
    : [raw];
  for (const c of chunks.flatMap((c) => {
    const inner = /boundary="?([^";\r\n]+)"?/i.exec(c)?.[1];
    return inner ? c.split(`--${inner}`) : [c];
  })) {
    const [headers, ...rest] = c.split(/\r?\n\r?\n/);
    if (!headers || !new RegExp(`content-type:\\s*${type}`, 'i').test(headers)) continue;
    let body = rest.join('\n\n');
    if (/quoted-printable/i.test(headers))
      body = Buffer.from(
        body
          .replace(/=\r?\n/g, '')
          .replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))),
        'latin1',
      ).toString('utf8');
    else if (/base64/i.test(headers) && !type.startsWith('image'))
      body = Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8');
    return { headers, body };
  }
  return null;
}
import { buildMessage, signatureHtml } from '../smtp.js';

const PNG_1x1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const account = {
  email: 'paula@exemplo.com.br',
  password: 'x',
  imap: { host: 'imap.exemplo.com.br', port: 993, secure: true, user: 'paula' },
  smtp: { host: 'smtp.exemplo.com.br', port: 465, secure: true, user: 'paula' },
  allowInvalidCertificate: false,
};

it('logo entra embutida (cid) logo depois da assinatura; o texto continua igual; nada vira HTML', async () => {
  const text = 'Olá <script>x</script>\n\n-- \nPaula\nImobiliária Exemplo\n\nEm 16/10, Ana escreveu:\n> oi';
  const end = text.indexOf('\n\nEm 16/10');
  const built = await buildMessage(account as never, {
    fromName: 'Paula',
    to: ['ana@cliente.com.br'],
    cc: [],
    bcc: [],
    subject: 'Proposta',
    text,
    attachments: [],
    signature: {
      start: text.indexOf('\n\n-- '),
      end,
      logo: { contentType: 'image/png', contentBase64: PNG_1x1 },
    },
  });
  const raw = built.raw.toString('utf8');
  expect(raw).toMatch(/Content-ID: <logo@inspetor>/i);
  expect(raw).toMatch(/Content-Disposition: inline/i);
  expect(part(raw, 'text/plain')!.body.replace(/\r\n/g, '\n').trim()).toBe(text.trim());
  const html = part(raw, 'text/html')!.body;
  expect(html).toContain('src="cid:logo@inspetor"');
  expect(html).not.toContain('<script>');
  expect(html).toContain('&lt;script&gt;');
  expect(html).not.toMatch(/src="https?:/);
  const logo = part(raw, 'image/png')!;
  expect(logo.headers).toMatch(/Content-ID: <logo@inspetor>/i);
  // a logo fica depois da assinatura e antes do texto citado
  expect(html.indexOf('Imobiliária Exemplo')).toBeLessThan(html.indexOf('cid:logo'));
  expect(html.indexOf('cid:logo')).toBeLessThan(html.indexOf('Ana escreveu'));
});

it('sem logo, a mensagem segue só em texto', async () => {
  const built = await buildMessage(account as never, {
    to: ['ana@cliente.com.br'],
    cc: [],
    bcc: [],
    subject: 'Oi',
    text: 'Oi',
    attachments: [],
  });
  expect(part(built.raw.toString('utf8'), 'text/html')).toBeNull();
});

it('o texto alternativo da logo é escapado', () => {
  expect(signatureHtml('a', 1, 'Logo de "X" <b>')).toContain('alt="Logo de &quot;X&quot; &lt;b&gt;"');
});
