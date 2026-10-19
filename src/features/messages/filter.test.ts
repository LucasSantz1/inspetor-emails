import type { InspectedEmail } from '@/services/inspection';
import { inspectMessages } from '@/services/inspection';
import { buildEml } from '@/test/eml-builder';
import { filterAndSort } from './filter';

async function make(): Promise<InspectedEmail[]> {
  const raws = [
    buildEml({
      from: 'Ana <ana@loja.com.br>',
      subject: 'Pedido entregue',
      date: 'Thu, 15 Oct 2026 10:00:00 -0300',
      text: 'Seu pedido chegou',
    }),
    buildEml({
      from: 'Bradesco <x@neobrasil2.com>',
      subject: 'Recadastro TOKEN',
      date: 'Wed, 14 Oct 2026 10:00:00 -0300',
      text: 'Atualize seus dados cadastrais',
    }),
    buildEml({
      from: 'Zeca <z@ex.com>',
      subject: 'Atenção: reunião',
      date: 'Fri, 16 Oct 2026 10:00:00 -0300',
      text: 'Amanhã',
    }),
  ];
  return inspectMessages(
    raws.map((r, i) => ({
      id: String(i),
      folderId: 'f',
      fileName: `${i}.eml`,
      size: r.length,
      sha256: String(i),
      dedupeKey: `sha:${i}`,
      addedAt: i,
      raw: r.buffer as ArrayBuffer,
    })),
  );
}

describe('filterAndSort', () => {
  it('ordena por risco, depois por data', async () => {
    const out = filterAndSort(await make(), { level: 'all', query: '', sort: 'risk' });
    expect(out.map((e) => e.meta.fileName)).toEqual(['1.eml', '2.eml', '0.eml']);
  });

  it('filtra por nível', async () => {
    const out = filterAndSort(await make(), { level: 'golpe', query: '', sort: 'risk' });
    expect(out.map((e) => e.meta.fileName)).toEqual(['1.eml']);
  });

  it('busca sem diferenciar acentos/maiúsculas e com várias palavras', async () => {
    const emails = await make();
    expect(filterAndSort(emails, { level: 'all', query: 'ATENCAO reuniao', sort: 'newest' })).toHaveLength(1);
    expect(filterAndSort(emails, { level: 'all', query: 'neobrasil2', sort: 'newest' })).toHaveLength(1);
    expect(filterAndSort(emails, { level: 'all', query: 'inexistente', sort: 'newest' })).toHaveLength(0);
  });

  it('ordena por remetente e por data', async () => {
    const emails = await make();
    expect(
      filterAndSort(emails, { level: 'all', query: '', sort: 'sender' }).map((e) => e.parsed.from.name),
    ).toEqual(['Ana', 'Bradesco', 'Zeca']);
    expect(filterAndSort(emails, { level: 'all', query: '', sort: 'oldest' })[0]!.meta.fileName).toBe(
      '1.eml',
    );
  });
});
