import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { IMMUTABLE_CACHE, NO_CACHE } from './headers.js';

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

async function isFile(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

/**
 * Resolve o caminho pedido dentro da pasta do site. Retorna `null` para qualquer tentativa de
 * sair da pasta (`..`, barras invertidas, bytes nulos ou codificação inválida).
 */
export function resolveInside(root: string, urlPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const base = path.resolve(root);
  const target = path.resolve(base, `.${path.posix.normalize(`/${decoded}`)}`);
  return target === base || target.startsWith(base + path.sep) ? target : null;
}

function send(res: ServerResponse, req: IncomingMessage, file: string, size: number, cache: string) {
  res.statusCode = 200;
  res.setHeader('Content-Type', TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream');
  res.setHeader('Content-Length', size);
  res.setHeader('Cache-Control', cache);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(file);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

/**
 * Serve o site gerado pelo Vite (`dist/`). Rotas que não são arquivos devolvem o `index.html`,
 * para o app de página única funcionar ao recarregar qualquer endereço.
 */
export async function serveStatic(
  req: IncomingMessage,
  res: ServerResponse,
  root: string,
  pathname: string,
): Promise<void> {
  // Mapas de código (.map) ficam no build para depuração, mas não são servidos ao público.
  if (pathname.toLowerCase().endsWith('.map')) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Não encontrado.');
    return;
  }
  const target = resolveInside(root, pathname);
  if (target && target !== path.resolve(root) && (await isFile(target))) {
    const { size } = await stat(target);
    const immutable = pathname.startsWith('/assets/');
    send(res, req, target, size, immutable ? IMMUTABLE_CACHE : NO_CACHE);
    return;
  }
  // Um arquivo com extensão que não existe é 404; o resto é rota do app.
  if (target === null || (path.extname(pathname) && !pathname.endsWith('.html'))) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Não encontrado.');
    return;
  }
  const index = path.join(root, 'index.html');
  if (!(await isFile(index))) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('O site ainda não foi gerado. Rode "npm run build".');
    return;
  }
  const { size } = await stat(index);
  send(res, req, index, size, NO_CACHE);
}
