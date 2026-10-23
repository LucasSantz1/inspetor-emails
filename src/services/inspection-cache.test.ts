import { openDB } from 'idb';
import { IndexedDbFolderRepository } from '@/storage/indexeddb-repository';
import { VaultLockedError } from '@/storage/vault';
import { buildEml, type EmlOptions } from '@/test/eml-builder';
import { analysisKey, factsFromDomains, inspectFolder } from './inspection';

let n = 0;
const SUBJECT = 'Proposta confidencial do apartamento 1203';

function setup() {
  const name = `leituras-${++n}`;
  return { name, repo: new IndexedDbFolderRepository(name, { kdfIterations: 1_000 }) };
}

async function addEmails(repo: IndexedDbFolderRepository, folderId: string, list: EmlOptions[]) {
  await repo.addMessages(
    folderId,
    list.map((o, i) => {
      const bytes = buildEml(o);
      return { fileName: `m${i}-${o.subject ?? ''}.eml`, bytes, sha256: `sha-${n}-${i}-${bytes.length}` };
    }),
  );
}

const EMAILS: EmlOptions[] = [
  { from: 'Ana <ana@cliente.com.br>', subject: SUBJECT, text: 'Podemos fechar por R$ 900 mil.' },
  {
    from: 'Banco <x@golpe-banco.top>',
    subject: 'Atualize seus dados',
    text: 'Atualize seus dados cadastrais.',
  },
  {
    from: 'Loja <ofertas@lojanova.com.br>',
    subject: 'Ofertas',
    html: '<a href="https://lojanova.com.br/x">ver</a>',
  },
];

describe('análise guardada (PLT-03)', () => {
  it('primeira abertura lê tudo; a segunda reaproveita leitura e análise', async () => {
    const { repo } = setup();
    const folder = await repo.createFolder('Lote');
    await addEmails(repo, folder.id, EMAILS);

    const first = await inspectFolder(repo, folder.id);
    expect(first.stats).toEqual({ parsed: 3, reused: 0, analyzed: true, recovered: 0, failed: 0 });
    expect(first.emails.map((e) => e.parsed.subject)).toContain(SUBJECT);

    const second = await inspectFolder(repo, folder.id);
    expect(second.stats).toEqual({ parsed: 0, reused: 3, analyzed: false, recovered: 0, failed: 0 });
    expect(second.emails.map((e) => e.analysis.level)).toEqual(first.emails.map((e) => e.analysis.level));
    // datas voltam como Date
    expect(second.emails[0]!.parsed.date).toBeInstanceOf(Date);
  });

  it('mensagem nova: lê só ela e refaz a análise da pasta (campanhas dependem do conjunto)', async () => {
    const { repo } = setup();
    const folder = await repo.createFolder('Lote');
    await addEmails(repo, folder.id, EMAILS);
    await inspectFolder(repo, folder.id);
    await addEmails(repo, folder.id, [{ from: 'Bia <bia@cliente.com.br>', subject: 'Chaves', text: 'Oi' }]);
    const r = await inspectFolder(repo, folder.id);
    expect(r.stats).toEqual({ parsed: 1, reused: 3, analyzed: true, recovered: 0, failed: 0 });
  });

  it('regras novas (outra chave) refazem só a análise; leitor novo relê a mensagem', async () => {
    const { repo } = setup();
    const folder = await repo.createFolder('Lote');
    await addEmails(repo, folder.id, EMAILS);
    const first = await inspectFolder(repo, folder.id);

    const cached = (await repo.getAnalyses(folder.id))!;
    await repo.putAnalyses(folder.id, { ...cached, key: 'versao-antiga-das-regras' });
    expect((await inspectFolder(repo, folder.id)).stats).toEqual({
      parsed: 0,
      reused: 3,
      analyzed: true,
      recovered: 0,
      failed: 0,
    });

    const old = (await repo.getReadings(folder.id)).get(first.emails[0]!.id)!;
    await repo.putReadings(folder.id, [{ ...old, parserVersion: 0 }]);
    expect((await inspectFolder(repo, folder.id)).stats.parsed).toBe(1);
  });

  it('apagar mensagem ou pasta apaga a leitura e a análise guardadas', async () => {
    const { repo } = setup();
    const folder = await repo.createFolder('Lote');
    await addEmails(repo, folder.id, EMAILS);
    const r = await inspectFolder(repo, folder.id);
    await repo.deleteMessage(r.emails[0]!.id);
    expect((await repo.getReadings(folder.id)).has(r.emails[0]!.id)).toBe(false);
    await repo.deleteFolder(folder.id);
    expect((await repo.getReadings(folder.id)).size).toBe(0);
    expect(await repo.getAnalyses(folder.id)).toBeUndefined();
  });

  it('com o cofre, leituras e análises ficam cifradas (nada legível no banco)', async () => {
    const { name, repo } = setup();
    const folder = await repo.createFolder('Lote');
    await addEmails(repo, folder.id, EMAILS);
    await inspectFolder(repo, folder.id); // gera cache aberto
    await repo.enableVault('cavalo-azul-bateria-7');
    const again = await inspectFolder(repo, folder.id); // cache recriado, agora cifrado
    expect(again.stats.parsed).toBe(3);

    const db = await openDB(name);
    const dump = JSON.stringify([...(await db.getAll('readings')), ...(await db.getAll('analyses'))]);
    const readings = await db.getAll('readings');
    db.close();
    expect(readings.every((r) => r.sealed && r.sealedIv && !r.value)).toBe(true);
    expect(dump).not.toContain('Proposta confidencial');
    expect(dump).not.toContain('golpe-banco');

    expect((await inspectFolder(repo, folder.id)).stats).toEqual({
      parsed: 0,
      reused: 3,
      analyzed: false,
      recovered: 0,
      failed: 0,
    });
    await repo.lockVault();
    await expect(inspectFolder(repo, folder.id)).rejects.toBeInstanceOf(VaultLockedError);
  });

  it('idade de domínio entra na análise sem reler as mensagens (SEG-03)', async () => {
    const { repo } = setup();
    const folder = await repo.createFolder('Lote');
    await addEmails(repo, folder.id, EMAILS);
    await inspectFolder(repo, folder.id);
    const now = Date.parse('2026-10-18T12:00:00Z');
    const r = await inspectFolder(repo, folder.id, {
      now,
      domains: { 'lojanova.com.br': { createdAt: '2026-10-15T12:00:00Z', checkedAt: now } },
    });
    expect(r.stats).toEqual({ parsed: 0, reused: 3, analyzed: true, recovered: 0, failed: 0 });
    const loja = r.emails.find((e) => e.parsed.from.domain === 'lojanova.com.br')!;
    const signal = loja.analysis.signals.find((s) => s.ruleId === 'new-domain')!;
    expect(signal.message).toContain('registrado há 3 dias');
    expect(signal.points).toBe(20);
    // guardado: a próxima abertura já sabe
    expect((await repo.getAnalyses(folder.id))!.domains['lojanova.com.br']!.createdAt).toBe(
      '2026-10-15T12:00:00Z',
    );
  });

  it('a chave muda com o conjunto de mensagens e com a idade dos domínios', () => {
    const metas = [{ id: 'a', sha256: '1' }] as unknown as Parameters<typeof analysisKey>[0];
    const base = analysisKey(metas, { ageDays: {} });
    expect(analysisKey(metas, { ageDays: { 'x.com': 3 } })).not.toBe(base);
    expect(
      analysisKey([...metas, { id: 'b', sha256: '2' }] as unknown as typeof metas, { ageDays: {} }),
    ).not.toBe(base);
    expect(
      factsFromDomains(
        { 'x.com': { createdAt: '2026-10-01T00:00:00Z', checkedAt: 0 } },
        Date.parse('2026-10-11T00:00:00Z'),
      ),
    ).toEqual({
      ageDays: { 'x.com': 10 },
    });
  });

  it('guarda o resumo de remetentes; pasta de enviados conta destinatários (SEG-05)', async () => {
    const { repo } = setup();
    const inbox = await repo.createFolder('Entrada');
    await addEmails(repo, inbox.id, EMAILS);
    const r = await inspectFolder(repo, inbox.id);
    expect(r.senders.from['ana@cliente.com.br']!.count).toBe(1);
    expect((await repo.getAnalyses(inbox.id))!.senders).toEqual(r.senders);

    const sent = await repo.createFolder('Enviados');
    await addEmails(repo, sent.id, [
      {
        from: 'Eu <contato@imobiliaria.com.br>',
        to: 'Ana <ana@cliente.com.br>',
        subject: 'Re: proposta',
        text: 'Ok',
      },
    ]);
    const s = await inspectFolder(repo, sent.id, { kind: 'sent' });
    expect(s.senders.wroteTo['ana@cliente.com.br']!.count).toBe(1);
    expect(Object.keys(s.senders.from)).toHaveLength(0);
    // mudar o tipo da pasta refaz o resumo sem reler as mensagens
    const again = await inspectFolder(repo, sent.id);
    expect(again.stats.parsed).toBe(0);
    expect(again.senders.from['contato@imobiliaria.com.br']!.count).toBe(1);
  });

  it('lê QR Codes das imagens uma vez e guarda junto da leitura (SEG-08)', async () => {
    const { repo } = setup();
    const folder = await repo.createFolder('Lote');
    await addEmails(repo, folder.id, [
      {
        from: 'Condomínio <adm@condominio.com.br>',
        subject: 'Boleto de outubro',
        text: 'Escaneie o QR Code para pagar.',
        attachments: [{ name: 'qr.png', mimeType: 'image/png', base64: btoa('x'.repeat(400)) }],
      },
    ]);
    const decoder = vi.fn(async () => [
      { text: 'https://boleto-condominio.pages.dev/pagar', source: 'qr.png' },
    ]);
    const first = await inspectFolder(repo, folder.id, { qrDecoder: decoder });
    expect(decoder).toHaveBeenCalledTimes(1);
    expect(first.emails[0]!.parsed.qrCodes![0]!.link!.host).toBe('boleto-condominio.pages.dev');
    expect(first.emails[0]!.analysis.signals.some((s) => s.ruleId === 'qr-code' && s.tone === 'danger')).toBe(
      true,
    );
    const again = await inspectFolder(repo, folder.id, { qrDecoder: decoder });
    expect(decoder).toHaveBeenCalledTimes(1);
    expect(again.emails[0]!.parsed.qrCodes).toHaveLength(1);
  });
});
