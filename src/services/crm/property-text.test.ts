import type { CrmProperty } from '@/shared/crm-providers';
import { insertAt, priceLine, propertyText } from './property-text';

const ap: CrmProperty = {
  id: 'AP0123',
  code: 'AP0123',
  title: 'Apartamento 2 dormitórios no Centro',
  salePrice: 450000,
  area: 68,
  bedrooms: 2,
  suites: 1,
  parking: 1,
  neighborhood: 'Centro',
  city: 'Jacareí',
  state: 'SP',
  url: 'https://www.exemplo.com.br/imovel/AP0123',
};

describe('texto do imóvel para o e-mail', () => {
  it('monta um bloco legível para o cliente', () => {
    expect(propertyText(ap)).toBe(
      [
        'Apartamento 2 dormitórios no Centro',
        'Venda: R$ 450.000 · 68 m² · 2 dorm. (1 suíte) · 1 vaga',
        'Centro, Jacareí - SP · Cód. AP0123',
        'Fotos e detalhes: https://www.exemplo.com.br/imovel/AP0123',
      ].join('\n'),
    );
  });

  it('mostra venda e aluguel, ou “sob consulta”', () => {
    expect(priceLine({ ...ap, rentPrice: 2500 })).toBe('Venda: R$ 450.000 · Aluguel: R$ 2.500/mês');
    expect(priceLine({ id: '1', code: '1', title: 'x' })).toBe('Preço sob consulta');
    expect(propertyText({ id: '1', code: '1', title: 'Terreno' })).toBe(
      'Terreno\nPreço sob consulta\nCód. 1',
    );
  });

  it('insere no cursor com linhas em branco ao redor', () => {
    expect(insertAt('', 'IMÓVEL', 0)).toBe('IMÓVEL');
    expect(insertAt('\n\nEm 1/1, Ana escreveu:', 'IMÓVEL', 0)).toBe('IMÓVEL\n\nEm 1/1, Ana escreveu:');
    expect(insertAt('Olá, segue:', 'IMÓVEL', null)).toBe('Olá, segue:\n\nIMÓVEL');
    expect(insertAt('Olá, segue:\nAtt', 'IMÓVEL', 11)).toBe('Olá, segue:\n\nIMÓVEL\n\nAtt');
  });
});
