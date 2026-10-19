/**
 * Endereço seguro para usar em `href`/`src` vindo de fora (CRM, e-mail, arquivo): só http(s).
 * Bloqueia `javascript:`, `data:`, `vbscript:` e afins, que executariam código ao clicar.
 * O servidor já filtra os links do CRM; esta checagem é a segunda camada, no navegador.
 */
export function safeExternalUrl(value: string | undefined | null): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}
