/**
 * Catálogo de integrações com CRMs. Só dados (sem código de rede): é usado pela tela de
 * Integrações no navegador e pelo servidor para validar os campos de cada conexão.
 *
 * Para adicionar um CRM: descreva-o aqui e crie o conector em `server/crm/providers/`
 * (veja docs/integracoes-crm.md).
 */

/** O que uma integração consegue fazer. */
export type CrmCapability = 'contacts' | 'properties' | 'leads';

export type CrmCategory = 'imobiliario' | 'geral' | 'universal';

/**
 * `disponivel`: testado com o formato documentado pelo fornecedor.
 * `beta`: feito pela documentação pública, ainda sem teste com uma conta real.
 * `planejado`: aparece no catálogo, mas ainda não conecta.
 */
export type CrmStatus = 'disponivel' | 'beta' | 'planejado';

export interface CrmField {
  readonly key: string;
  readonly label: string;
  /** `secret` é guardado cifrado no navegador e nunca aparece de novo na tela. */
  readonly kind: 'text' | 'url' | 'secret' | 'textarea';
  readonly required?: boolean;
  readonly placeholder?: string;
  readonly help?: string;
  /** Fica dentro de “Opções avançadas”. */
  readonly advanced?: boolean;
  /** Não aparece no formulário comum: a tela própria do fornecedor cuida dele (ex.: token gerado). */
  readonly hidden?: boolean;
}

export interface CrmProviderInfo {
  readonly id: string;
  readonly name: string;
  readonly category: CrmCategory;
  readonly status: CrmStatus;
  readonly capabilities: readonly CrmCapability[];
  /** Uma frase para o cartão do catálogo. */
  readonly summary: string;
  /** Passo a passo para conseguir a chave ou o link. */
  readonly howTo: readonly string[];
  readonly website?: string;
  readonly fields: readonly CrmField[];
  /** Aviso importante (limites, custo, recursos que faltam). */
  readonly note?: string;
}

export const CATEGORY_LABELS: Record<CrmCategory, string> = {
  imobiliario: 'CRMs imobiliários',
  geral: 'CRMs de vendas',
  universal: 'Qualquer sistema',
};

export const CAPABILITY_LABELS: Record<CrmCapability, string> = {
  contacts: 'Clientes',
  properties: 'Imóveis',
  leads: 'Enviar lead',
};

export const STATUS_LABELS: Record<CrmStatus, string> = {
  disponivel: 'Disponível',
  beta: 'Beta',
  planejado: 'Em breve',
};

const propertyUrlField: CrmField = {
  key: 'propertyUrl',
  label: 'Link do imóvel no seu site',
  kind: 'url',
  placeholder: 'https://www.suaimobiliaria.com.br/imovel/{codigo}',
  help: 'Opcional. {codigo} é trocado pelo código do imóvel. Assim o link vai junto quando você insere o imóvel no e-mail.',
  advanced: true,
};

const feedUrlField: CrmField = {
  key: 'feedUrl',
  label: 'Link do XML de imóveis',
  kind: 'url',
  required: true,
  placeholder: 'https://…/feed.xml',
  help: 'É o mesmo link que o seu sistema envia para os portais (ZAP, Viva Real, OLX). Aceita os formatos ZAP/Viva Real (VRSync) e “Carga ZAP”.',
};

export const CRM_PROVIDERS: readonly CrmProviderInfo[] = [
  /* ---------------- imobiliários ---------------- */
  {
    id: 'imobibrasil',
    name: 'ImobiBrasil',
    category: 'imobiliario',
    status: 'beta',
    capabilities: ['properties', 'leads'],
    summary:
      'Busca imóveis pelo XML dos portais e cadastra o remetente do e-mail como cliente pela API (token gerado com o login do CRM).',
    website: 'https://www.imobibrasil.com.br',
    howTo: [
      'API do ImobiBrasil: em “Token da API”, entre com o login e a senha do acesso administrador do CRM e clique em “Gerar token”. A senha serve só para gerar o token; ela fica guardada (cifrada) apenas se você marcar “Renovar sozinho quando vencer”.',
      'Imóveis: com o token, a busca já usa a API (até 8 imóveis por busca, com foto, endereço, área e link, como no XML). Se tiver o link do XML dos portais (ZAP/Viva Real), cole abaixo: a busca passa a usar o XML, sem gastar a cota da API.',
      'Leads: com o token, o botão “Cadastrar cliente” no e-mail cadastra o remetente como cliente no CRM (nome, e-mail e origem “E-mail”; tipo de pessoa e telefone opcionais). Sem o token, use a “API de Integração de Leads” nas opções avançadas.',
    ],
    fields: [
      {
        key: 'apiLogin',
        label: 'Login do CRM (acesso administrador)',
        kind: 'text',
        hidden: true,
      },
      { key: 'apiToken', label: 'Token da API', kind: 'secret', hidden: true },
      /**
       * Opcional ("Renovar sozinho"): a senha do CRM fica guardada cifrada e o app gera um token novo
       * quando o atual vence ou é recusado. Sem ela, a senha só passa no pedido de gerar o token.
       */
      { key: 'apiPassword', label: 'Senha do CRM (renovar sozinho)', kind: 'secret', hidden: true },
      { key: 'apiTokenExp', label: 'Validade do token', kind: 'text', hidden: true },
      { key: 'apiServer', label: 'Servidor da conta (1 ou 2)', kind: 'text', hidden: true },
      { ...feedUrlField, required: false, help: `Opcional com o token. ${feedUrlField.help}` },
      propertyUrlField,
      {
        key: 'leadToken',
        label: 'Token da API de leads',
        kind: 'secret',
        help: 'Opcional. Fornecido pelo suporte do ImobiBrasil.',
        advanced: true,
      },
      {
        key: 'leadWebsite',
        label: 'Site cadastrado no ImobiBrasil',
        kind: 'text',
        placeholder: 'www.suaimobiliaria.com.br',
        advanced: true,
      },
      {
        key: 'leadOrigem',
        label: 'Código de origem do lead',
        kind: 'text',
        placeholder: 'fornecido pelo ImobiBrasil',
        advanced: true,
      },
    ],
    note: 'A API do ImobiBrasil é um adicional pago e aceita 20 pedidos por minuto por conta (todos os tokens da conta dividem a mesma cota). O app faz uma pausa antes de chegar no limite e segue o tempo de espera que o ImobiBrasil informar.',
  },
  {
    id: 'kenlo',
    name: 'Kenlo Imob',
    category: 'imobiliario',
    status: 'beta',
    capabilities: ['properties'],
    summary: 'Busca os imóveis pelo XML que o Kenlo publica nos portais.',
    website: 'https://www.kenlo.com.br',
    howTo: [
      'No Kenlo Imob, abra a integração com portais e copie o link do XML (ou peça ao suporte do Kenlo).',
      'Cole o link abaixo e clique em “Testar conexão”.',
    ],
    fields: [feedUrlField, propertyUrlField],
    note: 'O Kenlo tem uma API aberta no plano K², com documentação fornecida só a clientes. Um conector dedicado (com clientes) está planejado.',
  },
  {
    id: 'vista',
    name: 'Vista CRM',
    category: 'imobiliario',
    status: 'beta',
    capabilities: ['properties', 'contacts'],
    summary: 'Imóveis e clientes direto pela API REST do Vista.',
    website: 'https://www.vistasoft.com.br',
    howTo: [
      'Peça ao suporte do Vista a chave da API e o endereço da sua API (algo como https://suaempresa-rest.vistahost.com.br).',
      'Cole os dois abaixo e clique em “Testar conexão”.',
    ],
    fields: [
      {
        key: 'host',
        label: 'Endereço da API',
        kind: 'url',
        required: true,
        placeholder: 'https://suaempresa-rest.vistahost.com.br',
      },
      { key: 'key', label: 'Chave da API', kind: 'secret', required: true },
      propertyUrlField,
    ],
  },
  {
    id: 'jetimob',
    name: 'Jetimob',
    category: 'imobiliario',
    status: 'beta',
    capabilities: ['properties'],
    summary: 'Busca os imóveis pelo webservice do Jetimob.',
    website: 'https://www.jetimob.com',
    howTo: [
      'Peça ao suporte do Jetimob a chave do webservice de imóveis.',
      'Cole a chave abaixo e clique em “Testar conexão”.',
    ],
    fields: [{ key: 'key', label: 'Chave do webservice', kind: 'secret', required: true }, propertyUrlField],
  },
  {
    id: 'feed-xml',
    name: 'Outro CRM imobiliário (XML dos portais)',
    category: 'imobiliario',
    status: 'disponivel',
    capabilities: ['properties'],
    summary:
      'Funciona com quase todo sistema imobiliário (Imobzi, Superlógica, Arbo, Tecimob, Union, Imoview…): usa o XML que ele já gera para os portais.',
    howTo: [
      'No seu sistema, procure a integração com portais (ZAP, Viva Real, OLX) e copie o link do XML de imóveis.',
      'Se não encontrar, peça ao suporte “o link do XML de integração com portais no padrão ZAP/Viva Real”.',
    ],
    fields: [
      { key: 'name', label: 'Nome do sistema', kind: 'text', placeholder: 'Ex.: Imobzi' },
      feedUrlField,
      propertyUrlField,
    ],
    note: 'O XML traz só imóveis ativos e publicados. É atualizado pelo seu sistema (em geral a cada poucas horas).',
  },

  /* ---------------- CRMs de vendas ---------------- */
  {
    id: 'hubspot',
    name: 'HubSpot',
    category: 'geral',
    status: 'beta',
    capabilities: ['contacts'],
    summary: 'Mostra o contato do HubSpot de quem mandou o e-mail.',
    website: 'https://www.hubspot.com',
    howTo: [
      'No HubSpot, vá em Configurações → Integrações → Aplicativos privados e crie um aplicativo.',
      'Dê só a permissão “crm.objects.contacts.read” e copie o token de acesso.',
    ],
    fields: [
      { key: 'token', label: 'Token do aplicativo privado', kind: 'secret', required: true },
      {
        key: 'portalId',
        label: 'ID da conta (Hub ID)',
        kind: 'text',
        help: 'Opcional, para abrir o contato no HubSpot com um clique.',
        advanced: true,
      },
    ],
  },
  {
    id: 'pipedrive',
    name: 'Pipedrive',
    category: 'geral',
    status: 'beta',
    capabilities: ['contacts'],
    summary: 'Mostra a pessoa do Pipedrive que mandou o e-mail.',
    website: 'https://www.pipedrive.com',
    howTo: [
      'No Pipedrive, abra Configurações pessoais → API e copie o seu token.',
      'O subdomínio é a parte antes de “.pipedrive.com” no endereço que você usa.',
    ],
    fields: [
      {
        key: 'domain',
        label: 'Subdomínio da empresa',
        kind: 'text',
        required: true,
        placeholder: 'suaempresa',
      },
      { key: 'token', label: 'Token da API', kind: 'secret', required: true },
    ],
  },
  {
    id: 'rdstation-crm',
    name: 'RD Station CRM',
    category: 'geral',
    status: 'beta',
    capabilities: ['contacts'],
    summary: 'Mostra o contato do RD Station CRM de quem mandou o e-mail.',
    website: 'https://www.rdstation.com/crm/',
    howTo: [
      'No RD Station CRM, abra o seu perfil e copie o “Token de instância” (precisa ser administrador).',
    ],
    fields: [{ key: 'token', label: 'Token', kind: 'secret', required: true }],
  },
  {
    id: 'bitrix24',
    name: 'Bitrix24',
    category: 'geral',
    status: 'beta',
    capabilities: ['contacts'],
    summary: 'Mostra o contato do Bitrix24 de quem mandou o e-mail.',
    website: 'https://www.bitrix24.com.br',
    howTo: [
      'No Bitrix24, vá em Aplicativos → Recursos do desenvolvedor → Webhook de entrada.',
      'Dê só a permissão “CRM” e copie a URL do webhook (termina com /rest/número/código/).',
    ],
    fields: [
      {
        key: 'webhookUrl',
        label: 'URL do webhook',
        kind: 'secret',
        required: true,
        placeholder: 'https://suaempresa.bitrix24.com.br/rest/1/abc123/',
      },
    ],
  },

  /* ---------------- universal ---------------- */
  {
    id: 'custom',
    name: 'API personalizada',
    category: 'universal',
    status: 'disponivel',
    capabilities: ['contacts', 'properties'],
    summary:
      'Conecta qualquer CRM que tenha API em JSON: você informa o endereço de busca e onde ficam os campos.',
    howTo: [
      'Na documentação da API do seu CRM, encontre o endereço que busca clientes e/ou imóveis por texto.',
      'Cole o endereço trocando o texto buscado por {q}. Ex.: https://api.seucrm.com/clientes?busca={q}',
      'Diga em que caminho da resposta está a lista (ex.: data.items) e de onde vem cada campo (ex.: {"name":"nome","email":"contato.email"}).',
    ],
    fields: [
      {
        key: 'name',
        label: 'Nome do sistema',
        kind: 'text',
        placeholder: 'Ex.: ImobiBrasil (API completa)',
      },
      {
        key: 'contactsUrl',
        label: 'Endereço de busca de clientes',
        kind: 'url',
        placeholder: 'https://api.seucrm.com/clientes?busca={q}',
      },
      {
        key: 'propertiesUrl',
        label: 'Endereço de busca de imóveis',
        kind: 'url',
        placeholder: 'https://api.seucrm.com/imoveis?busca={q}',
      },
      {
        key: 'headerName',
        label: 'Nome do cabeçalho de autenticação',
        kind: 'text',
        placeholder: 'Authorization',
      },
      {
        key: 'headerValue',
        label: 'Valor do cabeçalho (token)',
        kind: 'secret',
        placeholder: 'Bearer seu-token',
      },
      {
        key: 'contactsPath',
        label: 'Caminho da lista de clientes',
        kind: 'text',
        placeholder: 'data',
        advanced: true,
      },
      {
        key: 'contactMap',
        label: 'Campos do cliente (JSON)',
        kind: 'textarea',
        placeholder: '{"id":"id","name":"nome","email":"email","phone":"telefone"}',
        advanced: true,
      },
      {
        key: 'propertiesPath',
        label: 'Caminho da lista de imóveis',
        kind: 'text',
        placeholder: 'data',
        advanced: true,
      },
      {
        key: 'propertyMap',
        label: 'Campos do imóvel (JSON)',
        kind: 'textarea',
        placeholder:
          '{"code":"codigo","title":"titulo","salePrice":"valor_venda","rentPrice":"valor_aluguel","neighborhood":"bairro","city":"cidade","bedrooms":"dormitorios","area":"area","photo":"fotos.0.url","url":"link"}',
        advanced: true,
      },
      propertyUrlField,
    ],
  },

  /* ---------------- planejados ---------------- */
  {
    id: 'imobzi',
    name: 'Imobzi',
    category: 'imobiliario',
    status: 'planejado',
    capabilities: ['properties', 'contacts'],
    summary: 'Conector dedicado com clientes. Hoje: use “Outro CRM imobiliário (XML)”.',
    website: 'https://www.imobzi.com',
    howTo: [],
    fields: [],
  },
  {
    id: 'superlogica',
    name: 'Superlógica Imobiliárias',
    category: 'imobiliario',
    status: 'planejado',
    capabilities: ['properties', 'contacts'],
    summary: 'Conector dedicado com locatários e proprietários. Hoje: use o XML dos portais.',
    website: 'https://superlogica.com',
    howTo: [],
    fields: [],
  },
  {
    id: 'agendor',
    name: 'Agendor',
    category: 'geral',
    status: 'planejado',
    capabilities: ['contacts'],
    summary: 'CRM brasileiro de vendas. Hoje: use “API personalizada”.',
    website: 'https://www.agendor.com.br',
    howTo: [],
    fields: [],
  },
  {
    id: 'ploomes',
    name: 'Ploomes',
    category: 'geral',
    status: 'planejado',
    capabilities: ['contacts'],
    summary: 'CRM brasileiro para empresas médias. Hoje: use “API personalizada”.',
    website: 'https://www.ploomes.com',
    howTo: [],
    fields: [],
  },
  {
    id: 'salesforce',
    name: 'Salesforce',
    category: 'geral',
    status: 'planejado',
    capabilities: ['contacts'],
    summary: 'Para grandes empresas. Exige login OAuth, que chega junto com o login de equipe.',
    website: 'https://www.salesforce.com/br/',
    howTo: [],
    fields: [],
  },
  {
    id: 'zoho',
    name: 'Zoho CRM',
    category: 'geral',
    status: 'planejado',
    capabilities: ['contacts'],
    summary: 'Exige login OAuth, que chega junto com o login de equipe.',
    website: 'https://www.zoho.com/pt-br/crm/',
    howTo: [],
    fields: [],
  },
];

export function findProvider(id: string): CrmProviderInfo | undefined {
  return CRM_PROVIDERS.find((p) => p.id === id);
}

/** Integrações que já conectam (disponível ou beta). */
export const isConnectable = (p: CrmProviderInfo) => p.status !== 'planejado';

/* ---------------- dados normalizados ---------------- */

export interface CrmContact {
  readonly id: string;
  readonly name: string;
  readonly emails: readonly string[];
  readonly phones: readonly string[];
  readonly company?: string;
  /** Link para abrir o contato no CRM. */
  readonly url?: string;
}

export type PropertyPurpose = 'venda' | 'aluguel' | 'venda-aluguel';

export interface CrmProperty {
  readonly id: string;
  /** Código/referência usado pela imobiliária. */
  readonly code: string;
  readonly title: string;
  readonly type?: string;
  readonly purpose?: PropertyPurpose;
  readonly salePrice?: number;
  readonly rentPrice?: number;
  readonly neighborhood?: string;
  readonly city?: string;
  readonly state?: string;
  readonly address?: string;
  readonly bedrooms?: number;
  readonly suites?: number;
  readonly bathrooms?: number;
  readonly parking?: number;
  /** Área útil/privativa em m². */
  readonly area?: number;
  readonly photo?: string;
  readonly url?: string;
  readonly description?: string;
}

export interface PropertyQuery {
  /** Código, bairro, cidade ou palavras do título. */
  readonly text?: string;
  readonly purpose?: 'qualquer' | 'venda' | 'aluguel';
  readonly minBedrooms?: number;
  readonly maxPrice?: number;
  readonly limit?: number;
}

export interface LeadInput {
  readonly name: string;
  readonly email: string;
  readonly phone?: string;
  /** F = pessoa física, J = pessoa jurídica. */
  readonly personType?: 'F' | 'J';
  readonly message: string;
  readonly propertyCode?: string;
}
