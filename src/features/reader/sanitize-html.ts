/**
 * Prepara o HTML do e-mail para exibição segura dentro de um <iframe sandbox>.
 *
 * Camadas de proteção (defesa em profundidade):
 * 1. o iframe não tem `allow-scripts` — scripts nunca executam;
 * 2. elementos ativos/perigosos e atributos `on*` são removidos;
 * 3. links perdem o `href` — inclusive os de SVG/MathML (`href`, `xlink:href`) —; o destino
 *    fica em `title` e na aba Links;
 * 4. imagens/recursos externos são trocados por um pixel vazio, a menos que o usuário permita;
 * 5. uma Content-Security-Policy própria bloqueia qualquer carga de rede restante.
 */

const BLANK_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const REMOTE_CSS_URL = /url\(\s*(['"]?)\s*(https?:|\/\/)[^)]*\)/gi;
const REMOVED_ELEMENTS =
  'script,iframe,object,embed,frame,frameset,base,meta,link,applet,audio,video,source,track,noscript,style,form,input,button,textarea,select,portal,template,svg script,svg foreignObject,svg use,svg animate,svg set,svg animateMotion,svg animateTransform';

const BASE_STYLE =
  'html{background:#fff;color-scheme:light}body{margin:16px;color:#222;font:14px/1.5 Arial,Helvetica,sans-serif;background:#fff;overflow-wrap:anywhere}img{max-width:100%;height:auto}a{cursor:not-allowed}table{max-width:100%}';

export interface SanitizeOptions {
  readonly allowRemoteImages: boolean;
}

function stripRemoteCss(css: string): string {
  return css.replace(REMOTE_CSS_URL, 'none').replace(/@import[^;]*;/gi, '');
}

export function sanitizeEmailHtml(html: string, { allowRemoteImages }: SanitizeOptions): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const styles = Array.from(doc.querySelectorAll('style'), (s) => s.textContent ?? '');
  doc.querySelectorAll(REMOVED_ELEMENTS).forEach((el) => el.remove());

  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || name === 'srcset' || name === 'ping' || name === 'formaction') {
        el.removeAttribute(attr.name);
      } else if (/^\s*(javascript|vbscript):/i.test(attr.value)) {
        el.removeAttribute(attr.name);
      }
    }
    // `localName` pega também <a> dentro de SVG (cujo tagName vem em minúsculas): sem isso, um
    // link em SVG continuaria clicável e abriria o site de golpe dentro do quadro.
    const name = el.localName.toLowerCase();
    const href = el.getAttribute('href') ?? el.getAttribute('xlink:href');
    if (name === 'a' || name === 'area') {
      if (href !== null) {
        el.setAttribute('data-href', href);
        el.setAttribute('title', `Destino real: ${href}`);
      }
      el.removeAttribute('target');
    }
    // Nenhum elemento mantém endereço navegável ou carregável por href.
    el.removeAttribute('href');
    el.removeAttribute('xlink:href');
    el.removeAttributeNS('http://www.w3.org/1999/xlink', 'href');
    if (!allowRemoteImages) {
      const src = el.getAttribute('src');
      if (src && !/^\s*data:/i.test(src)) {
        el.setAttribute('data-blocked-src', src);
        el.setAttribute('src', BLANK_PIXEL);
        if (el.tagName === 'IMG' && !el.getAttribute('alt')) el.setAttribute('alt', '[imagem bloqueada]');
      }
      el.removeAttribute('background');
      const style = el.getAttribute('style');
      if (style) el.setAttribute('style', stripRemoteCss(style));
    }
  });

  const css = styles
    .map((c) => (allowRemoteImages ? c : stripRemoteCss(c)))
    .join('\n')
    .replace(/<\/style/gi, '');
  const imgSrc = allowRemoteImages ? 'data: https:' : 'data:';
  const csp = `default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src ${imgSrc};`;
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${csp}">` +
    `<style>${BASE_STYLE}</style><style>${css}</style></head>` +
    doc.body.outerHTML +
    '</html>'
  );
}
