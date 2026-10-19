import { inspectDomain, registrableDomain } from '../domain/domain.js';
import { hostToUnicode } from '../domain/punycode.js';
import { decodeHeaderValue, parseStructuredHeader } from '../mime/headers.js';
import { parseAddressList } from '../mime/address.js';
import { decodeBodyText } from '../encoding/charset.js';

describe('punycode / domínios internacionalizados', () => {
  it('decodifica domínio com acento', () => {
    expect(hostToUnicode('xn--tmatheao-y0a.com.br')).toBe('tmatheaço.com.br');
  });

  it('decodifica domínio cirílico', () => {
    expect(hostToUnicode('xn--e1afmkfd.xn--p1ai')).toBe('пример.рф');
  });

  it('mantém rótulo inválido sem lançar erro', () => {
    expect(hostToUnicode('xn--!!!.com')).toBe('xn--!!!.com');
  });

  it('detecta mistura de alfabetos (imitação visual)', () => {
    const info = inspectDomain('xn--pple-43d.com'); // "аpple" com "а" cirílico
    expect(info.isIdn).toBe(true);
    expect(info.isMixedScript).toBe(true);
    expect(info.scripts).toContain('cirílico');
  });

  it('domínio comum não é IDN', () => {
    const info = inspectDomain('caixa.gov.br');
    expect(info).toMatchObject({
      isIdn: false,
      isMixedScript: false,
      isNonLatin: false,
      unicode: 'caixa.gov.br',
    });
  });
});

describe('registrableDomain', () => {
  it.each([
    ['mail.exemplo.com.br', 'exemplo.com.br'],
    ['a.b.caixa.gov.br', 'caixa.gov.br'],
    ['business-updates.facebook.com', 'facebook.com'],
    ['exemplo.com', 'exemplo.com'],
  ])('%s → %s', (input, expected) => {
    expect(registrableDomain(input)).toBe(expected);
  });
});

describe('cabeçalhos', () => {
  it('decodifica encoded-words em base64 e quoted-printable', () => {
    expect(decodeHeaderValue('=?UTF-8?B?U2V1cyBhbsO6bmNpb3MgZg==?= =?UTF-8?B?b3JhbSBhcHJvdmFkb3M=?=')).toBe(
      'Seus anúncios foram aprovados',
    );
    expect(decodeHeaderValue('=?utf-8?Q?N=C3=A3o_Perca?= - tabela')).toBe('Não Perca - tabela');
  });

  it('lê parâmetros RFC 2231 divididos e codificados', () => {
    const h = parseStructuredHeader(
      "attachment; filename*0*=utf-8''Proposta%20Mathea; filename*1*=%C3%A7o.pdf",
    );
    expect(h.value).toBe('attachment');
    expect(h.params.filename).toBe('Proposta Matheaço.pdf');
  });

  it('lê listas de endereços com vírgula dentro de aspas', () => {
    const list = parseAddressList('"Silva, João" <joao@ex.com>, maria@ex.com.br');
    expect(list).toEqual([
      { name: 'Silva, João', address: 'joao@ex.com', domain: 'ex.com' },
      { name: '', address: 'maria@ex.com.br', domain: 'ex.com.br' },
    ]);
  });
});

describe('charset do corpo', () => {
  it('prefere UTF-8 quando o charset declarado é latin-1 mas os bytes são UTF-8', () => {
    const bytes = new TextEncoder().encode('Atenção');
    expect(decodeBodyText(bytes, 'iso-8859-1')).toBe('Atenção');
  });

  it('respeita latin-1 verdadeiro', () => {
    expect(decodeBodyText(Uint8Array.from([0x63, 0xe7, 0xe3, 0x6f]), 'iso-8859-1')).toBe('cção');
  });
});
