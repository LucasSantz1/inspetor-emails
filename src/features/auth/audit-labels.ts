/** Frases da trilha de auditoria (PLT-07): o que cada registro quer dizer, em português simples. */
import { CARGO_LABEL, type Cargo } from '@/shared/permissions';
import type { AuditEntry } from '@/services/auth/auth-api';

export type AuditCategory = 'todos' | 'entradas' | 'email' | 'crm' | 'equipe' | 'seguranca';

export const AUDIT_CATEGORIES: { id: AuditCategory; label: string }[] = [
  { id: 'todos', label: 'Tudo' },
  { id: 'entradas', label: 'Entradas' },
  { id: 'email', label: 'E-mails' },
  { id: 'crm', label: 'CRM' },
  { id: 'equipe', label: 'Equipe' },
  { id: 'seguranca', label: 'Segurança' },
];

const ACAO: Record<string, string> = {
  'login.ok': 'Entrou',
  'login.falhou': 'Errou a senha',
  'login.segundo_fator_falhou': 'Errou o código de verificação',
  'login.codigo_recuperacao': 'Entrou com um código de recuperação',
  logout: 'Saiu',
  'instalacao.configurada': 'Configurou o Inspetor',
  'senha.trocada': 'Trocou a própria senha',
  'senha.criada_no_primeiro_acesso': 'Criou a senha no primeiro acesso',
  'senha.redefinida_pelo_admin': 'Gerou nova senha para',
  'segundo_fator.ativado': 'Ligou a verificação em duas etapas',
  'segundo_fator.desativado': 'Desligou a verificação em duas etapas',
  'segundo_fator.removido_pelo_admin': 'Desligou as duas etapas de',
  'pessoa.cadastrada': 'Cadastrou',
  'pessoa.desativada': 'Desativou',
  'pessoa.reativada': 'Reativou',
  'pessoa.cargo_alterado': 'Mudou o cargo de',
  'email.aberto': 'Abriu e-mails',
  'email.enviado': 'Enviou um e-mail',
  'email.organizado': 'Organizou e-mails',
  'email.pasta': 'Mexeu nas pastas',
  'conta_email.conectada': 'Conectou uma conta de e-mail',
  'conta_email.alterada': 'Alterou uma conta de e-mail',
  'conta_email.desconectada': 'Desconectou uma conta de e-mail',
  'crm.cliente_consultado': 'Consultou o cliente no CRM',
  'crm.cliente_cadastrado': 'Cadastrou um cliente no CRM',
  'crm.token_gerado': 'Gerou o token do CRM',
  'crm.token_renovado': 'Token do CRM renovado sozinho',
  'auditoria.consultada': 'Consultou a trilha de auditoria',
  'acesso.negado': 'Tentou algo que o cargo não permite',
};

const ACAO_ORGANIZAR: Record<string, string> = {
  seen: 'marcou como lido',
  unseen: 'marcou como não lido',
  junk: 'moveu para o spam',
  trash: 'moveu para a lixeira',
  archive: 'arquivou',
  move: 'moveu de pasta',
  delete: 'excluiu',
};

const cargo = (v: unknown) => CARGO_LABEL[v as Cargo] ?? String(v ?? '');
const n = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0);
const plural = (k: number, um: string, varios: string) => `${k} ${k === 1 ? um : varios}`;

export function categoryOf(acao: string): Exclude<AuditCategory, 'todos'> {
  if (acao.startsWith('login.') || acao === 'logout') return 'entradas';
  if (acao.startsWith('email.') || acao.startsWith('conta_email.')) return 'email';
  if (acao.startsWith('crm.')) return 'crm';
  if (
    acao.startsWith('pessoa.') ||
    acao === 'senha.redefinida_pelo_admin' ||
    acao === 'segundo_fator.removido_pelo_admin'
  )
    return 'equipe';
  return 'seguranca';
}

export function describeAction(e: AuditEntry): string {
  const base = ACAO[e.acao] ?? e.acao;
  const d = e.detalhes ?? {};
  const alvo = e.alvo && /^[0-9a-f-]{36}$/i.test(e.alvo) ? '' : e.alvo;
  switch (e.acao) {
    case 'pessoa.cadastrada':
      return `${base} ${alvo ?? ''} como ${cargo(d.cargo).toLowerCase()}`.replace(/\s+/g, ' ');
    case 'pessoa.cargo_alterado':
      return `${base} ${alvo ?? ''}: ${cargo(d.de)} → ${cargo(d.para)}`.replace(/\s+/g, ' ');
    case 'pessoa.desativada':
    case 'pessoa.reativada':
    case 'senha.redefinida_pelo_admin':
    case 'segundo_fator.removido_pelo_admin':
      return `${base} ${alvo ?? ''}`.trim();
    case 'email.aberto':
      return `${base}: ${plural(n(d.mensagens), 'mensagem', 'mensagens')}${d.pasta ? ` em ${String(d.pasta)}` : ''}`;
    case 'email.enviado':
      return `${base} para ${plural(n(d.destinatarios), 'destinatário', 'destinatários')}${n(d.anexos) ? `, ${plural(n(d.anexos), 'anexo', 'anexos')}` : ''}`;
    case 'email.pasta':
      return (
        { create: 'Criou uma pasta', rename: 'Renomeou uma pasta', delete: 'Apagou uma pasta' }[
          String(d.acao)
        ] ?? base
      );
    case 'email.organizado':
      return `${ACAO_ORGANIZAR[String(d.acao)] ?? base}: ${plural(n(d.mensagens), 'mensagem', 'mensagens')}`;
    case 'conta_email.conectada':
    case 'conta_email.alterada':
      return `${base}${d.dominio ? ` (@${String(d.dominio)})` : ''}${d.senhaTrocada ? ', com senha nova' : ''}`;
    case 'crm.cliente_consultado':
      return `${base}${d.provedor ? ` (${String(d.provedor)})` : ''}: ${n(d.encontrados) ? 'encontrado' : 'não encontrado'}`;
    case 'crm.cliente_cadastrado':
    case 'crm.token_gerado':
    case 'crm.token_renovado':
      return `${base}${d.provedor ? ` (${String(d.provedor)})` : ''}`;
    case 'acesso.negado':
      return `${base}${d.rota ? ` (${String(d.rota)})` : ''}`;
    default:
      return base;
  }
}
