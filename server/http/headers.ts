/**
 * Cabeçalhos de segurança enviados em todas as respostas do servidor próprio.
 * São os mesmos do `vercel.json` (um teste garante que os dois não se separem).
 *
 * - CSP sem `unsafe-eval` e só scripts do próprio site; imagens externas só por https
 *   (e só quando a pessoa pede para mostrar imagens de um e-mail).
 * - COOP/CORP isolam a janela e os arquivos do app de outros sites (OWASP ASVS 5.0, V3).
 * - O HSTS é enviado pelo Caddy (servidor próprio) e pela Vercel, que terminam o HTTPS.
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), bluetooth=(), display-capture=(), browsing-topics=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Permitted-Cross-Domain-Policies': 'none',
  'Origin-Agent-Cluster': '?1',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; frame-src 'self' blob: data:; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

/** Arquivos com hash no nome (gerados pelo Vite em /assets) nunca mudam. */
export const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable';

/** O index.html e as respostas da API não podem ficar em cache. */
export const NO_CACHE = 'no-cache';
export const NO_STORE = 'no-store';
