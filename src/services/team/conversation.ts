/**
 * Chave da conversa (PRD-02) no navegador: o mesmo resumo SHA-256 que o servidor calcula, a partir
 * do Message-ID da primeira mensagem da conversa (References, In-Reply-To ou o próprio Message-ID).
 */
import { getHeader } from '@/core';
import { sha256Hex } from '@/lib/sha256';
import type { InspectedEmail } from '@/services/inspection';
import type { ComposeDraft } from '@/services/mail/compose';
import { conversationRoot } from '@/shared/conversation-key';

const cache = new Map<string, string | null>();

/** Chave da conversa de um e-mail recebido (ou null quando não há Message-ID). */
export function emailConversationKey(email: InspectedEmail): string | null {
  const known = cache.get(email.id);
  if (known !== undefined) return known;
  const root = conversationRoot({
    messageId: email.parsed.messageId,
    inReplyTo: getHeader(email.parsed.headers, 'in-reply-to'),
    references: getHeader(email.parsed.headers, 'references'),
  });
  const key = root ? sha256Hex(root) : null;
  if (cache.size > 20_000) cache.clear();
  cache.set(email.id, key);
  return key;
}

/** Chave da conversa (lista de mensagens da mais antiga para a mais recente). */
export function conversationKeyOf(emails: readonly InspectedEmail[]): string | null {
  for (const e of emails) {
    const key = emailConversationKey(e);
    if (key) return key;
  }
  return null;
}

/** Chave da conversa que uma resposta vai marcar no servidor (a mesma regra do servidor). */
export function draftConversationKey(draft: Pick<ComposeDraft, 'inReplyTo' | 'references'>): string | null {
  if (!draft.inReplyTo && !draft.references?.length) return null;
  const root = conversationRoot({ inReplyTo: draft.inReplyTo ?? null, references: draft.references ?? null });
  return root ? sha256Hex(root) : null;
}
