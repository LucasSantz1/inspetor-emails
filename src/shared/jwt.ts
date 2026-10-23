/**
 * Validade de um token JWT (campo `exp`), sem conferir a assinatura: serve só para avisar na tela
 * quando o token vai vencer. Funciona no navegador e no Node (usa `atob`).
 */
export function jwtExpiry(token: string): number | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const b64 = part
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(part.length / 4) * 4, '=');
    const json = decodeURIComponent(
      Array.from(atob(b64), (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`).join(''),
    );
    const payload = JSON.parse(json) as { exp?: unknown };
    return typeof payload.exp === 'number' && payload.exp > 0 ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}
