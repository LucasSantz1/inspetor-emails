import type { CrmOperation, CrmRequest, CrmResponses } from '@/shared/crm-api';
import { callApi, type Fetcher } from '@/services/mail/api-client';

/** Token que o servidor renovou sozinho no meio do pedido (ImobiBrasil com "Renovar sozinho"). */
export interface RenewedToken {
  readonly apiToken: string;
  readonly apiTokenExp: string;
}

function renewedOf(payload: Record<string, unknown>): RenewedToken | null {
  const r = payload.renovado as Partial<RenewedToken> | undefined;
  if (!r || typeof r !== 'object' || typeof r.apiToken !== 'string' || !r.apiToken) return null;
  return { apiToken: r.apiToken, apiTokenExp: typeof r.apiTokenExp === 'string' ? r.apiTokenExp : '' };
}

/** Cliente das funções /api/crm/* (mesmo código de acesso das funções de e-mail). */
export function callCrm<Op extends CrmOperation>(
  op: Op,
  body: CrmRequest<Op>,
  fetcher: Fetcher = fetch,
  onRenewed?: (renewed: RenewedToken) => void,
): Promise<CrmResponses[Op]> {
  return callApi<CrmResponses[Op]>(
    `/api/crm/${op}`,
    body,
    fetcher,
    onRenewed
      ? (payload) => {
          const r = renewedOf(payload);
          if (r) onRenewed(r);
        }
      : undefined,
  );
}
