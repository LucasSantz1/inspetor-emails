import { useMemo } from 'react';
import { getAccessCode } from '@/services/mail/api-client';
import { securityChecks } from '@/services/security/checks';
import { useAccountsStore } from '@/state/accounts-store';
import { useAuthStore } from '@/state/auth-store';
import { useIntegrationsStore } from '@/state/integrations-store';
import { useSecurityStore } from '@/state/security-store';

/** Os pontos da central de segurança (também usados para o aviso na engrenagem). */
export function useSecurityChecks() {
  const { vault, summary, autoLockMinutes } = useSecurityStore();
  const accounts = useAccountsStore((s) => s.accounts);
  const integrations = useIntegrationsStore((s) => s.integrations);
  const authUser = useAuthStore((s) => s.user);
  return useMemo(
    () =>
      vault
        ? securityChecks({
            vault,
            accounts,
            integrations,
            accessCodeSaved: !!getAccessCode(),
            login: authUser ? { segundoFator: authUser.segundoFator } : null,
            summary,
            autoLockMinutes,
          })
        : [],
    [vault, accounts, integrations, summary, autoLockMinutes, authUser],
  );
}

/** Quantos pontos da segurança pedem atenção (para o aviso na engrenagem). */
export function useSecurityAlerts() {
  return useSecurityChecks().filter((c) => c.level === 'alerta').length;
}
