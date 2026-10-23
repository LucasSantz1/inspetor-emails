/**
 * Análise em segundo plano (PLT-10).
 *
 * Ler mil e-mails leva mais de um segundo de processador, e rodar as regras sobre todos, mais um
 * terço de segundo de uma vez só. Na página, isso congela a tela. Aqui o trabalho vai para um Web
 * Worker, em lotes, numa fila com novas tentativas:
 *
 *   1. o lote vai para o worker; se falhar (worker caiu ou demorou demais), sobe outro worker e
 *      tenta o lote de novo;
 *   2. falhou de novo: tenta cada mensagem sozinha, para uma mensagem ruim não derrubar as outras;
 *   3. a mensagem ainda falha: lê na própria página, sem a busca de QR Code ("recuperada");
 *   4. nem assim: entra como "não foi possível ler", para a pessoa abrir com cuidado.
 *
 * Cada mensagem sai com o seu estado. Sem Web Worker (testes, navegador muito antigo), tudo roda
 * na página, cedendo a vez à tela a cada ~24 ms, como antes.
 */
import { analyzeBatch, parseEmail, type Analysis, type DomainFacts, type ParsedEmail } from '@/core';
import { createBrowserQrDecoder, type QrDecoder } from '../qr-decoder';
import type { ReadItem, WorkerRequest, WorkerResponse } from './protocol';
import { readMessage } from './read';

/** Estado final de cada mensagem na fila. */
export type ReadStatus = 'pronta' | 'recuperada' | 'falhou';

export interface ReadOutcome {
  readonly parsed: ParsedEmail;
  readonly status: ReadStatus;
}

export interface ReadOptions {
  readonly signal?: AbortSignal;
  readonly onProgress?: (p: { done: number; total: number }) => void;
  /** Procura QR Codes nas imagens (SEG-08). */
  readonly qr?: boolean;
  /** Só no motor da página: o leitor de QR a usar (os testes trocam). */
  readonly qrDecoder?: QrDecoder | null;
}

export interface AnalysisEngine {
  readonly kind: 'worker' | 'pagina';
  read(items: readonly ReadItem[], options?: ReadOptions): Promise<Map<string, ReadOutcome>>;
  analyze(parsed: readonly ParsedEmail[], facts: DomainFacts, signal?: AbortSignal): Promise<Analysis[]>;
}

const YIELD_EVERY_MS = 24;
const yieldToBrowser = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Último recurso: a mensagem entra na lista, sem conteúdo lido, para não sumir. */
function unreadable(fileName: string): ParsedEmail {
  return parseEmail(new Uint8Array(0), fileName);
}

/** Lê na página (motor sem worker e plano B do worker). */
async function readHere(item: ReadItem, decoder: QrDecoder | null): Promise<ReadOutcome> {
  try {
    return { parsed: await readMessage(new Uint8Array(item.raw), item.fileName, decoder), status: 'pronta' };
  } catch {
    return { parsed: unreadable(item.fileName), status: 'falhou' };
  }
}

// ─── Motor na própria página ──────────────────────────────────────────────────

let browserDecoder: QrDecoder | null | undefined;
const pageDecoder = () =>
  browserDecoder === undefined ? (browserDecoder = createBrowserQrDecoder()) : browserDecoder;

export function createPageEngine(): AnalysisEngine {
  return {
    kind: 'pagina',
    async read(items, options = {}) {
      const decoder =
        options.qrDecoder !== undefined ? options.qrDecoder : options.qr === false ? null : pageDecoder();
      const out = new Map<string, ReadOutcome>();
      let lastYield = performance.now();
      for (const [i, item] of items.entries()) {
        options.signal?.throwIfAborted();
        out.set(item.id, await readHere(item, decoder));
        if (performance.now() - lastYield > YIELD_EVERY_MS) {
          options.onProgress?.({ done: i + 1, total: items.length });
          await yieldToBrowser();
          lastYield = performance.now();
        }
      }
      options.onProgress?.({ done: items.length, total: items.length });
      return out;
    },
    async analyze(parsed, facts, signal) {
      signal?.throwIfAborted();
      return analyzeBatch(parsed, { facts });
    },
  };
}

// ─── Motor no Web Worker ──────────────────────────────────────────────────────

/** O pouco de um Worker que a fila usa (os testes trocam por um de mentira). */
export interface WorkerLike {
  postMessage(message: WorkerRequest): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null;
  onerror: ((event: Event) => void) | null;
}

export interface WorkerEngineOptions {
  /** Mensagens por lote (padrão 25). */
  readonly batchSize?: number;
  /** Bytes por lote, no máximo (padrão 8 MB). */
  readonly batchBytes?: number;
  /** Tempo máximo de um lote (padrão 60 s) e de uma mensagem sozinha (padrão 20 s). */
  readonly batchTimeoutMs?: number;
  readonly itemTimeoutMs?: number;
  readonly analyzeTimeoutMs?: number;
}

class WorkerFailed extends Error {}

export function createWorkerEngine(
  spawn: () => WorkerLike,
  options: WorkerEngineOptions = {},
): AnalysisEngine {
  const batchSize = options.batchSize ?? 25;
  const batchBytes = options.batchBytes ?? 8 * 1024 * 1024;
  const batchTimeout = options.batchTimeoutMs ?? 60_000;
  const itemTimeout = options.itemTimeoutMs ?? 20_000;
  const analyzeTimeout = options.analyzeTimeoutMs ?? 60_000;

  let worker: WorkerLike | null = null;
  let nextId = 1;
  const pending = new Map<number, { resolve(r: WorkerResponse): void; reject(e: Error): void }>();

  /** Descarta o worker (caiu ou travou): o próximo pedido sobe outro. */
  function discard(reason: string) {
    worker?.terminate();
    worker = null;
    for (const p of pending.values()) p.reject(new WorkerFailed(reason));
    pending.clear();
  }

  function ensure(): WorkerLike {
    if (worker) return worker;
    const w = spawn();
    w.onmessage = (event) => {
      const p = pending.get(event.data.id);
      if (!p) return;
      pending.delete(event.data.id);
      p.resolve(event.data);
    };
    w.onerror = () => discard('o worker de análise caiu');
    worker = w;
    return w;
  }

  function call<K extends WorkerRequest['kind']>(
    request: Omit<Extract<WorkerRequest, { kind: K }>, 'id'>,
    timeoutMs: number,
  ): Promise<Extract<WorkerResponse, { ok: true; kind: K }>> {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => discard('o worker de análise demorou demais'), timeoutMs);
      pending.set(id, {
        resolve: (r) => {
          clearTimeout(timer);
          if (r.ok) resolve(r as Extract<WorkerResponse, { ok: true; kind: K }>);
          else reject(new WorkerFailed(r.error));
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      try {
        ensure().postMessage({ ...request, id } as unknown as WorkerRequest);
      } catch (e) {
        pending.delete(id);
        clearTimeout(timer);
        reject(new WorkerFailed(e instanceof Error ? e.message : String(e)));
      }
    });
  }

  function batches(items: readonly ReadItem[]): ReadItem[][] {
    const out: ReadItem[][] = [];
    let current: ReadItem[] = [];
    let bytes = 0;
    for (const item of items) {
      if (current.length && (current.length >= batchSize || bytes + item.raw.byteLength > batchBytes)) {
        out.push(current);
        current = [];
        bytes = 0;
      }
      current.push(item);
      bytes += item.raw.byteLength;
    }
    if (current.length) out.push(current);
    return out;
  }

  async function readBatch(batch: readonly ReadItem[], qr: boolean, timeoutMs: number) {
    const r = await call<'read'>({ kind: 'read', items: batch, qr }, timeoutMs);
    return r.results;
  }

  return {
    kind: 'worker',
    async read(items, opts = {}) {
      const qr = opts.qr !== false;
      const out = new Map<string, ReadOutcome>();
      let done = 0;
      const settle = async (item: ReadItem, parsed?: ParsedEmail) => {
        // 3 e 4: o worker não conseguiu; lê aqui, sem QR.
        out.set(item.id, parsed ? { parsed, status: 'pronta' } : await recover(item));
      };
      const recover = async (item: ReadItem): Promise<ReadOutcome> => {
        const here = await readHere(item, null);
        return here.status === 'pronta' ? { ...here, status: 'recuperada' } : here;
      };
      for (const batch of batches(items)) {
        opts.signal?.throwIfAborted();
        let results: Awaited<ReturnType<typeof readBatch>> | null = null;
        // 1: o lote, com uma segunda chance num worker novo.
        for (let attempt = 0; attempt < 2 && !results; attempt++) {
          try {
            results = await readBatch(batch, qr, batchTimeout);
          } catch (e) {
            if (!(e instanceof WorkerFailed)) throw e;
          }
        }
        if (results) {
          const byId = new Map(results.map((r) => [r.id, r]));
          for (const item of batch) await settle(item, byId.get(item.id)?.parsed);
        } else {
          // 2: uma por vez.
          for (const item of batch) {
            opts.signal?.throwIfAborted();
            let parsed: ParsedEmail | undefined;
            try {
              parsed = (await readBatch([item], qr, itemTimeout))[0]?.parsed;
            } catch (e) {
              if (!(e instanceof WorkerFailed)) throw e;
            }
            await settle(item, parsed);
          }
        }
        done += batch.length;
        opts.onProgress?.({ done, total: items.length });
      }
      return out;
    },

    async analyze(parsed, facts, signal) {
      for (let attempt = 0; attempt < 2; attempt++) {
        signal?.throwIfAborted();
        try {
          return [...(await call<'analyze'>({ kind: 'analyze', parsed, facts }, analyzeTimeout)).analyses];
        } catch (e) {
          if (!(e instanceof WorkerFailed)) throw e;
        }
      }
      // Plano B: as regras rodam na página.
      return analyzeBatch(parsed, { facts });
    },
  };
}

// ─── Motor padrão ─────────────────────────────────────────────────────────────

let shared: AnalysisEngine | null = null;

/** Web Worker quando o navegador tem; senão, a própria página. */
export function defaultEngine(): AnalysisEngine {
  if (shared) return shared;
  shared =
    typeof Worker === 'undefined'
      ? createPageEngine()
      : createWorkerEngine(
          () =>
            new Worker(new URL('./analysis.worker.ts', import.meta.url), {
              type: 'module',
              name: 'analise',
            }) as unknown as WorkerLike,
        );
  return shared;
}
