import { inspectedFrom } from '@/test/fixtures';
import { buildOverview } from './aggregate';

describe('buildOverview', () => {
  const emails = inspectedFrom([
    { from: 'a@loja.com.br', date: 'Thu, 15 Oct 2026 10:00:00 -0300', text: 'oi' },
    { from: 'b@mail.loja.com.br', date: 'Thu, 15 Oct 2026 23:30:00 -0300', text: 'oi' },
    {
      from: 'Bradesco <x@neobrasil2.com>',
      date: 'Fri, 16 Oct 2026 09:00:00 -0300',
      subject: 'Recadastro TOKEN',
      text: 'Atualize seus dados cadastrais',
    },
    { from: 'c@xn--tmatheao-y0a.com.br', date: '', text: 'proposta' },
  ]);
  const o = buildOverview(emails);

  it('conta níveis e problemas', () => {
    expect(o.total).toBe(4);
    expect(o.levels.golpe).toBe(1);
    expect(o.flagged).toBe(1);
    expect(o.idnSenders).toBe(1);
  });

  it('agrupa por dia no fuso de Brasília (23:30 continua no dia 15)', () => {
    expect(o.byDay.map((d) => [d.key, d.total])).toEqual([
      ['2026-10-15', 2],
      ['2026-10-16', 1],
    ]);
    expect(o.undatedCount).toBe(1);
  });

  it('agrupa remetentes pelo domínio da organização, em forma legível', () => {
    expect(o.topSenders[0]).toMatchObject({ domain: 'loja.com.br', total: 2 });
    expect(o.topSenders.map((s) => s.domain)).toContain('tmatheaço.com.br');
  });

  it('lista os sinais mais frequentes com rótulo', () => {
    expect(o.topSignals.find((s) => s.ruleId === 'brand-impersonation')).toMatchObject({
      label: 'Imitação de marca conhecida',
      count: 1,
    });
  });
});
