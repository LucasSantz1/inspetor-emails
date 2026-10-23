export interface LeadDraft {
  readonly name: string;
  readonly email: string;
  readonly message: string;
}

/** Nome exibido no "De" sem aspas e sem o próprio endereço; sem nome, a parte antes do @. */
export function senderName(displayName: string | undefined, address: string): string {
  const clean = (displayName ?? '').replace(/^["'\s]+|["'\s]+$/g, '').trim();
  if (clean && !clean.includes('@')) return clean.slice(0, 120);
  const local = address.split('@')[0] ?? address;
  return (
    local
      .replace(/[._-]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .trim() || address
  );
}
