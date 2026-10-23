import type { AuditEntry } from '@/services/auth/auth-api';
import { categoryOf, describeAction } from './audit-labels';

const entry = (
  acao: string,
  detalhes: Record<string, unknown> = {},
  alvo: string | null = null,
): AuditEntry => ({
  id: '1',
  acao,
  quando: 0,
  pessoaId: 'u',
  pessoa: 'Paula',
  alvo,
  detalhes,
  ip: null,
});

describe('frases da trilha de auditoria', () => {
  it('diz o que aconteceu sem conteúdo de e-mail', () => {
    expect(describeAction(entry('email.aberto', { pasta: 'INBOX', mensagens: 2 }))).toBe(
      'Abriu e-mails: 2 mensagens em INBOX',
    );
    expect(describeAction(entry('email.enviado', { destinatarios: 1, anexos: 0 }))).toBe(
      'Enviou um e-mail para 1 destinatário',
    );
    expect(describeAction(entry('email.organizado', { acao: 'junk', mensagens: 3 }))).toBe(
      'moveu para o spam: 3 mensagens',
    );
    expect(describeAction(entry('pessoa.cargo_alterado', { de: 'corretor', para: 'gestor' }, 'Rui'))).toBe(
      'Mudou o cargo de Rui: Corretor → Gestor',
    );
    expect(describeAction(entry('acesso.negado', { rota: 'mail/send' }))).toBe(
      'Tentou algo que o cargo não permite (mail/send)',
    );
  });

  it('agrupa por tipo', () => {
    expect(categoryOf('login.falhou')).toBe('entradas');
    expect(categoryOf('conta_email.conectada')).toBe('email');
    expect(categoryOf('crm.cliente_cadastrado')).toBe('crm');
    expect(categoryOf('pessoa.cadastrada')).toBe('equipe');
    expect(categoryOf('auditoria.consultada')).toBe('seguranca');
  });
});
