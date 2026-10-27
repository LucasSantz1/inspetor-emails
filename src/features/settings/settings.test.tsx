import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { AuthUser } from '@/services/auth/auth-api';
import { useAppearanceStore } from '@/state/appearance-store';
import { useAuthStore } from '@/state/auth-store';
import { useIntegrationsStore } from '@/state/integrations-store';
import { useSecurityStore } from '@/state/security-store';
import { useSettingsStore } from '@/state/settings-store';
import { SettingsDialog } from './settings-dialog';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const USER: AuthUser = {
  id: 'u1',
  nome: 'Lucas Mendes',
  usuario: 'lucas.mendes',
  email: null,
  cargo: 'admin',
  empresa: 'Imobiliária Exemplo',
  segundoFator: false,
  trocarSenha: false,
};

let root: Root;
let el: HTMLDivElement;

beforeEach(async () => {
  el = document.createElement('div');
  document.body.appendChild(el);
  root = createRoot(el);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ ok: true, data: [] }), { status: 200 })),
  );
  await act(async () => useSecurityStore.getState().init());
});

afterEach(async () => {
  await act(async () => root.unmount());
  el.remove();
  vi.unstubAllGlobals();
  useSettingsStore.setState({ section: null, showMenu: false });
  useAuthStore.setState({ mode: 'carregando', user: null, loginOff: null });
});

const navLabels = () =>
  [...document.querySelectorAll('nav[aria-label="Seções das configurações"] button')].map(
    (b) => b.querySelector('span')?.textContent,
  );
const heading = () => document.getElementById('config-titulo')?.textContent?.trim();

describe('configurações num lugar só', () => {
  it('administrador com login vê todas as seções, agrupadas, e abre em "Minha conta"', async () => {
    useAuthStore.setState({ mode: 'login', user: USER });
    await act(async () => root.render(<SettingsDialog />));
    await act(async () => useSettingsStore.getState().openSettings());
    expect(navLabels()).toEqual([
      'Minha conta',
      'Contas de e-mail',
      'Equipe',
      'Caixas da equipe',
      'Aparência',
      'Integrações',
      'Segurança',
      'Trilha de auditoria',
      'Sobre',
    ]);
    expect(heading()).toBe('Minha conta');
    expect(document.body.textContent).toContain('lucas.mendes');
    // cofre desligado é um alerta: aparece como número ao lado de "Segurança"
    expect(document.querySelector('nav [aria-label$="atenção"]')?.textContent).toBe('1');
  });

  it('corretor não vê "Equipe"; sem login (código de acesso) não há "Minha conta"', async () => {
    useAuthStore.setState({ mode: 'login', user: { ...USER, cargo: 'corretor' } });
    await act(async () => root.render(<SettingsDialog />));
    await act(async () => useSettingsStore.getState().openSettings());
    expect(navLabels()).not.toContain('Equipe');

    await act(async () => useSettingsStore.getState().closeSettings());
    useAuthStore.setState({ mode: 'codigo', user: null });
    await act(async () => useSettingsStore.getState().openSettings());
    expect(navLabels()).not.toContain('Minha conta');
    expect(heading()).toBe('Contas de e-mail');
  });

  it('cada cargo vê só as seções que pode usar (PLT-07)', async () => {
    await act(async () => root.render(<SettingsDialog />));
    const seen = async (cargo: AuthUser['cargo']) => {
      useAuthStore.setState({ mode: 'login', user: { ...USER, cargo } });
      await act(async () => useSettingsStore.getState().openSettings());
      const labels = navLabels();
      await act(async () => useSettingsStore.getState().closeSettings());
      return { equipe: labels.includes('Equipe'), trilha: labels.includes('Trilha de auditoria') };
    };
    expect(await seen('gestor')).toEqual({ equipe: true, trilha: true });
    expect(await seen('corretor')).toEqual({ equipe: false, trilha: false });
    expect(await seen('auditor')).toEqual({ equipe: false, trilha: true });
  });

  it('os atalhos de outras telas abrem a seção certa', async () => {
    useAuthStore.setState({ mode: 'codigo', user: null });
    await act(async () => root.render(<SettingsDialog />));

    await act(async () => useSecurityStore.getState().openCenter());
    expect(heading()).toBe('Segurança');

    await act(async () => useIntegrationsStore.getState().openDialog({ kind: 'new', provider: 'vista' }));
    expect(heading()).toBe('Integrações');

    await act(async () => useAppearanceStore.getState().openDialog('temas'));
    expect(heading()).toBe('Aparência');
    expect(document.querySelector('[role="radiogroup"][aria-label="Modo de cores"]')).not.toBeNull();
  });

  it('trocar de seção pelo menu e fechar', async () => {
    useAuthStore.setState({ mode: 'codigo', user: null });
    await act(async () => root.render(<SettingsDialog />));
    await act(async () => useSettingsStore.getState().openSettings());
    const sobre = [...document.querySelectorAll('nav button')].find((b) => b.textContent?.includes('Sobre'));
    await act(async () => (sobre as HTMLButtonElement).click());
    expect(heading()).toBe('Sobre');
    expect(document.body.textContent).toContain('AGPL-3.0');
    await act(async () => useSettingsStore.getState().closeSettings());
    expect(heading()).toBeUndefined();
  });

  it('sem login da equipe, Equipe e Trilha aparecem desligadas e explicam como ligar', async () => {
    useAuthStore.setState({
      mode: 'codigo',
      user: null,
      loginOff: { motivo: 'banco-indisponivel', detalhe: 'connect ECONNREFUSED 127.0.0.1:5432' },
    });
    await act(async () => root.render(<SettingsDialog />));
    await act(async () => useSettingsStore.getState().openSettings('equipe'));
    expect(navLabels()).toEqual(expect.arrayContaining(['Equipe', 'Trilha de auditoria']));
    expect(
      document.querySelectorAll('nav[aria-label="Seções das configurações"] button span.rounded'),
    ).toHaveLength(3);
    const text = document.body.textContent ?? '';
    expect(text).toContain('depende do login da equipe');
    expect(text).toContain('docker compose --profile equipe up -d');
    expect(text).toContain('ECONNREFUSED 127.0.0.1:5432');
    await act(async () => useSettingsStore.getState().goTo('auditoria'));
    expect(document.body.textContent).toContain('A trilha de auditoria depende do login da equipe');
  });
});
