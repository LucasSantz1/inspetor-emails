import { buildEml } from '@/test/eml-builder';
import { parseEmail } from '../parse-email.js';

describe('parseEmail', () => {
  it('extrai cabeçalhos, corpo e anexos', () => {
    const email = parseEmail(
      buildEml({
        from: '=?UTF-8?Q?Consultoria_TMathea=C3=A7o?= <consultoria@xn--tmatheao-y0a.com.br>',
        subject: 'Proposta',
        text: 'Olá, segue proposta.',
        attachments: [{ name: 'proposta.pdf', mimeType: 'application/pdf', content: 'conteúdo' }],
      }),
      'arquivo.eml',
    );
    expect(email.looksLikeEmail).toBe(true);
    expect(email.from).toEqual({
      name: 'Consultoria TMatheaço',
      address: 'consultoria@xn--tmatheao-y0a.com.br',
      domain: 'xn--tmatheao-y0a.com.br',
    });
    expect(email.fromDomain.unicode).toBe('tmatheaço.com.br');
    expect(email.text).toBe('Olá, segue proposta.');
    expect(email.attachments).toEqual([
      {
        name: 'proposta.pdf',
        mimeType: 'application/pdf',
        size: new TextEncoder().encode('conteúdo').length,
      },
    ]);
  });

  it('gera texto a partir do HTML e lista links com alertas', () => {
    const email = parseEmail(
      buildEml({
        html:
          '<p>Clique</p><a href="http://192.168.0.10/login">www.bancodobrasil.com.br</a>' +
          '<a href="https://x.host.secureserver.net/a">baixar</a><img src="https://t.ex.com/p.gif" width="1" height="1">',
      }),
      'x.eml',
    );
    expect(email.textDerivedFromHtml).toBe(true);
    expect(email.text).toContain('Clique');
    expect(email.links).toHaveLength(2);
    expect(email.links[0]!.flags).toEqual(expect.arrayContaining(['ip', 'text-mismatch']));
    expect(email.links[1]!.flags).toContain('generic-host');
    expect(email.remoteImageCount).toBe(1);
    expect(email.trackingPixelCount).toBe(1);
  });

  it('usa a data do nome do arquivo Maildir quando não há cabeçalho Date', () => {
    const email = parseEmail(buildEml({ date: '', text: 'x' }), '1784721847.M380488P4287.server01,S=1:2,');
    expect(email.dateSource).toBe('filename');
    expect(email.date?.toISOString()).toBe('2026-07-22T12:04:07.000Z');
  });

  it('marca arquivos que não são e-mail', () => {
    const email = parseEmail(
      new TextEncoder().encode('apenas um texto qualquer\nsem cabeçalhos'),
      'nota.txt',
    );
    expect(email.looksLikeEmail).toBe(false);
  });
});
