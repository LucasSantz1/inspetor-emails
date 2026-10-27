/**
 * Chave da conversa na caixa da equipe (PRD-02).
 *
 * Uma conversa é identificada pelo Message-ID da primeira mensagem: o primeiro de `References`,
 * senão o `In-Reply-To`, senão o próprio Message-ID. O servidor guarda só um resumo SHA-256 dele
 * (a `chave`), calculado igual no navegador (WebCrypto) e no servidor (node:crypto), para que a
 * resposta enviada pelo app caia na mesma conversa da mensagem recebida.
 */

/** "<ABC@Host>" → "abc@host". Vazio quando não parece um Message-ID. */
export function normalizeMessageId(raw: string | undefined | null): string {
  const s = (raw ?? '').trim().replace(/^<+/, '').replace(/>+$/, '').trim().toLowerCase();
  return s.length >= 3 && s.length <= 998 && !/\s/.test(s) ? s : '';
}

/** Os Message-IDs de um cabeçalho References (ou In-Reply-To), na ordem. */
export function messageIdsIn(header: string | undefined | null): string[] {
  return [...(header ?? '').matchAll(/<([^<>\s]+)>/g)].map((m) => normalizeMessageId(m[1])).filter(Boolean);
}

export interface ThreadHeaders {
  readonly messageId?: string | null;
  readonly inReplyTo?: string | null;
  /** Cabeçalho inteiro ("<a> <b>") ou a lista já separada. */
  readonly references?: string | readonly string[] | null;
}

/** Message-ID que identifica a conversa (já normalizado) ou vazio. */
export function conversationRoot(h: ThreadHeaders): string {
  const refs =
    typeof h.references === 'string'
      ? messageIdsIn(h.references)
      : (h.references ?? []).map((r) => normalizeMessageId(r)).filter(Boolean);
  return (
    refs[0] ||
    messageIdsIn(h.inReplyTo)[0] ||
    normalizeMessageId(h.inReplyTo) ||
    normalizeMessageId(h.messageId)
  );
}

export const CONVERSATION_KEY = /^[0-9a-f]{64}$/;
