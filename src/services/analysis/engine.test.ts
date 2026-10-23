import { analyzeBatch } from '@/core';
import { buildEml } from '@/test/eml-builder';
import { IndexedDbFolderRepository } from '@/storage/indexeddb-repository';
import { inspectFolder } from '../inspection';
import { createWorkerEngine, type WorkerLike } from './engine';
import type { ReadItem, WorkerRequest, WorkerResponse } from './protocol';
import { readMessage } from './read';

/**
 * Worker de mentira que roda o mesmo código do worker de verdade, mas no processo do teste, e
 * deixa o teste derrubá-lo ou deixá-lo mudo.
 */
class FakeWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  terminated = false;
  constructor(private readonly behave: (req: WorkerRequest) => 'ok' | 'crash' | 'silent') {}
  postMessage(req: WorkerRequest) {
    const mode = this.behave(req);
    setTimeout(async () => {
      if (this.terminated) return;
      if (mode === 'crash') return this.onerror?.(new Event('error'));
      if (mode === 'silent') return;
      let data: WorkerResponse;
      if (req.kind === 'read') {
        const results = [];
        for (const item of req.items)
          results.push({
            id: item.id,
            parsed: await readMessage(new Uint8Array(item.raw), item.fileName, null),
          });
        data = { id: req.id, ok: true, kind: 'read', results };
      } else
        data = {
          id: req.id,
          ok: true,
          kind: 'analyze',
          analyses: analyzeBatch(req.parsed, { facts: req.facts }),
        };
      this.onmessage?.(new MessageEvent('message', { data }));
    }, 0);
  }
  terminate() {
    this.terminated = true;
  }
}

const item = (i: number, subject = `Assunto ${i}`): ReadItem => {
  const bytes = buildEml({ from: `Cliente ${i} <c${i}@cliente.com.br>`, subject, text: 'Olá.' });
  return {
    id: `m${i}`,
    raw: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    fileName: `m${i}.eml`,
  };
};

describe('fila de análise no Web Worker (PLT-10)', () => {
  it('lê em lotes, num worker só, e avisa o progresso por lote', async () => {
    const spawned: FakeWorker[] = [];
    const engine = createWorkerEngine(
      () => {
        const w = new FakeWorker(() => 'ok');
        spawned.push(w);
        return w;
      },
      { batchSize: 10 },
    );
    const progress: number[] = [];
    const items = Array.from({ length: 35 }, (_, i) => item(i));
    const out = await engine.read(items, { onProgress: (p) => progress.push(p.done) });
    expect(spawned).toHaveLength(1);
    expect(progress).toEqual([10, 20, 30, 35]);
    expect([...out.values()].every((o) => o.status === 'pronta')).toBe(true);
    expect(out.get('m7')!.parsed.subject).toBe('Assunto 7');
  });

  it('o worker caiu: sobe outro e tenta o lote de novo', async () => {
    const spawned: FakeWorker[] = [];
    let crashes = 1;
    const engine = createWorkerEngine(() => {
      const w = new FakeWorker(() => (crashes-- > 0 ? 'crash' : 'ok'));
      spawned.push(w);
      return w;
    });
    const out = await engine.read([item(1), item(2)]);
    expect(spawned).toHaveLength(2);
    expect(spawned[0]!.terminated).toBe(true);
    expect([...out.values()].map((o) => o.status)).toEqual(['pronta', 'pronta']);
  });

  it('uma mensagem que sempre derruba o worker não leva as outras junto', async () => {
    const poison = (req: WorkerRequest) =>
      req.kind === 'read' && req.items.some((i) => i.id === 'm3') ? 'crash' : 'ok';
    const engine = createWorkerEngine(() => new FakeWorker(poison), { batchSize: 5 });
    const out = await engine.read(Array.from({ length: 5 }, (_, i) => item(i)));
    expect(out.get('m3')!.status).toBe('recuperada'); // lida na página, sem QR
    expect(out.get('m3')!.parsed.subject).toBe('Assunto 3');
    for (const id of ['m0', 'm1', 'm2', 'm4']) expect(out.get(id)!.status).toBe('pronta');
  });

  it('worker mudo: o tempo esgota, ele é trocado e a mensagem sai pelo plano B', async () => {
    const engine = createWorkerEngine(() => new FakeWorker(() => 'silent'), {
      batchTimeoutMs: 20,
      itemTimeoutMs: 20,
      analyzeTimeoutMs: 20,
    });
    const out = await engine.read([item(1)]);
    expect(out.get('m1')!.status).toBe('recuperada');
    // As regras também têm plano B: rodam na página e dão o mesmo resultado.
    const parsed = [out.get('m1')!.parsed];
    expect(await engine.analyze(parsed, { ageDays: {} })).toEqual(analyzeBatch(parsed));
  });

  it('pasta: o que não foi lido direito aparece marcado e não fica guardado', async () => {
    const repo = new IndexedDbFolderRepository('fila-analise', { kdfIterations: 1_000 });
    const folder = await repo.createFolder('Lote');
    await repo.addMessages(
      folder.id,
      [0, 1, 2].map((i) => {
        const bytes = buildEml({ from: `c${i}@cliente.com.br`, subject: `S${i}`, text: 'x' });
        return { fileName: `m${i}.eml`, bytes, sha256: `sha-fila-${i}` };
      }),
    );
    let bad = true;
    const engine = createWorkerEngine(
      () =>
        new FakeWorker((req) =>
          bad && req.kind === 'read' && req.items.some((i) => i.fileName === 'm1.eml') ? 'crash' : 'ok',
        ),
    );
    const first = await inspectFolder(repo, folder.id, { engine });
    expect(first.stats).toMatchObject({ parsed: 3, recovered: 1, failed: 0 });
    expect(first.emails.find((e) => e.meta.fileName === 'm1.eml')!.readStatus).toBe('recuperada');
    bad = false;
    const second = await inspectFolder(repo, folder.id, { engine });
    expect(second.stats).toMatchObject({ parsed: 1, reused: 2, recovered: 0 }); // só a recuperada é relida
    expect(second.emails.every((e) => !e.readStatus)).toBe(true);
  });
});
