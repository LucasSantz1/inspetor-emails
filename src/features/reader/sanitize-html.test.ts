import { sanitizeEmailHtml } from './sanitize-html';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

describe('sanitizeEmailHtml', () => {
  const dirty =
    '<style>.x{background:url(https://rastreio.com/a.png)}</style>' +
    '<p onclick="alert(1)" style="background:url(http://x.com/b.png)">Olá</p>' +
    '<script>alert(1)</script><iframe src="https://mal.com"></iframe>' +
    '<a href="https://golpe.com/login" target="_blank">Clique</a>' +
    '<a href="javascript:alert(1)">js</a>' +
    '<img src="https://rastreio.com/pixel.gif" width="1"><img src="data:image/png;base64,AAAA">' +
    '<form action="https://golpe.com"><input name="senha"></form>';

  it('remove scripts, iframes, formulários e eventos', () => {
    const out = parse(sanitizeEmailHtml(dirty, { allowRemoteImages: false }));
    expect(out.querySelector('script, iframe, form, input')).toBeNull();
    expect(out.querySelector('[onclick]')).toBeNull();
  });

  it('desativa links preservando o destino', () => {
    const out = parse(sanitizeEmailHtml(dirty, { allowRemoteImages: false }));
    const links = out.querySelectorAll('a');
    links.forEach((a) => expect(a.hasAttribute('href')).toBe(false));
    expect(links[0]!.getAttribute('data-href')).toBe('https://golpe.com/login');
    expect(links[0]!.hasAttribute('target')).toBe(false);
  });

  it('bloqueia imagens e CSS externos por padrão, mantendo imagens embutidas', () => {
    const html = sanitizeEmailHtml(dirty, { allowRemoteImages: false });
    expect(html).not.toMatch(/\ssrc="https?:/);
    expect(html).not.toContain('url(https://rastreio.com');
    expect(html).not.toContain('http://x.com');
    expect(html).toContain('img-src data:;');
    const imgs = parse(html).querySelectorAll('img');
    expect(imgs[0]!.getAttribute('data-blocked-src')).toBe('https://rastreio.com/pixel.gif');
    expect(imgs[1]!.getAttribute('src')).toBe('data:image/png;base64,AAAA');
  });

  it('permite imagens externas só quando autorizado', () => {
    const html = sanitizeEmailHtml(dirty, { allowRemoteImages: true });
    expect(parse(html).querySelector('img')!.getAttribute('src')).toBe('https://rastreio.com/pixel.gif');
    expect(html).toContain('img-src data: https:;');
  });

  it('não permite fechar a tag <style> pelo conteúdo', () => {
    const html = sanitizeEmailHtml('<style>a{}</style ><style>b{}</style>', { allowRemoteImages: false });
    expect(html.match(/<\/style>/g)!.length).toBe(2);
  });
});
