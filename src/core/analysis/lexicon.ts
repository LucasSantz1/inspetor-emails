/**
 * Listas de conhecimento usadas pelas regras. Mantidas separadas da lógica para que
 * possam ser ampliadas sem mexer no código das regras.
 * Todas as palavras ficam em minúsculas e SEM acento (o texto é normalizado antes).
 */

export interface BrandDefinition {
  readonly name: string;
  /** Detecta a marca no nome exibido ou no usuário do endereço. */
  readonly pattern: RegExp;
  /** Domínios oficiais conhecidos (o remetente legítimo vem de um deles ou de subdomínio). */
  readonly officialDomains: readonly string[];
  /** Pedaços do nome que, se aparecerem no domínio, indicam "relação" com a marca. */
  readonly domainTokens: readonly string[];
}

export const BRANDS: readonly BrandDefinition[] = [
  {
    name: 'Banco do Brasil',
    pattern: /banco do brasil|\bBB\b|bancodobrasil/i,
    officialDomains: ['bb.com.br', 'bancobrasil.com.br'],
    domainTokens: ['bancodobrasil', 'bancobrasil'],
  },
  {
    name: 'Santander',
    pattern: /santander/i,
    officialDomains: ['santander.com.br', 'santander.com'],
    domainTokens: ['santander'],
  },
  {
    name: 'Receita Federal / Fazenda',
    pattern: /receita ?federal|secretaria da fazenda|\bsgmf\b|fazenda nacional/i,
    officialDomains: ['receita.fazenda.gov.br', 'fazenda.gov.br'],
    domainTokens: ['receita', 'fazenda'],
  },
  {
    name: 'Caixa Econômica Federal',
    pattern: /caixa econ[oô]mica|caixa federal/i,
    officialDomains: ['caixa.gov.br'],
    domainTokens: ['caixa'],
  },
  {
    name: 'Itaú',
    pattern: /\bita[uú](?![a-z])/i,
    officialDomains: ['itau.com.br', 'itau-unibanco.com.br', 'itau.com'],
    domainTokens: ['itau'],
  },
  {
    name: 'Bradesco',
    pattern: /bradesco/i,
    officialDomains: ['bradesco.com.br'],
    domainTokens: ['bradesco'],
  },
  {
    name: 'Nubank',
    pattern: /nubank/i,
    officialDomains: ['nubank.com.br', 'nu.com.br'],
    domainTokens: ['nubank'],
  },
  {
    name: 'Reclame Aqui',
    pattern: /reclame ?aqui/i,
    officialDomains: ['reclameaqui.com.br'],
    domainTokens: ['reclameaqui'],
  },
  {
    name: 'Verisure',
    pattern: /verisure/i,
    officialDomains: ['verisure.com.br', 'verisure.com'],
    domainTokens: ['verisure'],
  },
  {
    name: 'Facebook / Meta',
    pattern: /facebook|\bmeta (for|business|platforms)/i,
    officialDomains: ['facebookmail.com', 'facebook.com', 'meta.com', 'fb.com'],
    domainTokens: ['facebook'],
  },
  { name: 'Google', pattern: /\bgoogle\b/i, officialDomains: ['google.com'], domainTokens: ['google'] },
  {
    name: 'Microsoft',
    pattern: /microsoft|outlook team/i,
    officialDomains: ['microsoft.com', 'office.com', 'outlook.com', 'live.com', 'microsoftonline.com'],
    domainTokens: ['microsoft'],
  },
  {
    name: 'Apple',
    pattern: /\bapple\b|icloud/i,
    officialDomains: ['apple.com', 'icloud.com'],
    domainTokens: ['apple'],
  },
  {
    name: 'Amazon',
    pattern: /\bamazon\b/i,
    officialDomains: ['amazon.com.br', 'amazon.com'],
    domainTokens: ['amazon'],
  },
  {
    name: 'Mercado Livre / Pago',
    pattern: /mercado ?(livre|pago)/i,
    officialDomains: ['mercadolivre.com.br', 'mercadolibre.com', 'mercadopago.com.br'],
    domainTokens: ['mercado'],
  },
  {
    name: 'Correios',
    pattern: /correios/i,
    officialDomains: ['correios.com.br'],
    domainTokens: ['correios'],
  },
  {
    name: 'Serasa',
    pattern: /serasa/i,
    officialDomains: ['serasa.com.br', 'serasaexperian.com.br'],
    domainTokens: ['serasa'],
  },
  {
    name: 'PayPal',
    pattern: /paypal/i,
    officialDomains: ['paypal.com', 'paypal.com.br'],
    domainTokens: ['paypal'],
  },
  { name: 'Netflix', pattern: /netflix/i, officialDomains: ['netflix.com'], domainTokens: ['netflix'] },
  {
    name: 'Banco Central / Pix',
    pattern: /banco central|\bbacen\b/i,
    officialDomains: ['bcb.gov.br'],
    domainTokens: ['bcb'],
  },
  {
    name: 'DocuSign',
    pattern: /docu ?sign/i,
    officialDomains: ['docusign.com', 'docusign.net'],
    domainTokens: ['docusign'],
  },
  {
    name: 'Clicksign',
    pattern: /click ?sign/i,
    officialDomains: ['clicksign.com'],
    domainTokens: ['clicksign'],
  },
  { name: 'ZapSign', pattern: /zap ?sign/i, officialDomains: ['zapsign.com.br'], domainTokens: ['zapsign'] },
  { name: 'D4Sign', pattern: /d4 ?sign/i, officialDomains: ['d4sign.com.br'], domainTokens: ['d4sign'] },
  {
    name: 'ZAP Imóveis',
    pattern: /\bzap( ?im[oó]veis)?\b/i,
    officialDomains: ['zapimoveis.com.br', 'grupozap.com'],
    domainTokens: ['zap'],
  },
  {
    name: 'Viva Real',
    pattern: /viva ?real/i,
    officialDomains: ['vivareal.com.br', 'grupozap.com'],
    domainTokens: ['vivareal'],
  },
  { name: 'OLX', pattern: /\bolx\b/i, officialDomains: ['olx.com.br'], domainTokens: ['olx'] },
  {
    name: 'QuintoAndar',
    pattern: /quinto ?andar/i,
    officialDomains: ['quintoandar.com.br'],
    domainTokens: ['quintoandar'],
  },
  { name: 'WhatsApp', pattern: /whats ?app/i, officialDomains: ['whatsapp.com'], domainTokens: ['whatsapp'] },
  {
    name: 'Magalu',
    pattern: /magalu|magazine ?luiza/i,
    officialDomains: ['magazineluiza.com.br', 'magalu.com'],
    domainTokens: ['magalu', 'magazineluiza'],
  },
  {
    name: 'Porto Seguro / Porto Saúde',
    pattern: /porto ?(seguro|sa[uú]de)/i,
    officialDomains: ['portoseguro.com.br', 'porto.com.br', 'portosaude.com.br'],
    domainTokens: ['porto'],
  },
];

/** Iscas que pedem dados ou usam pretextos típicos de golpe. */
export const DATA_LURE_TERMS: readonly string[] = [
  'atualizacao de dados',
  'dados cadastrais',
  'recadastro',
  'responda a este e-mail',
  'informando os dados',
  'informe seus dados',
  'chave j',
  'token',
  'confirme seus dados',
  'atualize seus dados',
  'verifique sua conta',
  'validar sua conta',
  'acesso suspenso',
  'conta bloqueada',
  'seus pontos',
  'pontos expiram',
  'cashback',
  'malha fiscal',
  'restituicao',
  'cpf irregular',
  'regularize',
];

/** Pretextos de "documento" — só pesam quando o remetente já é suspeito. */
export const DOCUMENT_LURE_TERMS: readonly string[] = [
  'comprovante',
  'nf-e',
  'nfe',
  'nota fiscal',
  'boleto',
  'fatura em aberto',
  'pedagio',
  'passagens pendentes',
  'sua placa',
  'documento pronto',
  'curriculo',
  'intimacao',
  'reclamacao',
  'multa',
  'pix',
];

export const URGENCY_TERMS: readonly string[] = [
  'urgente',
  'imediatamente',
  'ultimo aviso',
  'ultima chance',
  'prazo de 24',
  'em 24 horas',
  'expira hoje',
  'voce foi selecionado',
  'voce ganhou',
  'bloqueado',
  'suspenso',
];

/** TLDs baratos e muito usados em campanhas de spam/golpe. */
export const ABUSED_TLDS: ReadonlySet<string> = new Set([
  'cfd',
  'boats',
  'top',
  'xyz',
  'click',
  'icu',
  'sbs',
  'cyou',
  'quest',
  'rest',
  'monster',
  'buzz',
  'shop',
  'site',
  'online',
  'live',
  'lol',
  'work',
  'fit',
  'mom',
  'bar',
  'skin',
  'beauty',
  'makeup',
  'hair',
  'zip',
  'mov',
  'cam',
  'vip',
  'loan',
  'date',
  'review',
  'party',
  'gdn',
  'bid',
  'win',
  'men',
  'stream',
  'download',
  'racing',
  'accountant',
  'science',
  'trade',
  'webcam',
  'faith',
  'cricket',
]);

/** Subdomínios comuns de serviços de e-mail — não indicam nada sozinhos. */
export const COMMON_SUBDOMAIN =
  /^(mail|smtp|email|e|em|mx|news|info|mkt|marketing|send|bounce|noreply|no-reply|app|web|www|cloud|click|links?|track|go)\d*$/;

export const DANGEROUS_EXTENSIONS =
  /\.(exe|scr|com|pif|bat|cmd|js|jse|vbs|vbe|wsf|wsh|lnk|msi|jar|hta|ps1|iso|img|dll|reg|cpl|apk)$/i;
export const CREDENTIAL_HARVEST_EXTENSIONS = /\.(html?|svg|xhtml)$/i;
export const MACRO_EXTENSIONS = /\.(docm|xlsm|pptm)$/i;
export const ARCHIVE_EXTENSIONS = /\.(zip|rar|7z|gz|tar|cab)$/i;
export const DOCUMENT_EXTENSIONS = /\.(pdf|docx?|xlsx?)$/i;

/**
 * Domínios que golpistas costumam imitar com letra trocada (SEG-02), além dos domínios oficiais
 * das marcas em `BRANDS` e do próprio domínio de quem recebe. Bancos, governo, provedores de
 * e-mail, assinatura digital, portais e CRMs imobiliários, e serviços de qualquer segmento.
 */
export const LOOKALIKE_TARGETS: readonly string[] = [
  // bancos e pagamentos
  'itau.com.br',
  'bradesco.com.br',
  'santander.com.br',
  'caixa.gov.br',
  'nubank.com.br',
  'inter.co',
  'bancointer.com.br',
  'c6bank.com.br',
  'sicoob.com.br',
  'sicredi.com.br',
  'btgpactual.com',
  'picpay.com',
  'pagseguro.com.br',
  'stone.com.br',
  'cielo.com.br',
  'asaas.com',
  // governo e documentos
  'gov.br',
  'receita.fazenda.gov.br',
  'detran.sp.gov.br',
  'registrodeimoveis.org.br',
  'onr.org.br',
  // e-mail e escritório
  'gmail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'yahoo.com.br',
  'icloud.com',
  'microsoft.com',
  'office.com',
  'microsoftonline.com',
  'google.com',
  'dropbox.com',
  'wetransfer.com',
  // assinatura digital
  'docusign.com',
  'docusign.net',
  'clicksign.com',
  'd4sign.com.br',
  'zapsign.com.br',
  'autentique.com.br',
  // portais e CRMs imobiliários
  'zapimoveis.com.br',
  'vivareal.com.br',
  'olx.com.br',
  'imovelweb.com.br',
  'quintoandar.com.br',
  'chavesnamao.com.br',
  'imobibrasil.com.br',
  'kenlo.com.br',
  'vistasoft.com.br',
  'jetimob.com',
  // comércio, redes e outros segmentos
  'amazon.com.br',
  'magazineluiza.com.br',
  'americanas.com.br',
  'shopee.com.br',
  'whatsapp.com',
  'instagram.com',
  'linkedin.com',
  'apple.com',
  'decolar.com',
  'booking.com',
  'airbnb.com',
  'hubspot.com',
  'pipedrive.com',
  'rdstation.com',
  'bitrix24.com.br',
];
