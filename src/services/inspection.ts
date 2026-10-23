import {
  ENGINE_VERSION,
  normalizeText,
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
import type { QrDecoder } from './qr-decoder';
import { createPageEngine, defaultEngine, type AnalysisEngine, type ReadStatus } from './analysis/engine';

export { withQrCodes } from './analysis/read';

/** Um e-mail pronto para a interface: metadados guardados + leitura + análise. */
export interface InspectedEmail {
  readonly id: string;
  readonly meta: StoredMessageMeta;
  readonly parsed: ParsedEmail;
  readonly analysis: Analysis;
  /** Texto pré-normalizado para a busca. */
  readonly searchText: string;
  /**
   * PLT-10: só aparece quando a leitura não foi a normal — `recuperada` (lida sem a busca de QR
   * Code) ou `falhou` (não deu para ler; abra com cuidado).
   */
  readonly readStatus?: Exclude<ReadStatus, 'pronta'>;
}

export interface InspectionProgress {
  readonly done: number;
  readonly total: number;
}

function searchTextOf(p: ParsedEmail, fileName: string): string {
  return normalizeText(
    [p.subject, p.from.name, p.from.address, p.fromDomain.unicode, fileName, p.text.slice(0, 4000)].join(' '),
  );
}

/**
 * Lê e analisa mensagens soltas, no Web Worker de análise quando há (PLT-10), sem travar a tela.
 */
export async function inspectMessages(
  messages: readonly StoredMessage[],
  options: {
    onProgress?: (p: InspectionProgress) => void;
    signal?: AbortSignal;
    engine?: AnalysisEngine;
  } = {},
): Promise<InspectedEmail[]> {
  const engine = options.engine ?? defaultEngine();
  const read = await engine.read(
    messages.map((m) => ({ id: m.id, raw: m.raw, fileName: m.fileName })),
    { signal: options.signal, onProgress: options.onProgress, qr: false },
  );
  options.signal?.throwIfAborted();
  const parsed = messages.map((m) => read.get(m.id)!.parsed);
  const analyses = await engine.analyze(parsed, { ageDays: {} }, options.signal);
  return messages.map((message, i) => {
    const { raw: _raw, ...meta } = message;
    const p = parsed[i]!;
    const status = read.get(message.id)!.status;
    return {
      id: message.id,
      meta,
      parsed: p,
      analysis: analyses[i]!,
      searchText: searchTextOf(p, message.fileName),
      ...(status !== 'pronta' ? { readStatus: status } : {}),
    };
  });
}

export function countLevels(emails: readonly InspectedEmail[]): LevelCounts {
  const counts: LevelCounts = {};
  for (const e of emails) counts[e.analysis.level] = (counts[e.analysis.level] ?? 0) + 1;
  return counts;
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
  /** PLT-10: lidas pelo plano B (sem QR) e as que não deu para ler. Não ficam guardadas. */
  readonly recovered: number;
  readonly failed: number;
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
  /** Onde ler e analisar (PLT-10). Padrão: Web Worker, ou a página se não houver. */
  readonly engine?: AnalysisEngine;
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
  const status = new Map<string, Exclude<ReadStatus, 'pronta'>>();
  // Leitor de QR trocado (testes): lê na página com ele.
  const engine = options.engine ?? (options.qrDecoder !== undefined ? createPageEngine() : defaultEngine());
  if (stale.length) {
    const bytes = await repo.getMessageBytes(stale.map((m) => m.id));
    const items = stale.flatMap((meta) => {
      const raw = bytes.get(meta.id);
      return raw ? [{ id: meta.id, raw, fileName: meta.fileName }] : [];
    });
    const read = await engine.read(items, {
      signal: options.signal,
      onProgress: options.onProgress,
      qr: options.qrDecoder !== null,
      ...(options.qrDecoder !== undefined ? { qrDecoder: options.qrDecoder } : {}),
    });
    for (const meta of stale) {
      const outcome = read.get(meta.id);
      if (!outcome) continue;
      const reading: CachedReading = {
        id: meta.id,
        sha256: meta.sha256,
        parserVersion: PARSER_VERSION,
        parsed: outcome.parsed,
      };
      readings.set(meta.id, reading);
      // Só a leitura completa fica guardada; as outras são tentadas de novo na próxima abertura.
      if (outcome.status === 'pronta') fresh.push(reading);
      else status.set(meta.id, outcome.status);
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
  const reuse = !status.size && cached?.key === key && present.every((m) => cached.analyses[m.id]);
  if (reuse) {
    analyses = present.map((m) => cached.analyses[m.id]!);
  } else {
    analyses = await engine.analyze(parsed, facts, options.signal);
  }
  options.signal?.throwIfAborted();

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
    emails: present.map((meta, i) => {
      const s = status.get(meta.id);
      return {
        id: meta.id,
        meta,
        parsed: parsed[i]!,
        analysis: analyses[i]!,
        searchText: searchTextOf(parsed[i]!, meta.fileName),
        ...(s ? { readStatus: s } : {}),
      };
    }),
    stats: {
      parsed: fresh.length + status.size,
      reused: present.length - fresh.length - status.size,
      analyzed: !reuse,
      recovered: [...status.values()].filter((v) => v === 'recuperada').length,
      failed: [...status.values()].filter((v) => v === 'falhou').length,
    },
    domains,
    senders,
  };
}
