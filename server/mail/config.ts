/**
 * Configuração do servidor via variáveis de ambiente: arquivo `.env` no servidor próprio
 * (Docker) ou painel da Vercel.
 */
export interface ServerConfig {
  /** Código que a equipe digita no app para usar as funções de e-mail. */
  readonly accessCode: string | null;
  /** Exige código de acesso (padrão: sim em produção, no servidor próprio ou na Vercel). */
  readonly requireAccessCode: boolean;
  /** Servidores de e-mail permitidos (vazio = qualquer servidor público). Aceita "*.dominio.com". */
  readonly allowedHosts: readonly string[];
  /** Permite servidores em rede interna/localhost e conexões sem TLS — só para desenvolvimento/testes. */
  readonly allowPrivateHosts: boolean;
  /**
   * Endereços que as integrações com CRM podem acessar quando o endereço vem do usuário
   * (XML de imóveis, API personalizada, Vista, Bitrix24). Vazio = qualquer endereço público.
   * Os CRMs de endereço fixo (HubSpot, Pipedrive, RD Station, Jetimob) são sempre permitidos.
   */
  readonly crmAllowedHosts: readonly string[];
  /**
   * Consulta a idade dos domínios no RDAP (SEG-03). Envia só o nome do domínio ao registro
   * (registro.br, Verisign…). Padrão: ligado; DOMAIN_AGE_LOOKUP=off desliga.
   */
  readonly domainAgeLookup?: boolean;
}

const list = (v: string | undefined) =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

export function readConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const accessCode = env.APP_ACCESS_CODE?.trim() || null;
  return {
    accessCode,
    requireAccessCode: env.REQUIRE_ACCESS_CODE
      ? env.REQUIRE_ACCESS_CODE !== 'false'
      : !!env.VERCEL || env.NODE_ENV === 'production',
    allowedHosts: list(env.MAIL_ALLOWED_HOSTS),
    allowPrivateHosts: env.MAIL_ALLOW_PRIVATE_HOSTS === 'true',
    crmAllowedHosts: list(env.CRM_ALLOWED_HOSTS),
    domainAgeLookup: !/^(off|false|0|nao|não)$/i.test(env.DOMAIN_AGE_LOOKUP?.trim() ?? ''),
  };
}
