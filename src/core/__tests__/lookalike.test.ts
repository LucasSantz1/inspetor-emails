import { buildEml, type EmlOptions } from '@/test/eml-builder';
import { analyzeEmail } from '../analysis/engine.js';
import { editDistance, findLookalike, visualSkeleton } from '../domain/lookalike.js';
import { parseEmail } from '../parse-email.js';

const KNOWN = [
  'mercadolivre.com.br',
  'itau.com.br',
  'paypal.com',
  'gmail.com',
  'governo.com.br',
  'docusign.net',
];
const changed = (host: string, known = KNOWN) =>
  findLookalike(host, known)
    ?.parts.filter((p) => p.changed)
    .map((p) => [p.shown, p.real]);

describe('domínio que imita outro (SEG-02)', () => {
  it('esqueleto visual junta grafias que parecem iguais', () => {
    expect(visualSkeleton('rnercadolivre')).toBe(visualSkeleton('mercadolivre'));
    expect(visualSkeleton('pаypаl')).toBe(visualSkeleton('paypal')); // «а» cirílico
    expect(visualSkeleton('itaú')).toBe(visualSkeleton('itau'));
    expect(visualSkeleton('g00gle')).toBe(visualSkeleton('google'));
    expect(visualSkeleton('vvhatsapp')).toBe(visualSkeleton('whatsapp'));
  });

  it('distância de edição conta troca de letras vizinhas como uma', () => {
    expect(editDistance('itua', 'itau')).toBe(1);
    expect(editDistance('mercado-livre', 'mercadolivre')).toBe(1);
    expect(editDistance('paypal', 'paypal')).toBe(0);
  });

  it('«rn» no lugar de «m»', () => {
    const m = findLookalike('rnercadolivre.com.br', KNOWN)!;
    expect(m.real).toBe('mercadolivre.com.br');
    expect(m.kind).toBe('visual');
    expect(changed('rnercadolivre.com.br')).toEqual([['rn', 'm']]);
    expect(m.summary).toBe('«rnercadolivre.com.br» imita «mercadolivre.com.br»: «rn» no lugar de «m».');
    // as partes recompõem os dois domínios
    expect(m.parts.map((p) => p.shown).join('')).toBe('rnercadolivre.com.br');
    expect(m.parts.map((p) => p.real).join('')).toBe('mercadolivre.com.br');
  });

  it('cirílico, inclusive em punycode, aponta cada letra trocada', () => {
    // pаypаl.com com dois «а» cirílicos, como chega no cabeçalho
    const m = findLookalike('xn--pypl-53dc.com', KNOWN)!;
    expect(m.shown).toBe('pаypаl.com');
    expect(changed('xn--pypl-53dc.com')).toEqual([
      ['а', 'a'],
      ['а', 'a'],
    ]);
    expect(m.summary).toContain('do alfabeto cirílico');
  });

  it('acento, número no lugar de letra e «m» no lugar de «rn»', () => {
    expect(findLookalike('itaú.com.br', KNOWN)!.summary).toContain('«ú» com acento no lugar de «u»');
    expect(findLookalike('gmai1.com', KNOWN)!.summary).toContain('o número «1» no lugar da letra «l»');
    expect(changed('govemo.com.br')).toEqual([['m', 'rn']]);
  });

  it('erro de digitação proposital: letra a mais, a menos, trocada de lugar', () => {
    expect(changed('mercado-livre.com.br')).toEqual([['-', '']]);
    expect(findLookalike('mercado-livre.com.br', KNOWN)!.kind).toBe('digitacao');
    expect(changed('docusing.net')).toEqual([['ng', 'gn']]);
    expect(findLookalike('docusing.net', KNOWN)!.summary).toContain('trocadas de lugar');
    expect(changed('paypall.com')).toEqual([['l', '']]);
  });

  it('não acusa o próprio domínio, subdomínios nem vizinhos legítimos', () => {
    expect(findLookalike('mercadolivre.com.br', KNOWN)).toBeNull();
    expect(findLookalike('emails.mercadolivre.com.br', KNOWN)).toBeNull();
    expect(findLookalike('mail.com', KNOWN)).toBeNull(); // provedor real, a uma letra de gmail.com
    expect(findLookalike('itau.com', KNOWN)).toBeNull(); // outro final: não é letra trocada
    expect(findLookalike('imobiliaria.com.br', KNOWN)).toBeNull();
    expect(findLookalike('', KNOWN)).toBeNull();
  });

  it('rótulo curto não gera alarme por digitação', () => {
    expect(findLookalike('bc.com.br', ['bb.com.br'])).toBeNull();
  });
});

describe('regra lookalike-domain', () => {
  const analyze = (o: EmlOptions) => analyzeEmail(parseEmail(buildEml(o), 'teste.eml'));

  it('remetente que imita marca vira golpe e traz o destaque', () => {
    const a = analyze({
      from: 'Mercado Livre <avisos@rnercadolivre.com.br>',
      text: 'Sua compra foi aprovada.',
    });
    const s = a.signals.find((x) => x.ruleId === 'lookalike-domain')!;
    expect(s.highlight?.real).toBe('mercadolivre.com.br');
    expect(s.highlight?.parts.some((p) => p.changed && p.shown === 'rn')).toBe(true);
    expect(a.level).toBe('golpe');
  });

  it('imitação do domínio da própria empresa (falso diretor)', () => {
    const a = analyze({
      from: 'Diretoria <diretor@imobiliarla.com.br>',
      to: 'financeiro@imobiliaria.com.br',
      subject: 'Pagamento urgente',
      text: 'Preciso que faça um pagamento hoje.',
    });
    const s = a.signals.find((x) => x.ruleId === 'lookalike-domain')!;
    expect(s.message).toContain('sua própria empresa');
    expect(s.highlight?.real).toBe('imobiliaria.com.br');
  });

  it('link para domínio falso também é apontado', () => {
    const a = analyze({
      from: 'Equipe <contato@lojaqualquer.com.br>',
      html: '<p>Veja o documento: <a href="https://docusing.net/assinar">assinar</a></p>',
    });
    const s = a.signals.find((x) => x.ruleId === 'lookalike-domain')!;
    expect(s.message).toMatch(/^Link para endereço falso: «docusing\.net» imita «docusign\.net»/);
  });

  it('e-mail legítimo da marca não dispara', () => {
    const a = analyze({ from: 'Mercado Livre <avisos@mercadolivre.com.br>', text: 'Sua compra.' });
    expect(a.signals.some((x) => x.ruleId === 'lookalike-domain')).toBe(false);
  });
});
