import type { Integration, MailAccount, StorageSummary, VaultStatus } from '@/storage';

export type CheckLevel = 'ok' | 'alerta' | 'info';

export interface SecurityCheck {
  readonly id: string;
  readonly level: CheckLevel;
  readonly title: string;
  readonly detail: string;
}

export interface CheckInput {
  readonly vault: VaultStatus;
  readonly accounts: readonly MailAccount[];
  readonly integrations: readonly Integration[];
  readonly accessCodeSaved: boolean;
  /** Login da equipe ligado (PLT-05): mostra a situação do login no lugar do código de acesso. */
  readonly login?: { readonly segundoFator: boolean } | null;
  readonly summary: StorageSummary | null;
  readonly autoLockMinutes: number;
}

/** Itens da “Situação” na central de segurança, do mais urgente para o informativo. */
export function securityChecks(input: CheckInput): SecurityCheck[] {
  const checks: SecurityCheck[] = [];
  const { vault, accounts, integrations, summary } = input;

  checks.push(
    vault.enabled
      ? {
          id: 'cofre',
          level: 'ok',
          title: 'Cofre com senha ativo',
          detail: `E-mails, senhas e chaves de CRM ficam cifrados neste navegador${
            input.autoLockMinutes > 0 ? `; bloqueia sozinho após ${input.autoLockMinutes} min sem uso` : ''
          }.`,
        }
      : {
          id: 'cofre',
          level: 'alerta',
          title: 'Dados do navegador sem senha',
          detail:
            'Quem usar este computador desbloqueado ou copiar o perfil do navegador consegue ler os e-mails guardados. Ative o cofre com senha abaixo.',
        },
  );
  if (vault.enabled && input.autoLockMinutes === 0) {
    checks.push({
      id: 'bloqueio',
      level: 'alerta',
      title: 'Bloqueio automático desligado',
      detail: 'O cofre só bloqueia quando você fecha a aba ou clica em “Bloquear agora”.',
    });
  }

  // PLT-08: com o login da equipe, a senha do e-mail fica cifrada no servidor, não no navegador.
  if (input.login && accounts.length) {
    const local = accounts.filter((a) => !a.serverId);
    checks.push(
      local.length
        ? {
            id: 'senhas-email',
            level: 'info',
            title: 'Senhas de e-mail ainda neste navegador',
            detail: `${local.map((a) => a.email).join(', ')}: elas vão para o servidor (cifradas) na próxima abertura do app.`,
          }
        : {
            id: 'senhas-email',
            level: 'ok',
            title: 'Senhas dos e-mails cifradas no servidor',
            detail: 'Ficam no servidor da empresa com cifra de envelope; o navegador guarda só a referência.',
          },
    );
  }

  const invalidCert = accounts.filter((a) => a.allowInvalidCertificate);
  checks.push(
    invalidCert.length
      ? {
          id: 'certificado',
          level: 'alerta',
          title: `${invalidCert.length === 1 ? 'Uma conta aceita' : `${invalidCert.length} contas aceitam`} certificado inválido`,
          detail: `${invalidCert.map((a) => a.email).join(', ')}: alguém na mesma rede poderia ver a senha. Corrija o nome do servidor e desmarque a opção.`,
        }
      : {
          id: 'certificado',
          level: 'ok',
          title: 'Conexões com os servidores de e-mail verificadas',
          detail: accounts.length
            ? 'Todas as contas exigem TLS com certificado válido.'
            : 'Nenhuma conta conectada ainda.',
        },
  );

  const insecure = integrations.filter((i) =>
    /^http:\/\//i.test(i.settings.host ?? i.settings.feedUrl ?? ''),
  );
  if (insecure.length) {
    checks.push({
      id: 'crm-http',
      level: 'alerta',
      title: 'Integração sem criptografia',
      detail: `${insecure.map((i) => i.label).join(', ')} usa http://: a chave vai aberta pela internet. Peça ao fornecedor o endereço https://.`,
    });
  }

  if (input.login) {
    checks.push(
      input.login.segundoFator
        ? {
            id: 'codigo',
            level: 'ok',
            title: 'Verificação em duas etapas ligada',
            detail: 'Além da senha, o login pede o código do celular.',
          }
        : {
            id: 'codigo',
            level: 'info',
            title: 'Dica: verificação em duas etapas',
            detail:
              'Opcional. Ligue em "Minha conta": com ela, uma senha descoberta por outra pessoa não basta para entrar.',
          },
    );
  } else
    checks.push(
      input.accessCodeSaved
        ? {
            id: 'codigo',
            level: 'info',
            title: 'Código de acesso salvo neste navegador',
            detail: 'Troque o APP_ACCESS_CODE do servidor quando alguém sair da equipe.',
          }
        : {
            id: 'codigo',
            level: 'info',
            title: 'Código de acesso não salvo neste navegador',
            detail: 'Ele é pedido na primeira vez que o app fala com o servidor.',
          },
    );

  checks.push({
    id: 'leitura',
    level: 'ok',
    title: 'Leitura segura dos e-mails',
    detail:
      'Scripts nunca rodam, links não são clicáveis, anexos não são abertos e imagens externas ficam bloqueadas.',
  });

  if (summary) {
    const mb = summary.bytes / 1024 / 1024;
    checks.push({
      id: 'dados',
      level: 'info',
      title: 'Dados guardados neste navegador',
      detail: `${summary.messages.toLocaleString('pt-BR')} e-mails (${mb < 1 ? '<1' : mb.toFixed(0)} MB) em ${
        summary.accountFolders
      } pastas de contas e ${summary.fileFolders} análises de arquivos${
        vault.enabled ? `; ${summary.sealedMessages.toLocaleString('pt-BR')} cifrados pelo cofre` : ''
      }. Nada disso é guardado no servidor do app.`,
    });
  }

  const order: Record<CheckLevel, number> = { alerta: 0, ok: 1, info: 2 };
  return checks.sort((a, b) => order[a.level] - order[b.level]);
}
