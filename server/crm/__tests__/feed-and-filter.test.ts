import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CrmError } from '../errors.js';
import { filterProperties, toNumber, pick, fillPropertyUrl } from '../normalize.js';
import { parsePropertyFeed } from '../xml-feed.js';

const fixture = (name: string) => readFileSync(path.join(import.meta.dirname, 'fixtures', name), 'utf8');
const query = (q: Partial<Parameters<typeof filterProperties>[1]> = {}) => ({
  text: '',
  purpose: 'qualquer' as const,
  limit: 20,
  ...q,
});

describe('números e caminhos', () => {
  it('entende preços em formatos brasileiros e internacionais', () => {
    expect(toNumber('450000')).toBe(450000);
    expect(toNumber('450000.00')).toBe(450000);
    expect(toNumber('450.000,00')).toBe(450000);
    expect(toNumber('R$ 1.234,56')).toBe(1234.56);
    expect(toNumber('1,234.56')).toBe(1234.56);
    expect(toNumber('450.000')).toBe(450000);
    expect(toNumber({ '#text': '68', '@_unit': 'square metres' })).toBe(68);
    expect(toNumber('sob consulta')).toBeUndefined();
  });

  it('lê caminhos com índices e monta o link do imóvel', () => {
    expect(pick({ a: { b: [{ c: 1 }] } }, 'a.b.0.c')).toBe(1);
    expect(fillPropertyUrl('https://site.com/imovel/{codigo}', 'AP 1')).toBe(
      'https://site.com/imovel/AP%201',
    );
    expect(fillPropertyUrl('javascript:alert(1)//{codigo}', '1')).toBeUndefined();
  });
});

describe('XML dos portais', () => {
  it('lê o formato VRSync (ZAP / Viva Real)', () => {
    const list = parsePropertyFeed(fixture('vrsync.xml'));
    expect(list).toHaveLength(3);
    const [ap, casa, kit] = list;
    expect(ap).toMatchObject({
      code: 'AP0123',
      title: 'Apartamento 2 dormitórios com sacada no Centro',
      type: 'Apartamento',
      purpose: 'venda',
      salePrice: 450000,
      neighborhood: 'Centro',
      city: 'Jacareí',
      state: 'SP',
      bedrooms: 2,
      parking: 1,
      area: 68,
      photo: 'https://fotos.exemplo.com.br/ap0123-1.jpg',
      url: 'https://www.exemplo.com.br/imovel/AP0123',
    });
    expect(ap!.description).toBe('Lindo apartamento reformado, 2 dormitórios .');
    expect(ap!.rentPrice).toBeUndefined();
    expect(casa).toMatchObject({
      purpose: 'venda-aluguel',
      salePrice: 890000,
      rentPrice: 4500,
      type: 'Casa',
    });
    expect(casa!.title).toBe('Casa · 3 dorm. · Jardim Aquarius');
    expect(kit).toMatchObject({ purpose: 'aluguel', rentPrice: 1200, type: 'Kitnet' });
  });

  it('usa o link do site quando o XML não traz o endereço do imóvel', () => {
    const list = parsePropertyFeed(fixture('vrsync.xml'), (c) => `https://site.com/i/${c}`);
    expect(list[1]!.url).toBe('https://site.com/i/CA0456');
    expect(list[0]!.url).toBe('https://www.exemplo.com.br/imovel/AP0123');
  });

  it('lê o formato “Carga ZAP”', () => {
    const [p] = parsePropertyFeed(fixture('carga-zap.xml'));
    expect(p).toMatchObject({
      code: '3021',
      type: 'Cobertura',
      salePrice: 720000,
      bedrooms: 3,
      parking: 2,
      area: 140,
      photo: 'https://fotos.exemplo.com.br/3021-a.jpg',
      city: 'Taubaté',
    });
  });

  it('recusa XML com entidades, HTML e formatos desconhecidos', () => {
    const bomb = '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa">]><x>&a;</x>';
    expect(() => parsePropertyFeed(bomb)).toThrow(CrmError);
    expect(() => parsePropertyFeed('Página não encontrada')).toThrow(/não devolveu um XML/);
    expect(() => parsePropertyFeed('<rss><channel></channel></rss>')).toThrow(/não reconhecido/);
    expect(parsePropertyFeed('<ListingDataFeed><Listings></Listings></ListingDataFeed>')).toEqual([]);
  });
});

describe('filtro local de imóveis', () => {
  const list = parsePropertyFeed(fixture('vrsync.xml')).concat(parsePropertyFeed(fixture('carga-zap.xml')));

  it('acha pelo código mesmo com formatação diferente', () => {
    expect(filterProperties(list, query({ text: 'ap0123' })).properties[0]!.code).toBe('AP0123');
    expect(filterProperties(list, query({ text: 'AP-0123' })).properties[0]!.code).toBe('AP0123');
  });

  it('busca por bairro/cidade sem acento e exige todas as palavras', () => {
    expect(filterProperties(list, query({ text: 'jacarei' })).total).toBe(2);
    expect(filterProperties(list, query({ text: 'jardim jacarei' })).properties.map((p) => p.code)).toEqual([
      'KT0789',
    ]);
    expect(filterProperties(list, query({ text: 'taubate cobertura' })).total).toBe(1);
  });

  it('filtra por finalidade, quartos e preço máximo', () => {
    expect(
      filterProperties(list, query({ purpose: 'aluguel' }))
        .properties.map((p) => p.code)
        .sort(),
    ).toEqual(['CA0456', 'KT0789']);
    expect(filterProperties(list, query({ minBedrooms: 3 })).total).toBe(2);
    expect(
      filterProperties(list, query({ purpose: 'venda', maxPrice: 500000 })).properties.map((p) => p.code),
    ).toEqual(['AP0123']);
    expect(
      filterProperties(list, query({ purpose: 'aluguel', maxPrice: 2000 })).properties.map((p) => p.code),
    ).toEqual(['KT0789']);
  });

  it('respeita o limite e informa o total', () => {
    const r = filterProperties(list, query({ limit: 2 }));
    expect(r.properties).toHaveLength(2);
    expect(r.total).toBe(4);
  });
});
