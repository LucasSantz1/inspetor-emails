import { ExternalLinkIcon, LockIcon } from 'lucide-react';
import { useSecurityStore } from '@/state/security-store';
import { useAuthStore } from '@/state/auth-store';

/** Link do código-fonte exibido no app (exigido pela AGPL-3.0 para quem oferece o app na rede). */
const SOURCE_URL: string | undefined = import.meta.env.VITE_SOURCE_URL || undefined;
const VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

export function AboutPanel() {
  const vaultOn = useSecurityStore((s) => !!s.vault?.enabled);
  const mode = useAuthStore((s) => s.mode);
  return (
    <div className="space-y-5 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        <dt className="text-muted-foreground">Versão</dt>
        <dd className="font-mono">{VERSION}</dd>
        <dt className="text-muted-foreground">Acesso</dt>
        <dd>{mode === 'login' ? 'Login da equipe (usuário e senha)' : 'Código de acesso da equipe'}</dd>
        <dt className="text-muted-foreground">Seus e-mails</dt>
        <dd className="flex items-center gap-1.5">
          <LockIcon className="text-muted-foreground size-3.5" aria-hidden />
          {vaultOn ? 'Cifrados neste navegador (cofre ligado).' : 'Guardados só neste navegador.'}
        </dd>
        <dt className="text-muted-foreground">Licença</dt>
        <dd>
          Código aberto, AGPL-3.0.{' '}
          {SOURCE_URL && (
            <a
              className="inline-flex items-center gap-1 underline underline-offset-2"
              href={SOURCE_URL}
              target="_blank"
              rel="noreferrer"
            >
              Código-fonte <ExternalLinkIcon className="size-3" aria-hidden />
            </a>
          )}
        </dd>
      </dl>
      <p className="text-muted-foreground border-t pt-4 text-xs">
        A classificação de golpes é automática e não é garantia. Na dúvida: não clique, não responda e
        confirme pelo site ou telefone oficial da empresa.
      </p>
    </div>
  );
}
