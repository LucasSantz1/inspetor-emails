import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { openDB } from 'idb';
import { securityChecks } from '@/services/security/checks';
import { wipeBrowserData } from '@/services/security/wipe';
import { IndexedDbFolderRepository, vaultRepository, type MailAccount } from '@/storage';
import { useSecurityStore } from '@/state/security-store';
import { LockScreen } from './lock-screen';
import { SettingsDialog } from '@/features/settings/settings-dialog';
import { useAutoLock } from './use-auto-lock';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function type(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
const button = (text: string) =>
  [...document.querySelectorAll('button')].find((b) =>
    b.textContent?.trim().startsWith(text),
  ) as HTMLButtonElement;

async function waitUntil(cond: () => boolean, ms = 8000) {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('tempo esgotado');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
  }
}

const account = (over: Partial<MailAccount> = {}): MailAccount =>
  ({
    id: '1',
    label: 'Contato',
    displayName: '',
    email: 'contato@empresa.test',
    imap: { host: 'x', port: 993, secure: true, user: 'u' },
    smtp: { host: 'x', port: 465, secure: true, user: 'u' },
    allowInvalidCertificate: false,
    secret: { iv: '', data: '' },
    createdAt: 0,
    updatedAt: 0,
    ...over,
  }) as MailAccount;

describe('central de segurança · situação', () => {
  it('aponta cofre desligado, certificado inválido e CRM sem https', () => {
    const checks = securityChecks({
      vault: { enabled: false, unlocked: false },
      accounts: [account({ allowInvalidCertificate: true })],
      integrations: [
        {
          id: 'v',
          provider: 'vista',
          label: 'Vista',
          settings: { host: 'http://x.vistahost.com.br' },
          secret: null,
          secretKeys: [],
          createdAt: 0,
          updatedAt: 0,
        },
      ],
      accessCodeSaved: true,
      summary: { fileFolders: 1, accountFolders: 2, messages: 10, sealedMessages: 0, bytes: 2048 },
      autoLockMinutes: 15,
    });
    expect(checks.filter((c) => c.level === 'alerta').map((c) => c.id)).toEqual([
      'cofre',
      'certificado',
      'crm-http',
    ]);
    expect(checks[0]!.level).toBe('alerta');
  });

  it('com cofre e tudo certo, não há alertas', () => {
    const checks = securityChecks({
      vault: { enabled: true, unlocked: true },
      accounts: [account()],
      integrations: [],
      accessCodeSaved: false,
      summary: null,
      autoLockMinutes: 15,
    });
    expect(checks.some((c) => c.level === 'alerta')).toBe(false);
    expect(checks.find((c) => c.id === 'cofre')?.detail).toContain('15 min');
  });
});

describe('central de segurança · tela', () => {
  let root: Root;
  let el: HTMLDivElement;
  beforeEach(() => {
    el = document.createElement('div');
    document.body.appendChild(el);
    root = createRoot(el);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    el.remove();
  });

  it('ativa o cofre pela tela e depois desbloqueia pela tela de bloqueio', async () => {
    await act(async () => useSecurityStore.getState().init());
    await act(async () => root.render(<SettingsDialog />));
    await act(async () => useSecurityStore.getState().openCenter());
    expect(document.body.textContent).toContain('Dados do navegador sem senha');

    await act(async () =>
      type(document.getElementById('cofre-nova') as HTMLInputElement, 'cavalo-azul-bateria-7'),
    );
    await act(async () =>
      type(document.getElementById('cofre-confirma') as HTMLInputElement, 'cavalo-azul-bateria-7'),
    );
    expect(button('Ativar cofre').disabled).toBe(true); // falta confirmar que entendeu
    await act(async () => (document.querySelector('[role="checkbox"]') as HTMLButtonElement).click());
    await act(async () => button('Ativar cofre').click());
    await waitUntil(() => !!useSecurityStore.getState().vault?.enabled);
    await waitUntil(() => !!document.body.textContent?.includes('Bloquear agora'));

    // Simula a aba reaberta: chave fora da memória.
    vaultRepository.lockVault();
    await act(async () => useSecurityStore.getState().init());
    await act(async () => root.render(<LockScreen />));
    const input = document.getElementById('cofre-senha') as HTMLInputElement;
    await act(async () => type(input, 'senha-errada-qualquer'));
    await act(async () => button('Desbloquear').click());
    await waitUntil(() => !!document.querySelector('[role="alert"]'));
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Senha incorreta');
    await act(async () =>
      type(document.getElementById('cofre-senha') as HTMLInputElement, 'cavalo-azul-bateria-7'),
    );
    await act(async () => button('Desbloquear').click());
    await waitUntil(() => !!useSecurityStore.getState().vault?.unlocked);
  }, 30_000);
});

describe('bloqueio automático', () => {
  it('bloqueia depois do tempo sem uso e não antes', async () => {
    let t = 0;
    const lockNow = vi.fn();
    useSecurityStore.setState({ vault: { enabled: true, unlocked: true }, autoLockMinutes: 5, lockNow });
    function Probe() {
      useAutoLock(() => t);
      return null;
    }
    const el = document.createElement('div');
    const root = createRoot(el);
    await act(async () => root.render(<Probe />));
    t = 4 * 60_000;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(lockNow).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('keydown')); // atividade zera o relógio
    t = 8 * 60_000;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(lockNow).not.toHaveBeenCalled();
    t = 9 * 60_000 + 1;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(lockNow).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());
  });
});

describe('apagar tudo deste navegador', () => {
  it('remove o banco local e as preferências do app, sem tocar no resto', async () => {
    const name = 'apagar-teste';
    const repo = new IndexedDbFolderRepository(name, { kdfIterations: 1000 });
    await repo.createFolder('x');
    localStorage.setItem('inspetor:tema', 'escuro');
    localStorage.setItem('inspetor:codigo-acesso', 'segredo');
    localStorage.setItem('outro-app', 'fica');
    await wipeBrowserData(repo, name);
    expect(localStorage.getItem('inspetor:tema')).toBeNull();
    expect(localStorage.getItem('inspetor:codigo-acesso')).toBeNull();
    expect(localStorage.getItem('outro-app')).toBe('fica');
    const db = await openDB(name);
    expect([...db.objectStoreNames]).toEqual([]);
    db.close();
  });
});
