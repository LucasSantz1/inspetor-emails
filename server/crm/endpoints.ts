/**
 * Endereços fixos dos fornecedores. Ficam num só lugar para revisão de segurança e para os
 * testes apontarem para servidores simulados (`overrideEndpoints`). Nunca vêm do usuário.
 */
const DEFAULTS = {
  /** API completa do ImobiBrasil: login (gera o token) e base das rotas. */
  imobibrasilLogin: 'https://api1.imobibrasil.app/v1/app/account/login',
  /** O ImobiBrasil tem dois servidores; cada conta fica num deles (a pessoa escolhe na tela). */
  imobibrasilApi1: 'https://api1.imobibrasil.app/v1/app/',
  imobibrasilApi2: 'https://api2.imobibrasil.app/v1/app/',
  imobibrasilLeads: 'https://admin01.imobibrasil.net/feed/integracao_leads_imobibrasil/integracao_api.php',
  hubspot: 'https://api.hubapi.com',
  /** {domain} = subdomínio validado da empresa no Pipedrive. */
  pipedrive: 'https://{domain}.pipedrive.com',
  rdstation: 'https://crm.rdstation.com',
  jetimob: 'https://api.jetimob.com',
};

export type Endpoints = typeof DEFAULTS;

export const ENDPOINTS: Endpoints = { ...DEFAULTS };

/** Só para testes. Devolve uma função que restaura os valores originais. */
export function overrideEndpoints(patch: Partial<Endpoints>): () => void {
  Object.assign(ENDPOINTS, patch);
  return () => Object.assign(ENDPOINTS, DEFAULTS);
}
