import { insertSignature, locateSignature, replaceSignature, signatureBlock } from './compose';

const QUOTE = '\n\nEm 16/10/2026 10:00, Ana <ana@cliente.com.br> escreveu:\n> Oi';

describe('assinatura no corpo (PRD-10)', () => {
  it('mensagem nova: assinatura no fim; resposta: antes do texto citado', () => {
    expect(insertSignature('', 'Paula\nImobiliária Exemplo')).toBe('\n\n-- \nPaula\nImobiliária Exemplo');
    const reply = insertSignature(QUOTE, 'Paula');
    expect(reply.indexOf('-- \nPaula')).toBeLessThan(reply.indexOf('escreveu:'));
  });

  it('troca a assinatura ao mudar de conta e acha onde ela está para a logo', () => {
    const body = 'Bom dia!' + signatureBlock('Paula') + QUOTE;
    const swapped = replaceSignature(body, 'Paula', 'Rui\nCorretor');
    expect(swapped).toContain('-- \nRui\nCorretor');
    expect(swapped).not.toContain('-- \nPaula');
    const at = locateSignature(swapped, 'Rui\nCorretor')!;
    expect(swapped.slice(at.start, at.end)).toBe(signatureBlock('Rui\nCorretor'));
    expect(locateSignature('sem assinatura', 'Rui')).toBeNull();
    expect(replaceSignature(body, 'Paula', '')).toBe('Bom dia!' + QUOTE);
  });
});
