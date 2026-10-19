import { inspectedFrom } from '@/test/fixtures';
import { defaultInsertPoint, draftFrom, parseRecipients } from './compose';

describe('composição de e-mails', () => {
  it('separa e valida destinatários', () => {
    expect(parseRecipients('a@x.com, Fulano <b@y.com.br>; nada,  \n c@z.org')).toEqual({
      valid: ['a@x.com', 'Fulano <b@y.com.br>', 'c@z.org'],
      invalid: ['nada'],
    });
  });

  const [email] = inspectedFrom([
    {
      from: 'Cliente <cliente@ex.com>',
      to: 'contato@imob.com.br, socio@imob.com.br',
      subject: 'RE: Visita ao imóvel',
      headers: { 'Message-ID': '<abc@ex.com>', References: '<x@ex.com>', Cc: 'corretor@imob.com.br' },
      text: 'Podemos ir sábado?\nObrigado',
    },
  ]);

  it('responder: destinatário, assunto, citação e encadeamento', () => {
    const d = draftFrom(email!, 'reply', 'conta', 'contato@imob.com.br');
    expect(d.to).toBe('Cliente <cliente@ex.com>');
    expect(d.subject).toBe('Re: Visita ao imóvel');
    expect(d.body).toContain('> Podemos ir sábado?');
    expect(d.inReplyTo).toBe('<abc@ex.com>');
    expect(d.references).toEqual(['<x@ex.com>', '<abc@ex.com>']);
    expect(d.cc).toBe('');
  });

  it('responder a todos inclui os outros, mas não o próprio endereço', () => {
    const d = draftFrom(email!, 'replyAll', 'conta', 'contato@imob.com.br');
    expect(d.cc).toBe('socio@imob.com.br, corretor@imob.com.br');
  });

  it('encaminhar: sem destinatário, com cabeçalho da mensagem original', () => {
    const d = draftFrom(email!, 'forward', 'conta', 'contato@imob.com.br');
    expect(d.to).toBe('');
    expect(d.subject).toBe('Enc: Visita ao imóvel');
    expect(d.body).toContain('Mensagem encaminhada');
    expect(d.body).toContain('De: Cliente <cliente@ex.com>');
  });
});

describe('ponto de inserção de blocos (imóvel do CRM)', () => {
  it('insere antes do texto citado, ou no fim', () => {
    expect(defaultInsertPoint('\n\nEm 16/10/2026 às 01:15, Ana escreveu:\n> oi')).toBe(0);
    expect(defaultInsertPoint('IMÓVEL 1\n\n\nEm 16/10/2026 às 01:15, Ana escreveu:\n> oi')).toBe(8);
    expect(defaultInsertPoint('Olá\n\n---------- Mensagem encaminhada ----------\nDe: x')).toBe(3);
    expect(defaultInsertPoint('Olá, tudo bem?')).toBe(14);
  });
});
