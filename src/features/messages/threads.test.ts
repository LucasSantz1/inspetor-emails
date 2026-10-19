import { analyzeEmail, parseEmail } from '@/core';
import type { InspectedEmail } from '@/services/inspection';
import { buildEml, type EmlOptions } from '@/test/eml-builder';
import { conversationSubjectKey, groupConversations, previewText, sortConversations } from './threads';

let n = 0;
function email(o: EmlOptions & { id?: string; unread?: boolean }): InspectedEmail {
  const id = o.id ?? `m${++n}`;
  const parsed = parseEmail(buildEml(o), `${id}.eml`);
  return {
    id,
    meta: {
      id,
      folderId: 'f',
      fileName: `${id}.eml`,
      size: 1,
      sha256: id,
      dedupeKey: id,
      addedAt: 0,
      ...(o.unread !== undefined
        ? {
            remote: {
              uid: n,
              flags: o.unread ? [] : ['\\Seen'],
            } as unknown as InspectedEmail['meta']['remote'],
          }
        : {}),
    },
    parsed,
    analysis: analyzeEmail(parsed),
    searchText: '',
  };
}

describe('conversas (PRD-01)', () => {
  it('junta pelas referências de resposta, em ordem de data', () => {
    const a = email({
      id: 'a',
      from: 'Ana <ana@cliente.com.br>',
      subject: 'Visita ao apartamento',
      date: 'Mon, 05 Oct 2026 10:00:00 -0300',
      headers: { 'Message-ID': '<1@cliente.com.br>' },
    });
    const b = email({
      id: 'b',
      from: 'Corretor <joao@imobiliaria.com.br>',
      to: 'ana@cliente.com.br',
      subject: 'RE: Visita ao apartamento',
      date: 'Mon, 05 Oct 2026 11:00:00 -0300',
      headers: { 'Message-ID': '<2@imobiliaria.com.br>', 'In-Reply-To': '<1@cliente.com.br>' },
    });
    const c = email({
      id: 'c',
      from: 'Ana <ana@cliente.com.br>',
      subject: 'Re: Re: Visita ao apartamento (sábado)',
      date: 'Tue, 06 Oct 2026 09:00:00 -0300',
      headers: {
        'Message-ID': '<3@cliente.com.br>',
        References: '<1@cliente.com.br> <2@imobiliaria.com.br>',
      },
    });
    const other = email({ id: 'x', from: 'Outro <o@outro.com.br>', subject: 'Proposta de seguro' });
    const convs = groupConversations([c, other, a, b]);
    const visita = convs.find((cv) => cv.emails.length === 3)!;
    expect(visita.emails.map((e) => e.id)).toEqual(['a', 'b', 'c']);
    expect(visita.latest.id).toBe('c');
    expect(visita.id).toBe('a');
    expect(visita.subject).toBe('Visita ao apartamento');
    expect(visita.senders).toEqual(['Ana', 'Corretor']);
    expect(convs).toHaveLength(2);
  });

  it('sem cabeçalhos, junta pelo assunto só quando há alguém em comum', () => {
    const a = email({
      from: 'Ana <ana@cliente.com.br>',
      to: 'contato@imob.com.br',
      subject: 'Contrato do imóvel 4521',
    });
    const b = email({
      from: 'Contato <contato@imob.com.br>',
      to: 'ana@cliente.com.br',
      subject: 'ENC: Contrato do imóvel 4521',
    });
    const stranger = email({
      from: 'Bia <bia@x.com.br>',
      to: 'vendas@y.com.br',
      subject: 'Contrato do imóvel 4521',
    });
    const convs = groupConversations([a, b, stranger]);
    expect(convs.map((c) => c.emails.length).sort()).toEqual([1, 2]);
  });

  it('assunto genérico não junta mensagens diferentes', () => {
    const a = email({ from: 'Ana <ana@c.com.br>', to: 'contato@imob.com.br', subject: 'Olá' });
    const b = email({ from: 'Ana <ana@c.com.br>', to: 'contato@imob.com.br', subject: 'Re: Olá' });
    expect(groupConversations([a, b])).toHaveLength(2);
  });

  it('a conversa leva a pior classificação e conta as não lidas', () => {
    const ok = email({
      from: 'Ana <ana@cliente.com.br>',
      subject: 'Chaves',
      headers: { 'Message-ID': '<k1@c>' },
      unread: false,
    });
    const golpe = email({
      from: 'Bradesco <x@golpe-site.top>',
      subject: 'Re: Chaves',
      headers: { 'In-Reply-To': '<k1@c>' },
      text: 'Atualize seus dados cadastrais, token.',
      unread: true,
    });
    const [conv] = groupConversations([ok, golpe]);
    expect(conv!.level).toBe('golpe');
    expect(conv!.unread).toBe(1);
  });

  it('ordena conversas como a lista (mais perigosas ou mais recentes primeiro)', () => {
    const old = email({ from: 'A <a@a.com.br>', subject: 'Antiga', date: 'Thu, 01 Oct 2026 10:00:00 -0300' });
    const recent = email({
      from: 'B <b@b.com.br>',
      subject: 'Recente',
      date: 'Fri, 09 Oct 2026 10:00:00 -0300',
    });
    const convs = groupConversations([old, recent]);
    expect(sortConversations(convs, 'newest').map((c) => c.subject)).toEqual(['Recente', 'Antiga']);
    expect(sortConversations(convs, 'oldest').map((c) => c.subject)).toEqual(['Antiga', 'Recente']);
  });

  it('chave de assunto ignora Re/Enc, maiúsculas e acentos', () => {
    expect(conversationSubjectKey('RES: Enc: Proposta  Imóvel')).toBe('proposta imovel');
  });
});

describe('prévia de duas linhas', () => {
  it('usa o texto novo, sem citação nem assinatura', () => {
    const text =
      'Oi João,\n\nPodemos marcar a visita no sábado?\n\nObrigada\n--\nAna Prado\n(34) 9999-0000\n\n> Em 01/10, João escreveu:\n> Segue a proposta.';
    expect(previewText(text)).toBe('Oi João, Podemos marcar a visita no sábado? Obrigada');
  });

  it('para no "Em ... escreveu:" e corta textos longos', () => {
    expect(previewText('Aceito.\nEm seg., 5 de out. de 2026, Ana escreveu:\nqualquer coisa')).toBe('Aceito.');
    const long = previewText('palavra '.repeat(80), 60);
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long.endsWith('…')).toBe(true);
  });
});
