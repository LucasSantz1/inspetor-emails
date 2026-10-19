import { buildEml, type EmlOptions } from '@/test/eml-builder';
import { analyzeBatch } from '../analysis/batch.js';
import { analyzeEmail } from '../analysis/engine.js';
import type { Rule } from '../analysis/types.js';
import { parseEmail } from '../parse-email.js';

const analyze = (o: EmlOptions) => analyzeEmail(parseEmail(buildEml(o), 'teste.eml'));
const ruleIds = (o: EmlOptions) =>
  analyze(o)
    .signals.filter((s) => s.points > 0)
    .map((s) => s.ruleId);

describe('classificação', () => {
  it('golpe: marca de banco em domínio sem relação pedindo dados', () => {
    const a = analyze({
      from: 'Comunicado | Bradesco <cadastro-l3@ciacontabil2.com>',
      subject: 'Recadastro TOKEN | 9839150',
      text: 'Prezado cliente, é necessário atualizar os seus dados cadastrais. Responda a este e-mail informando os dados.',
    });
    expect(a.level).toBe('golpe');
    expect(a.signals[0]!.ruleId).toBe('brand-impersonation');
  });

  it('normal: remetente oficial da marca', () => {
    const a = analyze({
      from: 'Meta for Business <noreply@business-updates.facebook.com>',
      subject: 'Seus anúncios foram aprovados',
      text: 'Seus anúncios foram aprovados e devem começar a ser veiculados em breve.',
    });
    expect(a.level).toBe('ok');
    expect(a.signals.some((s) => s.tone === 'positive' && s.ruleId === 'brand-impersonation')).toBe(true);
  });

  it('spam: mensagem marcada pelo filtro do servidor', () => {
    const a = analyze({
      subject: '***SPAM*** Conforto inteligente para sua casa',
      headers: { 'X-Spam-Flag': 'YES', 'X-Spam-Status': 'Yes, score=11.9' },
      text: 'Compre agora.',
    });
    expect(a.serverSpam).toEqual({ flagged: true, score: 11.9 });
    expect(a.level).toBe('spam');
  });

  it('atenção: domínio com acento (IDN) sem outros sinais', () => {
    expect(
      analyze({ from: 'TMatheaço <c@xn--tmatheao-y0a.com.br>', text: 'Proposta comercial.' }).level,
    ).toBe('atencao');
  });

  it('golpe: domínio com alfabetos misturados', () => {
    expect(analyze({ from: 'Suporte <s@xn--pple-43d.com>', text: 'Olá' }).level).toBe('golpe');
  });

  it('lê falhas de SPF/DMARC do servidor', () => {
    const a = analyze({
      headers: { 'Authentication-Results': 'mx.ex.com; spf=fail smtp.mailfrom=x; dkim=none; dmarc=fail' },
      text: 'oi',
    });
    expect(a.auth).toEqual({ spf: 'fail', dkim: 'none', dmarc: 'fail' });
    expect(a.level).toBe('golpe');
  });

  it('não pune newsletters com rastreamento de cliques', () => {
    expect(
      ruleIds({
        headers: { 'List-Unsubscribe': '<https://ex.com/sair>' },
        html: '<a href="https://click.rastreio.com/x">www.loja.com.br</a>',
      }),
    ).toEqual(['links']);
  });
});

describe('análise em lote', () => {
  it('detecta a mesma mensagem enviada por domínios diferentes', () => {
    const body =
      'Conforme orientação recebida, estou encaminhando meu currículo e foto pessoal em anexo para avaliação.';
    const emails = ['viaflex2.com', 'viaflex4.com', 'outro9.com'].map((d) =>
      parseEmail(
        buildEml({ from: `Leticia <leticia@${d}>`, subject: 'Documentos de Leticia', text: body }),
        d,
      ),
    );
    const results = analyzeBatch(emails);
    results.forEach((r) => expect(r.signals.some((s) => s.ruleId === 'campaign' && s.points > 0)).toBe(true));
  });

  it('encaminhamento legítimo não vira campanha suspeita', () => {
    const text = 'Segue minuta de compra e venda pré-preenchida com as informações recebidas do comprador.';
    const results = analyzeBatch([
      parseEmail(buildEml({ from: 'a@hotmail.com', subject: 'Contrato imóvel 123', text }), '1'),
      parseEmail(buildEml({ from: 'b@caixa.gov.br', subject: 'ENC: Contrato imóvel 123', text }), '2'),
    ]);
    results.forEach((r) => expect(r.level).toBe('ok'));
  });
});

describe('extensibilidade', () => {
  it('aceita regras personalizadas e isola regras com defeito', () => {
    const custom: Rule = {
      id: 'palavra-proibida',
      label: 'Palavra proibida',
      evaluate: ({ normalizedContent }) =>
        normalizedContent.includes('bitcoin')
          ? [
              {
                ruleId: 'palavra-proibida',
                category: 'phishing',
                tone: 'danger',
                points: 60,
                message: 'Fala de bitcoin',
              },
            ]
          : [],
    };
    const broken: Rule = {
      id: 'quebrada',
      label: 'Quebrada',
      evaluate: () => {
        throw new Error('falhou');
      },
    };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const a = analyzeEmail(parseEmail(buildEml({ text: 'Invista em Bitcoin' }), 'x'), {
      rules: [broken, custom],
    });
    expect(a.level).toBe('golpe');
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('correções achadas pela medição (SEG-01)', () => {
  const analyzeOne = (o: EmlOptions) => analyzeEmail(parseEmail(buildEml(o), 'teste.eml'));

  it('reconhece a marca escrita com acento («Itaú Unibanco»)', () => {
    const a = analyzeOne({
      from: 'Itaú Unibanco <comunicado@digital-online.shop>',
      text: 'Atualize seus dados.',
    });
    expect(a.signals.some((s) => s.ruleId === 'brand-impersonation' && s.points === 50)).toBe(true);
    expect(a.level).toBe('golpe');
  });

  it('pedido de troca de conta ou chave Pix vira alerta, mesmo de e-mail pessoal', () => {
    const a = analyzeOne({
      from: 'Proprietário <dono.imovel@gmail.com>',
      subject: 'Nova chave Pix para o repasse',
      text: 'Mudei de banco. A partir deste mês o repasse do aluguel deve ir para a nova chave Pix 123.',
    });
    expect(a.signals.some((s) => s.ruleId === 'bank-change')).toBe(true);
    expect(a.level).toBe('suspeito');
  });

  it('«nova conta» sem assunto de pagamento não dispara', () => {
    const a = analyzeOne({ text: 'Crie uma nova conta no portal para acompanhar o processo.' });
    expect(a.signals.some((s) => s.ruleId === 'bank-change')).toBe(false);
  });

  it('muito ponto de spam não vira "suspeito" sem indício de golpe', () => {
    const a = analyzeOne({
      from: 'Ofertas <promo@xkqzrt.top>',
      subject: '***SPAM*** Desconto',
      headers: { 'X-Spam-Flag': 'YES', 'X-Spam-Status': 'Yes, score=14' },
      text: 'Compre já, urgente, última chance, imediatamente.',
    });
    expect(a.level).toBe('spam');
  });
});

describe('conversa não é campanha', () => {
  it('respostas de domínios diferentes com o mesmo assunto não viram "mesma mensagem"', () => {
    const a = parseEmail(
      buildEml({
        from: 'Ana <ana@gmail.com>',
        subject: 'Visita ao apartamento do Jardim América',
        headers: { 'Message-ID': '<a@g>' },
        text: 'Quero visitar no sábado.',
      }),
      'a.eml',
    );
    const b = parseEmail(
      buildEml({
        from: 'João <joao@imobiliaria.com.br>',
        subject: 'RE: Visita ao apartamento do Jardim América',
        headers: { 'In-Reply-To': '<a@g>' },
        text: 'Sábado às 10h está ótimo.',
      }),
      'b.eml',
    );
    const [ra, rb] = analyzeBatch([a, b]);
    expect(ra!.signals.some((s) => s.ruleId === 'campaign')).toBe(false);
    expect(rb!.signals.some((s) => s.ruleId === 'campaign')).toBe(false);
  });
});
