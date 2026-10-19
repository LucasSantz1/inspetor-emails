/**
 * Conversas (PRD-01): junta mensagens que respondem umas às outras.
 *
 * 1. Cabeçalhos de resposta (Message-ID, In-Reply-To, References), como os clientes de e-mail.
 * 2. Quando faltam (encaminhamentos, alguns webmails), o mesmo assunto sem "Re:/Enc:" junta as
 *    mensagens que têm alguém em comum (remetente ou destinatário).
 */
import { getHeader, normalizeText, RISK_LEVEL_ORDER, stripSubjectPrefixes, type RiskLevel } from '@/core';
import type { InspectedEmail } from '@/services/inspection';

export interface Conversation {
  /** Id estável: o da mensagem mais antiga. */
  readonly id: string;
  /** Mensagens da mais antiga para a mais recente. */
  readonly emails: readonly InspectedEmail[];
  readonly latest: InspectedEmail;
  /** Pior classificação entre as mensagens (um golpe numa conversa acende a conversa toda). */
  readonly level: RiskLevel;
  readonly unread: number;
  readonly subject: string;
  /** Nomes de quem escreveu, na ordem em que apareceram. */
  readonly senders: readonly string[];
}

const ID = /<[^<>\s]+>/g;

function ids(value: string): string[] {
  return (value.match(ID) ?? []).map((v) => v.toLowerCase());
}

const time = (e: InspectedEmail) => e.parsed.date?.getTime() ?? 0;
const isUnread = (e: InspectedEmail) => !!e.meta.remote && !e.meta.remote.flags.includes('\\Seen');

/** Assuntos genéricos demais para juntar conversas só por eles. */
const GENERIC_SUBJECT = /^(|sem assunto|\(sem assunto\)|ola|oi|teste|contato|duvida|informacoes?|orcamento)$/;

export function conversationSubjectKey(subject: string): string {
  return normalizeText(stripSubjectPrefixes(subject)).replace(/\s+/g, ' ').trim();
}

function people(e: InspectedEmail): Set<string> {
  const p = e.parsed;
  return new Set(
    [p.from.address, ...p.to.map((a) => a.address), ...p.cc.map((a) => a.address)]
      .map((a) => a.toLowerCase())
      .filter(Boolean),
  );
}

/** Agrupa as mensagens em conversas, mais recentes primeiro na lista de conversas. */
export function groupConversations(emails: readonly InspectedEmail[]): Conversation[] {
  const parent = emails.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  // 1) Cabeçalhos de resposta
  const byMessageId = new Map<string, number>();
  emails.forEach((e, i) => {
    for (const id of ids(e.parsed.messageId)) byMessageId.set(id, i);
  });
  emails.forEach((e, i) => {
    const refs = [
      ...ids(getHeader(e.parsed.headers, 'in-reply-to')),
      ...ids(getHeader(e.parsed.headers, 'references')),
    ];
    for (const ref of refs) {
      const j = byMessageId.get(ref);
      if (j !== undefined) union(i, j);
    }
  });

  // 2) Mesmo assunto + alguém em comum
  const bySubject = new Map<string, number[]>();
  emails.forEach((e, i) => {
    const key = conversationSubjectKey(e.parsed.subject);
    if (key.length < 4 || GENERIC_SUBJECT.test(key)) return;
    const list = bySubject.get(key) ?? [];
    list.push(i);
    bySubject.set(key, list);
  });
  for (const list of bySubject.values()) {
    for (let a = 0; a < list.length; a++) {
      const pa = people(emails[list[a]!]!);
      for (let b = a + 1; b < list.length; b++) {
        const pb = people(emails[list[b]!]!);
        if ([...pa].some((x) => pb.has(x))) union(list[a]!, list[b]!);
      }
    }
  }

  const groups = new Map<number, InspectedEmail[]>();
  emails.forEach((e, i) => {
    const root = find(i);
    const list = groups.get(root) ?? [];
    list.push(e);
    groups.set(root, list);
  });

  const out: Conversation[] = [];
  for (const list of groups.values()) {
    const sorted = [...list].sort((a, b) => time(a) - time(b));
    const latest = sorted[sorted.length - 1]!;
    const level = sorted
      .map((e) => e.analysis.level)
      .reduce((worst, l) => (RISK_LEVEL_ORDER.indexOf(l) < RISK_LEVEL_ORDER.indexOf(worst) ? l : worst));
    const senders: string[] = [];
    for (const e of sorted) {
      const name = (e.parsed.from.name || e.parsed.from.address || '?').split(/\s+/)[0]!;
      if (!senders.includes(name)) senders.push(name);
    }
    out.push({
      id: sorted[0]!.id,
      emails: sorted,
      latest,
      level,
      unread: sorted.filter(isUnread).length,
      subject: stripSubjectPrefixes(sorted[0]!.parsed.subject) || sorted[0]!.parsed.subject,
      senders,
    });
  }
  return out;
}

/** Ordena conversas pelo mesmo critério da lista de mensagens. */
export function sortConversations(
  list: Conversation[],
  sort: 'risk' | 'newest' | 'oldest' | 'sender',
): Conversation[] {
  const sev = (c: Conversation) => RISK_LEVEL_ORDER.indexOf(c.level);
  const last = (c: Conversation) => time(c.latest);
  const cmp: Record<typeof sort, (a: Conversation, b: Conversation) => number> = {
    risk: (a, b) => sev(a) - sev(b) || last(b) - last(a),
    newest: (a, b) => last(b) - last(a),
    oldest: (a, b) => time(a.emails[0]!) - time(b.emails[0]!),
    sender: (a, b) =>
      normalizeText(a.senders[0] ?? '').localeCompare(normalizeText(b.senders[0] ?? '')) || last(b) - last(a),
  };
  return [...list].sort(cmp[sort]);
}

/**
 * Prévia de duas linhas: o começo do texto novo, sem citação ("> …", "Em … escreveu:"),
 * sem assinatura e sem espaços repetidos.
 */
export function previewText(text: string, max = 180): string {
  const lines: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^(--|__|—)\s*$/.test(line)) break; // assinatura
    if (/^(em|on|el)\s.+(escreveu|wrote|escribió)\s*:?\s*$/i.test(line)) break;
    if (/^-{2,}\s*(mensagem original|original message|forwarded message|mensagem encaminhada)/i.test(line))
      break;
    if (line.startsWith('>')) continue;
    if (line) lines.push(line);
    if (lines.join(' ').length > max) break;
  }
  const joined = lines.join(' ').replace(/\s+/g, ' ').trim();
  return joined.length > max ? `${joined.slice(0, max - 1).trimEnd()}…` : joined;
}
