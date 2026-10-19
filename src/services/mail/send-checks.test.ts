import { mentionsAttachment, newTextOf, recipientDomains, sendWarnings } from './send-checks';

const base = {
  body: '',
  attachmentCount: 0,
  to: '',
  knownDomains: ['imobiliariaexemplo.com.br', 'cliente-bom.com.br'],
};

describe('avisos antes de enviar (SEG-04)', () => {
  it('percebe anexo citado no texto novo', () => {
    expect(mentionsAttachment('Olá, segue em anexo o contrato.')).toBe(true);
    expect(mentionsAttachment('Seguem anexos os documentos')).toBe(true);
    expect(mentionsAttachment('Anexei a planilha.')).toBe(true);
    expect(mentionsAttachment('Please find attached the invoice')).toBe(true);
    expect(mentionsAttachment('Combinado, até amanhã.')).toBe(false);
  });

  it('ignora a palavra "anexo" que só aparece na mensagem citada', () => {
    const body = 'Obrigado!\n\nEm 12/10/2026, Ana escreveu:\n> Segue em anexo a proposta.';
    expect(newTextOf(body).trim()).toBe('Obrigado!');
    expect(mentionsAttachment(body)).toBe(false);
  });

  it('avisa anexo esquecido só quando não há arquivo', () => {
    expect(sendWarnings({ ...base, body: 'Segue anexo o boleto.' }).map((w) => w.id)).toEqual([
      'anexo-esquecido',
    ]);
    expect(sendWarnings({ ...base, body: 'Segue anexo o boleto.', attachmentCount: 1 })).toEqual([]);
  });

  it('avisa destinatário com domínio parecido com um conhecido, com o destaque', () => {
    const w = sendWarnings({ ...base, to: 'Financeiro <financeiro@imobiliariaexernplo.com.br>' });
    expect(w).toHaveLength(1);
    expect(w[0]!.id).toBe('destinatario-parecido');
    expect(w[0]!.highlight?.real).toBe('imobiliariaexemplo.com.br');
    expect(w[0]!.highlight?.parts.some((p) => p.changed && p.shown === 'rn')).toBe(true);
  });

  it('pega também cópia e cópia oculta, e domínios de serviços conhecidos', () => {
    const w = sendWarnings({
      ...base,
      to: 'ana@gmail.com',
      cc: 'x@cliente-born.com.br',
      bcc: 'docs@docusing.net',
    });
    expect(w.map((x) => x.highlight?.real)).toEqual(['cliente-bom.com.br', 'docusign.net']);
  });

  it('endereços normais não geram aviso', () => {
    expect(sendWarnings({ ...base, to: 'ana@gmail.com, joao@imobiliariaexemplo.com.br' })).toEqual([]);
  });

  it('extrai domínios de listas com nomes, vírgulas e ponto e vírgula', () => {
    expect(recipientDomains('Ana <ana@A.com.br>; joao@b.com, "C" <c@a.com.br>')).toEqual([
      'a.com.br',
      'b.com',
    ]);
  });
});
