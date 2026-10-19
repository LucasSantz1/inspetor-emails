import { buildEml, type EmlOptions } from '@/test/eml-builder';
import { analyzeEmail } from '../analysis/engine.js';
import { historyFor, mergeSummaries, summarizeFolder } from '../history/sender-history.js';
import { trustScore } from '../history/trust.js';
import { parseEmail } from '../parse-email.js';

const AUTH_OK =
  'mx.imobiliaria.com.br; spf=pass smtp.mailfrom=cliente.com.br; dkim=pass header.d=cliente.com.br; dmarc=pass';
const NOW = Date.parse('2026-10-19T12:00:00Z');

function mail(o: EmlOptions) {
  const parsed = parseEmail(buildEml(o), 'm.eml');
  return { parsed, analysis: analyzeEmail(parsed) };
}

const ana = (date: string, subject: string, extra: EmlOptions = {}) =>
  mail({
    from: 'Ana Souza <ana@cliente.com.br>',
    subject,
    date,
    text: 'Bom dia, segue a minha resposta sobre o apartamento.',
    headers: { 'Authentication-Results': AUTH_OK },
    ...extra,
  });

describe('histórico do remetente (SEG-05)', () => {
  const inbox = [
    ana('Mon, 01 Jun 2026 10:00:00 -0300', 'Visita ao apartamento'),
    ana('Tue, 14 Jul 2026 10:00:00 -0300', 'Proposta'),
    ana('Fri, 16 Oct 2026 10:00:00 -0300', 'Documentos para o contrato'),
  ];

  it('conta mensagens, datas e assuntos; desconta o próprio e-mail', () => {
    const dir = summarizeFolder(inbox);
    const current = inbox[2]!;
    const h = historyFor(dir, current.parsed, current.analysis.level);
    expect(h.previous).toBe(2);
    expect(h.firstTime).toBe(false);
    expect(h.recent.map((m) => m.subject)).toEqual(['Proposta', 'Visita ao apartamento']);
    expect(new Date(h.firstSeen!).toISOString()).toBe('2026-06-01T13:00:00.000Z');
  });

  it('primeira vez: nem o endereço nem o domínio escreveram', () => {
    const stranger = mail({
      from: 'Financeiro <financeiro@imobiliaria-pagamentos.com>',
      subject: 'Boleto do aluguel',
      text: 'Segue o boleto atualizado.',
    });
    const dir = mergeSummaries([summarizeFolder(inbox), summarizeFolder([stranger])]);
    const h = historyFor(dir, stranger.parsed, stranger.analysis.level);
    expect(h.firstTime).toBe(true);
    expect(h.domainPrevious).toBe(0);
  });

  it('pasta de enviados: vira "você já escreveu para este endereço"', () => {
    const sent = summarizeFolder(
      [mail({ from: 'Corretor <contato@imobiliaria.com.br>', to: 'Bia <bia@novo.com.br>', subject: 'Olá' })],
      'sent',
    );
    const bia = mail({ from: 'Bia <bia@novo.com.br>', subject: 'Re: Olá', text: 'Obrigada!' });
    const dir = mergeSummaries([sent, summarizeFolder([bia])]);
    const h = historyFor(dir, bia.parsed, bia.analysis.level);
    expect(h.wroteTo).toBe(1);
    expect(h.firstTime).toBe(false);
  });

  it('golpista que insiste não ganha histórico; mensagens na pasta de spam contam como alerta', () => {
    const scam = () =>
      mail({
        from: 'Banco Itau <seguranca@itau-atualiza.top>',
        subject: 'Atualize seus dados',
        text: 'Atualize seus dados cadastrais agora ou sua conta será bloqueada.',
      });
    const dir = mergeSummaries([summarizeFolder([scam(), scam()], 'junk'), summarizeFolder([scam()])]);
    const last = scam();
    const h = historyFor(dir, last.parsed, last.analysis.level);
    expect(h.previous).toBe(0);
    expect(h.flaggedBefore).toBe(2);
  });
});

describe('nota de confiança e selo verde (SEG-06)', () => {
  it('selo: SPF e DKIM aprovados, histórico e nenhum alerta', () => {
    const inbox = [
      ana('Mon, 01 Jun 2026 10:00:00 -0300', 'Visita'),
      ana('Tue, 14 Jul 2026 10:00:00 -0300', 'Proposta'),
      ana('Fri, 16 Oct 2026 10:00:00 -0300', 'Contrato'),
    ];
    const current = inbox[2]!;
    const t = trustScore(current.analysis, historyFor(summarizeFolder(inbox), current.parsed, 'ok'), NOW);
    expect(current.analysis.level).toBe('ok');
    expect(t.seal).toBe(true);
    expect(t.score).toBeGreaterThanOrEqual(80);
    expect(t.label).toBe('confiavel');
    expect(t.factors.some((f) => f.text.startsWith('Já escreveu 2 vezes'))).toBe(true);
  });

  it('sem autenticação não há selo, mesmo com histórico', () => {
    const inbox = [1, 2, 3].map((d) =>
      ana(`Mon, 0${d} Jun 2026 10:00:00 -0300`, `Assunto ${d}`, { headers: {} }),
    );
    const current = inbox[2]!;
    const t = trustScore(current.analysis, historyFor(summarizeFolder(inbox), current.parsed, 'ok'), NOW);
    expect(t.seal).toBe(false);
  });

  it('primeira vez de um estranho fica abaixo de 60; golpe fica no máximo em 5', () => {
    const stranger = mail({
      from: 'Fulano <fulano@desconhecido.com.br>',
      subject: 'Oi',
      text: 'Olá, tudo bem?',
    });
    const h = historyFor(summarizeFolder([stranger]), stranger.parsed, stranger.analysis.level);
    expect(trustScore(stranger.analysis, h, NOW).score).toBeLessThan(60);

    const scam = mail({
      from: 'Comunicado | Bradesco <cadastro-l3@ciacontabil2.com>',
      subject: 'Recadastro TOKEN',
      text: 'Prezado cliente, é necessário atualizar os seus dados cadastrais. Responda informando os dados.',
    });
    const t = trustScore(
      scam.analysis,
      historyFor(summarizeFolder([scam]), scam.parsed, scam.analysis.level),
      NOW,
    );
    expect(scam.analysis.level).toBe('golpe');
    expect(t.score).toBeLessThanOrEqual(5);
    expect(t.seal).toBe(false);
  });

  it('imitação de um cliente conhecido não herda a confiança dele', () => {
    const inbox = [
      ana('Mon, 01 Jun 2026 10:00:00 -0300', 'Visita'),
      ana('Tue, 14 Jul 2026 10:00:00 -0300', 'Proposta'),
    ];
    const fake = mail({
      from: 'Ana Souza <ana@cliemte.com.br>',
      subject: 'Nova conta para o sinal',
      text: 'Por favor, faça o depósito do sinal nesta nova conta.',
    });
    const dir = mergeSummaries([summarizeFolder(inbox), summarizeFolder([fake])]);
    const t = trustScore(fake.analysis, historyFor(dir, fake.parsed, fake.analysis.level), NOW);
    expect(t.seal).toBe(false);
    expect(t.score).toBeLessThan(40);
  });
});
