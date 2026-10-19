import type { CrmOperation, CrmRequest, CrmResponses } from '@/shared/crm-api';
import { callApi, type Fetcher } from '@/services/mail/api-client';

/** Cliente das funções /api/crm/* (mesmo código de acesso das funções de e-mail). */
export function callCrm<Op extends CrmOperation>(
  op: Op,
  body: CrmRequest<Op>,
  fetcher: Fetcher = fetch,
): Promise<CrmResponses[Op]> {
  return callApi<CrmResponses[Op]>(`/api/crm/${op}`, body, fetcher);
}
