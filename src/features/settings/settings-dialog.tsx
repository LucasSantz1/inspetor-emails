/**
 * Configurações num lugar só, abertas pela engrenagem: uma lista de seções à esquerda (no celular,
 * uma tela de cada vez) e o conteúdo à direita. Substitui as janelas soltas de antes (Minha conta,
 * Equipe, Aparência, Integrações, Central de segurança).
 */
import { useEffect } from 'react';
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  CircleUserRoundIcon,
  InboxIcon,
  InfoIcon,
  MailIcon,
  PaletteIcon,
  PlugIcon,
  ScrollTextIcon,
  ShieldCheckIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ProfilePanel, TeamPanel } from '@/features/auth/account-panels';
import { IntegrationsPanel } from '@/features/integrations/integrations-panel';
import { SecurityPanel } from '@/features/security/security-panel';
import { useSecurityAlerts } from '@/features/security/use-security-checks';
import { AppearancePanel } from '@/features/theme/appearance-panel';
import { cn } from '@/lib/utils';
import { useAppearanceStore } from '@/state/appearance-store';
import { useAuthStore, useCan } from '@/state/auth-store';
import { AuditPanel } from '@/features/auth/audit-panel';
import { LoginOffPanel } from '@/features/auth/login-off-panel';
import { useIntegrationsStore } from '@/state/integrations-store';
import { useSecurityStore } from '@/state/security-store';
import { useSettingsStore, type SettingsSection } from '@/state/settings-store';
import { AboutPanel } from './about-panel';
import { EmailAccountsPanel } from './email-accounts-panel';
import { SharedInboxesPanel } from '@/features/team/shared-inboxes-panel';

interface SectionInfo {
  readonly id: SettingsSection;
  readonly group: 'Você' | 'Empresa' | 'Proteção' | 'App';
  readonly label: string;
  readonly description: string;
  readonly icon: LucideIcon;
  readonly panel: () => React.ReactNode;
}

const SECTIONS: readonly SectionInfo[] = [
  {
    id: 'conta',
    group: 'Você',
    label: 'Minha conta',
    description: 'Sua senha, a verificação em duas etapas e sair.',
    icon: CircleUserRoundIcon,
    panel: () => <ProfilePanel />,
  },
  {
    id: 'email',
    group: 'Você',
    label: 'Contas de e-mail',
    description: 'As caixas de e-mail conectadas, com servidor, senha e assinatura.',
    icon: MailIcon,
    panel: () => <EmailAccountsPanel />,
  },
  {
    id: 'equipe',
    group: 'Empresa',
    label: 'Equipe',
    description: 'Quem entra no Inspetor. Cada pessoa recebe um usuário e uma senha temporária.',
    icon: UsersIcon,
    panel: () => (useAuthStore.getState().mode === 'login' ? <TeamPanel /> : <LoginOffPanel what="equipe" />),
  },
  {
    id: 'caixas',
    group: 'Empresa',
    label: 'Caixas da equipe',
    description: 'Contas da empresa (como contato@) atendidas juntas, com responsável, status e notas.',
    icon: InboxIcon,
    panel: () =>
      useAuthStore.getState().mode === 'login' ? <SharedInboxesPanel /> : <LoginOffPanel what="caixas" />,
  },
  {
    id: 'aparencia',
    group: 'Empresa',
    label: 'Aparência',
    description: 'Modo claro ou escuro e o tema da empresa, com logo e cores.',
    icon: PaletteIcon,
    panel: () => <AppearancePanel />,
  },
  {
    id: 'integracoes',
    group: 'Empresa',
    label: 'Integrações',
    description: 'Conecte o CRM para ver o cliente de cada e-mail e inserir imóveis na resposta.',
    icon: PlugIcon,
    panel: () => <IntegrationsPanel />,
  },
  {
    id: 'seguranca',
    group: 'Proteção',
    label: 'Segurança',
    description: 'Situação, cofre com senha e os dados guardados neste navegador.',
    icon: ShieldCheckIcon,
    panel: () => <SecurityPanel />,
  },
  {
    id: 'auditoria',
    group: 'Proteção',
    label: 'Trilha de auditoria',
    description: 'Quem entrou, abriu, enviou e mudou o quê. Só metadados: nunca o conteúdo dos e-mails.',
    icon: ScrollTextIcon,
    panel: () =>
      useAuthStore.getState().mode === 'login' ? <AuditPanel /> : <LoginOffPanel what="auditoria" />,
  },
  {
    id: 'sobre',
    group: 'App',
    label: 'Sobre',
    description: 'Versão, licença e onde ficam os seus dados.',
    icon: InfoIcon,
    panel: () => <AboutPanel />,
  },
];

/**
 * Seções que esta pessoa vê, pelo cargo (PLT-07). Sem login da equipe, Equipe e Trilha de
 * auditoria continuam na lista, explicando como ligar (antes elas sumiam e ninguém achava).
 */
function useAvailableSections(): readonly SectionInfo[] {
  const mode = useAuthStore((s) => s.mode);
  const user = useAuthStore((s) => s.user);
  const verEquipe = useCan('equipe.ver');
  const verTrilha = useCan('auditoria.ver');
  const gerirCaixas = useCan('caixas.gerir');
  return SECTIONS.filter((s) => {
    if (s.id === 'conta') return mode === 'login' && !!user;
    if (s.id === 'equipe') return mode !== 'login' || verEquipe;
    if (s.id === 'auditoria') return mode !== 'login' || verTrilha;
    if (s.id === 'caixas') return mode !== 'login' || gerirCaixas;
    return true;
  });
}

function Nav({ sections, active }: { sections: readonly SectionInfo[]; active: SettingsSection }) {
  const goTo = useSettingsStore((s) => s.goTo);
  const alerts = useSecurityAlerts();
  const loginOff = useAuthStore((s) => s.mode === 'codigo');
  const groups = [...new Set(sections.map((s) => s.group))];
  return (
    <nav aria-label="Seções das configurações" className="space-y-4">
      {groups.map((g) => (
        <div key={g}>
          <p className="text-muted-foreground px-2 pb-1 text-[11px] font-medium tracking-wide uppercase">
            {g}
          </p>
          <ul className="space-y-0.5">
            {sections
              .filter((s) => s.group === g)
              .map(({ id, label, icon: Icon }) => (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => goTo(id)}
                    aria-current={id === active ? 'page' : undefined}
                    className={cn(
                      'focus-visible:ring-ring flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-sm outline-none focus-visible:ring-2 md:py-1.5',
                      id === active
                        ? 'md:bg-background md:font-medium md:shadow-xs'
                        : 'hover:bg-background/70',
                    )}
                  >
                    <Icon className="text-muted-foreground size-4 shrink-0" aria-hidden />
                    <span className="flex-1">{label}</span>
                    {loginOff && (id === 'equipe' || id === 'auditoria' || id === 'caixas') && (
                      <span className="text-muted-foreground rounded border px-1 text-[10px]">desligado</span>
                    )}
                    {id === 'seguranca' && alerts > 0 && (
                      <span
                        className="risk-suspeito rounded-full bg-(--c) px-1.5 text-[11px] font-semibold text-white"
                        aria-label={`${alerts} ${alerts === 1 ? 'ponto pede' : 'pontos pedem'} atenção`}
                      >
                        {alerts}
                      </span>
                    )}
                    <ChevronRightIcon className="text-muted-foreground size-4 md:hidden" aria-hidden />
                  </button>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function SettingsDialog() {
  const { section, showMenu, closeSettings, backToMenu } = useSettingsStore();
  const sections = useAvailableSections();
  const current = sections.find((s) => s.id === section) ?? sections[0]!;

  // Abriu a segurança: atualiza o resumo dos dados do navegador.
  useEffect(() => {
    if (section === 'seguranca') void useSecurityStore.getState().refreshSummary();
  }, [section]);

  const close = () => {
    closeSettings();
    useAppearanceStore.getState().closeDialog();
    useIntegrationsStore.setState({ freshToken: null });
  };

  return (
    <Dialog open={!!section} onOpenChange={(o) => !o && close()}>
      <DialogContent className="flex h-[min(90vh,860px)] max-w-[calc(100%-1rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl">
        <div className="grid min-h-0 flex-1 md:grid-cols-[14rem_minmax(0,1fr)]">
          <aside
            className={cn(
              'bg-muted/40 min-h-0 overflow-y-auto border-r p-3',
              !showMenu && 'max-md:hidden',
              showMenu && 'max-md:border-r-0',
            )}
          >
            <DialogTitle className="px-2 pt-1 pb-4 text-base">Configurações</DialogTitle>
            <DialogDescription className="sr-only">Tudo o que dá para ajustar no Inspetor.</DialogDescription>
            <Nav sections={sections} active={current.id} />
          </aside>
          <section
            aria-labelledby="config-titulo"
            className={cn('min-h-0 overflow-y-auto p-5 md:p-6', showMenu && 'max-md:hidden')}
          >
            <header className="mb-5 space-y-1 pr-8">
              <Button variant="ghost" size="sm" className="mb-1 -ml-2 md:hidden" onClick={backToMenu}>
                <ArrowLeftIcon /> Configurações
              </Button>
              <h2 id="config-titulo" className="flex items-center gap-2 text-lg font-semibold">
                <current.icon className="size-5" aria-hidden /> {current.label}
              </h2>
              <p className="text-muted-foreground text-sm">{current.description}</p>
            </header>
            <div key={current.id}>{current.panel()}</div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
