import {
  extractImages,
  qrFromText,
  analyzeBatch,
  ENGINE_VERSION,
  normalizeText,
  parseEmail,
  PARSER_VERSION,
  summarizeFolder,
  type Analysis,
  type FolderKind,
  type SenderSummary,
  type DomainFacts,
  type ParsedEmail,
} from '@/core';
import type {
  CachedReading,
  DomainCheck,
  FolderRepository,
  LevelCounts,
  StoredMessage,
  StoredMessageMeta,
} from '@/storage';
import { createBrowserQrDecoder, type QrDecoder } from './qr-decoder';

/** Um e-mail pronto para a interface: metadados guardados + leitura + análise. */
export interface InspectedEmail {
  readonly id: string;
  readonly meta: StoredMessageMeta;
  readonly parsed: ParsedEmail;
  readonly analysis: Analysis;
  /** Texto pré-normalizado para a busca. */
  readonly searchText: string;
}

export interface InspectionProgress {
  readonly done: number;
  readonly total: number;
}

const YIELD_EVERY_MS = 24;
const yieldToBrowser = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function searchTextOf(p: ParsedEmail, fileName: string): string {
  return normalizeText(
    [p.subject, p.from.name, p.from.address, p.fromDomain.unicode, fileName, p.text.slice(0, 4000)].join(' '),
  );
}

/**
 * Lê e analisa as mensagens de uma pasta. Cede o controle ao navegador
 * periodicamente para a interface não travar em lotes grandes.
 */
export async function inspectMessages(
  messages: readonly StoredMessage[],
  options: { onProgress?: (p: InspectionProgress) => void; signal?: AbortSignal } = {},
): Promise<InspectedEmail[]> {
  const parsed: ParsedEmail[] = [];
  let lastYield = performance.now();
  for (const [i, message] of messages.entries()) {
    options.signal?.throwIfAborted();
    parsed.push(parseEmail(new Uint8Array(message.raw), message.fileName));
    if (performance.now() - lastYield > YIELD_EVERY_MS) {
      options.onProgress?.({ done: i + 1, total: messages.length });
      await yieldToBrowser();
      lastYield = performance.now();
    }
  }
  options.signal?.throwIfAborted();
  const analyses = analyzeBatch(parsed);
  options.onProgress?.({ done: messages.length, total: messages.length });

  return messages.map((message, i) => {
    const { raw: _raw, ...meta } = message;
    const p = parsed[i] as ParsedEmail;
    return {
      id: message.id,
      meta,
      parsed: p,
      analysis: analyses[i] as Analysis,
      searchText: searchTextOf(p, message.fileName),
    };
  });
}

export function countLevels(emails: readonly InspectedEmail[]): LevelCounts {
  const counts: LevelCounts = {};
  for (const e of emails) counts[e.analysis.level] = (counts[e.analysis.level] ?? 0) + 1;
  return counts;
}

/* ---------------- SEG-08: QR Codes nas imagens ---------------- */

let browserDecoder: QrDecoder | null | undefined;
const defaultDecoder = () =>
  browserDecoder === undefined ? (browserDecoder = createBrowserQrDecoder()) : browserDecoder;

/** Lê os QR Codes das imagens e guarda junto da leitura. Falha não impede a análise. */
export async function withQrCodes(
  parsed: ParsedEmail,
  raw: Uint8Array,
  decoder: QrDecoder,
): Promise<ParsedEmail> {
  if (!parsed.attachments.length && !parsed.inlineImageCount && !/data:image\//i.test(parsed.html))
    return parsed;
  try {
    const images = extractImages(raw);
    if (!images.length) return parsed;
    const decoded = await decoder(images);
    return decoded.length ? { ...parsed, qrCodes: decoded.map((d) => qrFromText(d.text, d.source)) } : parsed;
  } catch {
    return parsed;
  }
}

/* ---------------- PLT-03: abrir pastas sem reprocessar ---------------- */

/** O que a abertura da pasta precisou fazer (para testes e para o indicador de progresso). */
export interface InspectionStats {
  /** Mensagens lidas agora (novas ou com leitor desatualizado). */
  readonly parsed: number;
  /** Mensagens que vieram da leitura guardada. */
  readonly reused: number;
  /** A análise foi refeita (mensagens, regras ou fatos mudaram)? */
  readonly analyzed: boolean;
}

export interface FolderInspection {
  readonly emails: InspectedEmail[];
  readonly stats: InspectionStats;
  /** Domínios já consultados (SEG-03). */
  readonly domains: Readonly<Record<string, DomainCheck>>;
  /** Resumo de remetentes desta pasta (SEG-05). */
  readonly senders: SenderSummary;
}

const DAY = 86_400_000;

/** Idade em dias de cada domínio com data de registro conhecida, calculada para hoje. */
export function factsFromDomains(
  domains: Readonly<Record<string, DomainCheck>>,
  now = Date.now(),
): DomainFacts {
  const ageDays: Record<string, number> = {};
  for (const [domain, check] of Object.entries(domains)) {
    if (!check.createdAt) continue;
    const t = Date.parse(check.createdAt);
    if (!Number.isNaN(t)) ageDays[domain] = Math.max(0, Math.floor((now - t) / DAY));
  }
  return { ageDays };
}

/** Hash curto e estável (FNV-1a) para montar a chave da análise. */
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function factsKey(facts: DomainFacts): string {
  const entries = Object.entries(facts.ageDays).sort(([a], [b]) => a.localeCompare(b));
  return fnv1a(JSON.stringify(entries));
}

export function analysisKey(metas: readonly StoredMessageMeta[], facts: DomainFacts): string {
  const content = fnv1a(metas.map((m) => `${m.id}:${m.sha256}`).join('|'));
  return `${ENGINE_VERSION}|${PARSER_VERSION}|${content}|${factsKey(facts)}`;
}

export interface InspectFolderOptions {
  readonly onProgress?: (p: InspectionProgress) => void;
  readonly signal?: AbortSignal;
  /** Domínios consultados agora (SEG-03), juntados aos já guardados; refaz só a análise. */
  readonly domains?: Readonly<Record<string, DomainCheck>>;
  readonly now?: number;
  /**
   * Leitor de QR Codes das imagens (SEG-08). Padrão: o do navegador; `null` desliga.
   * Só roda nas mensagens lidas agora.
   */
  readonly qrDecoder?: QrDecoder | null;
  /** Tipo da pasta para o resumo de remetentes (enviados conta destinatários; spam, alertas). */
  readonly kind?: FolderKind;
}

/**
 * Abre uma pasta (PLT-03): lê só as mensagens novas ou cujo leitor mudou; reaproveita a análise
 * guardada quando nem as mensagens, nem as regras, nem os fatos mudaram. Com o cofre ativo, tudo o
 * que é guardado vai cifrado.
 */
export async function inspectFolder(
  repo: FolderRepository,
  folderId: string,
  options: InspectFolderOptions = {},
): Promise<FolderInspection> {
  const metas = await repo.listMessageMetas(folderId);
  const readings = await repo.getReadings(folderId);
  options.signal?.throwIfAborted();

  const stale = metas.filter((m) => {
    const r = readings.get(m.id);
    return !r || r.sha256 !== m.sha256 || r.parserVersion !== PARSER_VERSION;
  });
  const fresh: CachedReading[] = [];
  const decoder = options.qrDecoder === undefined ? defaultDecoder() : options.qrDecoder;
  if (stale.length) {
    const bytes = await repo.getMessageBytes(stale.map((m) => m.id));
    let lastYield = performance.now();
    for (const [i, meta] of stale.entries()) {
      options.signal?.throwIfAborted();
      const raw = bytes.get(meta.id);
      if (!raw) continue;
      const bytesOf = new Uint8Array(raw);
      let parsedNow = parseEmail(bytesOf, meta.fileName);
      if (decoder) parsedNow = await withQrCodes(parsedNow, bytesOf, decoder);
      const reading: CachedReading = {
        id: meta.id,
        sha256: meta.sha256,
        parserVersion: PARSER_VERSION,
        parsed: parsedNow,
      };
      readings.set(meta.id, reading);
      fresh.push(reading);
      if (performance.now() - lastYield > YIELD_EVERY_MS) {
        options.onProgress?.({ done: i + 1, total: stale.length });
        await yieldToBrowser();
        lastYield = performance.now();
      }
    }
  }
  options.signal?.throwIfAborted();

  // Leituras de mensagens que já não existem: limpeza (dado que não deve ficar para trás).
  const ids = new Set(metas.map((m) => m.id));
  const orphans = [...readings.keys()].filter((id) => !ids.has(id));
  orphans.forEach((id) => readings.delete(id));

  const present = metas.filter((m) => readings.has(m.id));
  const cached = await repo.getAnalyses(folderId);
  const domains = { ...cached?.domains, ...options.domains };
  const facts = factsFromDomains(domains, options.now);
  const key = analysisKey(present, facts);
  const parsed = present.map((m) => readings.get(m.id)!.parsed);

  let analyses: Analysis[];
  const reuse = cached?.key === key && present.every((m) => cached.analyses[m.id]);
  if (reuse) {
    analyses = present.map((m) => cached.analyses[m.id]!);
  } else {
    analyses = analyzeBatch(parsed, { facts });
  }

  const kind = options.kind ?? 'normal';
  const keepSenders = reuse && cached?.senders && cached.sendersKind === kind;
  const senders = keepSenders
    ? cached.senders!
    : summarizeFolder(
        parsed.map((p, i) => ({ parsed: p, analysis: analyses[i]! })),
        kind,
      );

  await Promise.all([
    repo.putReadings(folderId, fresh),
    repo.deleteReadings(orphans),
    keepSenders && !options.domains
      ? Promise.resolve()
      : repo.putAnalyses(folderId, {
          key,
          analyses: Object.fromEntries(present.map((m, i) => [m.id, analyses[i]!])),
          domains,
          senders,
          sendersKind: kind,
        }),
  ]);
  options.onProgress?.({ done: stale.length, total: stale.length });

  return {
    emails: present.map((meta, i) => ({
      id: meta.id,
      meta,
      parsed: parsed[i]!,
      analysis: analyses[i]!,
      searchText: searchTextOf(parsed[i]!, meta.fileName),
    })),
    stats: { parsed: fresh.length, reused: present.length - fresh.length, analyzed: !reuse },
    domains,
    senders,
  };
}
