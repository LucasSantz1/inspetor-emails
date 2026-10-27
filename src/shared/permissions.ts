/**
 * Cargos e permissões (PLT-07). A regra mora aqui e vale nos dois lados: o servidor decide
 * (toda rota confere a permissão) e a tela só esconde o que a pessoa não pode usar.
 *
 * | Cargo         | Para quem                       | O que pode                                          |
 * | ------------- | ------------------------------- | --------------------------------------------------- |
 * | Administrador | dono, TI                        | tudo, inclusive mudar cargos                        |
 * | Gestor        | quem coordena a equipe          | e-mail e CRM; cadastra corretores e auditores; vê a trilha |
 * | Corretor      | quem atende os clientes         | e-mail e CRM do dia a dia                           |
 * | Auditor       | conferência, jurídico, LGPD     | só consulta: lê e vê a trilha; não envia nem altera |
 */
export type Cargo = 'admin' | 'gestor' | 'corretor' | 'auditor';

export const CARGOS: readonly Cargo[] = ['admin', 'gestor', 'corretor', 'auditor'];

export const CARGO_LABEL: Record<Cargo, string> = {
  admin: 'Administrador',
  gestor: 'Gestor',
  corretor: 'Corretor',
  auditor: 'Auditor',
};

export const CARGO_DESCRICAO: Record<Cargo, string> = {
  admin: 'Tudo, inclusive mudar cargos.',
  gestor: 'E-mail e CRM; cadastra corretores e auditores; vê a trilha de auditoria.',
  corretor: 'E-mail e CRM do dia a dia.',
  auditor: 'Só consulta: lê e-mails e vê a trilha; não envia nem altera nada.',
};

export type Permissao =
  /** Ler e-mails da própria conta (sincronizar, abrir). */
  | 'email.ler'
  /** Enviar, responder, encaminhar. */
  | 'email.enviar'
  /** Marcar lida, mover, spam, lixeira, excluir. */
  | 'email.organizar'
  /** Conectar, editar e desconectar as próprias contas de e-mail. */
  | 'email.contas'
  /** Consultar o CRM (cliente do e-mail, buscar imóvel). */
  | 'crm.consultar'
  /** Gravar no CRM (cadastrar cliente/lead). */
  | 'crm.gravar'
  /** Conectar o CRM da empresa, trocar chaves e ver o token guardado (INT-05). */
  | 'crm.integracoes'
  /** Ver a lista da equipe. */
  | 'equipe.ver'
  /** Cadastrar, gerar nova senha, desligar duas etapas e desativar pessoas (dentro do que o cargo alcança). */
  | 'equipe.gerir'
  /** Mudar o cargo de alguém e cadastrar administradores ou gestores. */
  | 'equipe.cargos'
  /** Ver a trilha de auditoria. */
  | 'auditoria.ver'
  /** Criar e configurar as caixas da equipe (contato@) e escolher quem participa (PRD-02). */
  | 'caixas.gerir'
  /** Atender conversas da caixa da equipe: responsável, status e notas internas (PRD-02, PRD-03). */
  | 'conversas.atender'
  /** Tema e política de segurança da empresa (PLT-16, SEC-10). */
  | 'empresa.configurar';

const TODOS: readonly Cargo[] = CARGOS;
const QUEM_TRABALHA: readonly Cargo[] = ['admin', 'gestor', 'corretor'];

const REGRAS: Record<Permissao, readonly Cargo[]> = {
  'email.ler': TODOS,
  'email.enviar': QUEM_TRABALHA,
  'email.organizar': QUEM_TRABALHA,
  'email.contas': TODOS,
  'crm.consultar': TODOS,
  'crm.gravar': QUEM_TRABALHA,
  'crm.integracoes': ['admin', 'gestor'],
  'equipe.ver': ['admin', 'gestor'],
  'equipe.gerir': ['admin', 'gestor'],
  'equipe.cargos': ['admin'],
  'auditoria.ver': ['admin', 'gestor', 'auditor'],
  'caixas.gerir': ['admin', 'gestor'],
  'conversas.atender': QUEM_TRABALHA,
  'empresa.configurar': ['admin'],
};

export function pode(cargo: Cargo, permissao: Permissao): boolean {
  return REGRAS[permissao].includes(cargo);
}

export function permissoesDe(cargo: Cargo): Permissao[] {
  return (Object.keys(REGRAS) as Permissao[]).filter((p) => pode(cargo, p));
}

/** Cargos que quem tem este cargo pode cadastrar ou gerir. Gestor não mexe em administradores e gestores. */
export function cargosGeridosPor(cargo: Cargo): readonly Cargo[] {
  if (cargo === 'admin') return CARGOS;
  if (cargo === 'gestor') return ['corretor', 'auditor'];
  return [];
}

/** Permissão exigida por cada operação da API de e-mail e de CRM. */
export const PERMISSAO_DA_ROTA: Record<string, Permissao> = {
  'mail/verify': 'email.contas',
  'mail/mailboxes': 'email.ler',
  'mail/sync': 'email.ler',
  'mail/fetch': 'email.ler',
  'mail/action': 'email.organizar',
  'mail/folder': 'email.organizar',
  'mail/send': 'email.enviar',
  'mail/domainAge': 'email.ler',
  'crm/test': 'crm.consultar',
  'crm/contacts': 'crm.consultar',
  'crm/properties': 'crm.consultar',
  'crm/lead': 'crm.gravar',
  // Só troca o login do CRM por um token (a pessoa precisa ter a senha do CRM); nada guardado.
  'crm/imobibrasil-token': 'crm.consultar',
};

export const MENSAGEM_SEM_PERMISSAO: Record<Permissao, string> = {
  'email.ler': 'Seu cargo não permite ler e-mails.',
  'email.enviar': 'Seu cargo (auditor) só consulta: não envia e-mails.',
  'email.organizar': 'Seu cargo (auditor) só consulta: não move nem apaga e-mails.',
  'email.contas': 'Seu cargo não permite conectar contas de e-mail.',
  'crm.consultar': 'Seu cargo não permite consultar o CRM.',
  'crm.gravar': 'Seu cargo (auditor) só consulta: não cadastra clientes no CRM.',
  'crm.integracoes': 'Só administradores e gestores conectam o CRM da empresa.',
  'equipe.ver': 'Só administradores e gestores veem a equipe.',
  'equipe.gerir': 'Só administradores e gestores cuidam da equipe.',
  'equipe.cargos': 'Só administradores mudam cargos.',
  'auditoria.ver': 'Só administradores, gestores e auditores veem a trilha de auditoria.',
  'caixas.gerir': 'Só administradores e gestores configuram as caixas da equipe.',
  'conversas.atender': 'Seu cargo (auditor) só consulta: não muda responsável, status nem escreve notas.',
  'empresa.configurar': 'Só administradores mudam o tema e a política de segurança da empresa.',
};
