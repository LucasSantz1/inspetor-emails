/// <reference lib="webworker" />
/**
 * Web Worker de análise (PLT-10): lê o MIME, procura QR Codes e roda as regras fora da página,
 * para a caixa nunca travar — nem com mil mensagens de uma vez.
 *
 * Não acessa rede nem armazenamento: recebe bytes, devolve leituras e análises.
 */
import { analyzeBatch } from '@/core';
import { createBrowserQrDecoder } from '../qr-decoder';
import type { WorkerRequest, WorkerResponse } from './protocol';
import { readMessage } from './read';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const decoder = createBrowserQrDecoder();

scope.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    if (req.kind === 'read') {
      const results = [];
      for (const item of req.items) {
        try {
          const parsed = await readMessage(new Uint8Array(item.raw), item.fileName, req.qr ? decoder : null);
          results.push({ id: item.id, parsed });
        } catch (e) {
          results.push({ id: item.id, error: e instanceof Error ? e.message : String(e) });
        }
      }
      scope.postMessage({ id: req.id, ok: true, kind: 'read', results } satisfies WorkerResponse);
    } else {
      const analyses = analyzeBatch(req.parsed, { facts: req.facts });
      scope.postMessage({ id: req.id, ok: true, kind: 'analyze', analyses } satisfies WorkerResponse);
    }
  } catch (e) {
    scope.postMessage({
      id: req.id,
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    } satisfies WorkerResponse);
  }
};
