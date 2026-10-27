import { DatabaseIcon, TriangleAlertIcon } from 'lucide-react';
import { useAuthStore } from '@/state/auth-store';

/**
 * Equipe e Trilha de auditoria sem o login da equipe: em vez de sumir das configurações, a seção
 * explica que depende do banco de dados e como ligar.
 */
const WHAT: Record<'equipe' | 'auditoria' | 'caixas', string> = {
  equipe: 'A equipe',
  auditoria: 'A trilha de auditoria',
  caixas: 'A caixa da equipe (contato@ atendida junto, com notas)',
};

export function LoginOffPanel({ what }: { what: keyof typeof WHAT }) {
  const off = useAuthStore((s) => s.loginOff);
  const motivo = off?.motivo ?? 'sem-banco';
  return (
    <div className="max-w-2xl space-y-5 text-sm">
      <div className="flex gap-3 rounded-md border p-4">
        <DatabaseIcon className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden />
        <div className="space-y-1">
          <p className="font-medium">
            {WHAT[what]} depende do login da equipe, que está desligado neste servidor.
          </p>
          <p className="text-muted-foreground">
            Hoje o Inspetor está no modo <strong>código de acesso</strong>: todos entram com o mesmo código e
            não há usuários, cargos nem registro de quem fez o quê. Com o login da equipe, cada pessoa tem
            usuário e senha, o administrador cadastra e desativa pessoas, e a trilha registra entradas,
            e-mails abertos e enviados e mudanças.
          </p>
        </div>
      </div>

      {motivo === 'banco-indisponivel' && (
        <p
          role="alert"
          className="risk-atencao flex gap-2 rounded-md border border-(--c)/40 bg-(--cs) px-3 py-2"
        >
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-(--ci)" aria-hidden />
          <span>
            O servidor tem o endereço do banco (<code>DATABASE_URL</code>), mas não conseguiu conectar
            {off?.detalhe ? (
              <>
                : <code className="break-all">{off.detalhe}</code>
              </>
            ) : null}
            . Confira se o PostgreSQL está ligado e se o usuário e a senha estão certos.
          </span>
        </p>
      )}
      {motivo === 'sem-servidor' && (
        <p
          role="alert"
          className="risk-atencao flex gap-2 rounded-md border border-(--c)/40 bg-(--cs) px-3 py-2"
        >
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-(--ci)" aria-hidden />O servidor do app
          não respondeu. O login da equipe só existe no servidor próprio (Docker) ou no{' '}
          <code>npm run dev</code> com banco; publicado só como site estático ou na Vercel, ele não está
          disponível.
        </p>
      )}

      <section className="space-y-2">
        <h3 className="font-medium">Como ligar no servidor da empresa (Docker)</h3>
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>
            No <code>.env</code>, preencha <code>POSTGRES_PASSWORD</code>, <code>DATABASE_URL</code> e{' '}
            <code>APP_MASTER_KEY</code> (gere com <code>openssl rand -base64 32</code> e guarde uma cópia).
          </li>
          <li>
            Suba com o banco: <code>docker compose --profile equipe up -d</code>.
          </li>
          <li>
            Abra o site: aparece a tela <strong>Configurar o Inspetor</strong>. Crie o administrador
            informando o <code>APP_ACCESS_CODE</code>.
          </li>
          <li>
            Em <strong>Configurações → Equipe</strong>, cadastre as pessoas. A trilha começa a registrar na
            hora.
          </li>
        </ol>
      </section>

      <section className="space-y-2">
        <h3 className="font-medium">
          Na sua máquina (<code>npm run dev</code>)
        </h3>
        <p className="text-muted-foreground">
          Com um PostgreSQL rodando, coloque no <code>.env.local</code> a linha{' '}
          <code className="break-all">DATABASE_URL=postgres://usuario:senha@localhost:5432/inspetor</code> e a{' '}
          <code>APP_MASTER_KEY</code>, e reinicie o <code>npm run dev</code>. O servidor cria as tabelas
          sozinho. Se o banco não conectar, o terminal mostra o motivo.
        </p>
      </section>

      <p className="text-muted-foreground">
        Guia completo em <code>docs/login-da-equipe.md</code>. Os e-mails, as contas e as análises que já
        estão neste navegador continuam: ao ligar o login, as senhas das contas sobem cifradas para o
        servidor.
      </p>
    </div>
  );
}
