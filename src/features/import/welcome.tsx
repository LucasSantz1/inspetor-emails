import {
  ArrowRightIcon,
  FileUpIcon,
  MailPlusIcon,
  FolderUpIcon,
  LanguagesIcon,
  LockIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAccountDialog } from '@/features/accounts/account-dialog-store';
import { useAccountsStore } from '@/state/accounts-store';
import { useFoldersStore } from '@/state/folders-store';
import { useFilePickers } from './file-pickers-context';

const FEATURES = [
  {
    icon: LockIcon,
    title: 'Privado',
    text: 'A análise roda no seu navegador. Os e-mails ficam salvos só neste computador.',
  },
  {
    icon: LanguagesIcon,
    title: 'Traduz domínios estranhos',
    text: 'Converte endereços “xn--…” (acentos, cirílico) para a forma legível.',
  },
  {
    icon: ShieldAlertIcon,
    title: 'Aponta golpes e spam',
    text: 'Classifica cada e-mail e explica, em português, cada motivo.',
  },
  {
    icon: ShieldCheckIcon,
    title: 'Leitura segura',
    text: 'Links desativados, anexos nunca abertos e imagens externas bloqueadas.',
  },
];

export function Welcome() {
  const { pickFiles, pickFolder } = useFilePickers();
  const hasFolders = useFoldersStore((s) => s.folders.length > 0);
  const hasAccounts = useAccountsStore((s) => s.accounts.length > 0);
  const showAccountDialog = useAccountDialog((s) => s.show);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col items-center gap-6 px-4 py-10 sm:py-14">
      {!hasAccounts && (
        <button
          type="button"
          onClick={() => showAccountDialog()}
          className="group bg-card hover:bg-muted/40 focus-visible:ring-ring flex w-full items-center gap-4 rounded-2xl border p-5 text-left shadow-xs transition-colors focus-visible:ring-2 focus-visible:outline-none"
        >
          <span className="bg-primary text-primary-foreground flex size-12 shrink-0 items-center justify-center rounded-full">
            <MailPlusIcon className="size-6" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">Conectar conta de e-mail</span>
            <span className="text-muted-foreground block text-sm">
              Receba, analise e responda direto daqui, como no Thunderbird. Golpes podem ser movidos para o
              Spam com um clique.
            </span>
          </span>
          <ArrowRightIcon className="text-muted-foreground size-5 shrink-0 transition-transform group-hover:translate-x-0.5" />
        </button>
      )}
      <div className="bg-card w-full rounded-2xl border-2 border-dashed p-8 text-center shadow-xs sm:p-12">
        <div className="bg-muted mx-auto mb-4 flex size-14 items-center justify-center rounded-full">
          <FileUpIcon className="text-muted-foreground size-7" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">Analisar arquivos de e-mail</h1>
        <p className="text-muted-foreground mx-auto mt-2 max-w-md text-sm">
          Arraste para cá os arquivos de e-mail — <strong>.eml</strong> ou os arquivos brutos do servidor
          (nomes como <code className="font-mono text-xs">1784721847.M380488…</code>). Pode ser vários de uma
          vez ou uma pasta inteira.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button size="lg" onClick={() => pickFiles('new')}>
            <FileUpIcon /> Escolher arquivos
          </Button>
          <Button size="lg" variant="outline" onClick={() => pickFolder('new')}>
            <FolderUpIcon /> Escolher pasta
          </Button>
        </div>
        <p className="text-muted-foreground mt-4 text-xs">
          Cada envio vira uma pasta salva {hasFolders ? 'na barra lateral' : 'no histórico'}, que você pode
          renomear e reabrir depois.
        </p>
      </div>
      <ul className="grid w-full gap-3 sm:grid-cols-2">
        {FEATURES.map(({ icon: Icon, title, text }) => (
          <li key={title} className="bg-card flex gap-3 rounded-xl border p-4">
            <Icon className="text-muted-foreground mt-0.5 size-5 shrink-0" />
            <div>
              <p className="text-sm font-medium">{title}</p>
              <p className="text-muted-foreground text-sm">{text}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
