import { openDB } from 'idb';
import { IndexedDbFolderRepository } from './indexeddb-repository';
import {
  VaultLockedError,
  WrongPassphraseError,
  changeVaultPassphrase,
  createVault,
  passphraseProblem,
  passphraseStrength,
  seal,
  unlockVault,
  unseal,
} from './vault';

const FAST = 1_000; // iterações reduzidas só nos testes (produção: 600.000)
const SENHA = 'cavalo-azul-bateria-7';
let n = 0;
const enc = new TextEncoder();
const dec = new TextDecoder();

function setup() {
  const name = `cofre-${++n}`;
  return { name, repo: new IndexedDbFolderRepository(name, { kdfIterations: FAST }) };
}

/** Lê o banco cru, como faria quem copiou o perfil do navegador. */
async function rawDump(name: string): Promise<string> {
  const db = await openDB(name);
  const parts: string[] = [];
  for (const store of ['messages', 'accounts', 'integrations']) {
    for (const v of await db.getAll(store)) {
      parts.push(JSON.stringify(v));
      if (v.raw) parts.push(dec.decode(v.raw));
    }
  }
  db.close();
  return parts.join('\n');
}

const account = {
  label: 'Contato',
  displayName: 'Empresa',
  email: 'contato@empresa.test',
  protocol: 'imap' as const,
  imap: { host: 'mail.empresa.test', port: 993, secure: true, user: 'contato@empresa.test' },
  smtp: { host: 'mail.empresa.test', port: 465, secure: true, user: 'contato@empresa.test' },
  allowInvalidCertificate: false,
};

describe('cofre · criptografia', () => {
  it('cria, abre com a senha certa e recusa a errada', async () => {
    const { record, dataKey } = await createVault(SENHA, FAST);
    expect(dataKey.extractable).toBe(false);
    const sealed = await seal(dataKey, enc.encode('segredo').buffer as ArrayBuffer);
    const again = await unlockVault(record, SENHA);
    expect(dec.decode(await unseal(again, sealed))).toBe('segredo');
    await expect(unlockVault(record, 'outra-senha-qualquer')).rejects.toBeInstanceOf(WrongPassphraseError);
  });

  it('troca a senha sem recifrar os dados', async () => {
    const { record, dataKey } = await createVault(SENHA, FAST);
    const sealed = await seal(dataKey, enc.encode('x').buffer as ArrayBuffer);
    const updated = await changeVaultPassphrase(record, SENHA, 'nova-frase-bem-longa-9');
    await expect(unlockVault(updated, SENHA)).rejects.toBeInstanceOf(WrongPassphraseError);
    expect(dec.decode(await unseal(await unlockVault(updated, 'nova-frase-bem-longa-9'), sealed))).toBe('x');
    await expect(
      changeVaultPassphrase(record, 'errada-errada', 'nova-frase-bem-longa-9'),
    ).rejects.toBeInstanceOf(WrongPassphraseError);
  });

  it('exige senha razoável', () => {
    expect(passphraseProblem('curta')).toMatch(/10 caracteres/);
    expect(passphraseProblem('aaaaaaaaaaaa')).toMatch(/poucos caracteres/);
    expect(passphraseProblem('1234567890')).toMatch(/comum|poucos/);
    expect(passphraseProblem(SENHA)).toBeNull();
    expect(passphraseStrength('curta')).toBe(0);
    expect(passphraseStrength('Cavalo-Azul-Bateria-Grampo-77')).toBeGreaterThanOrEqual(3);
  });
});

describe('cofre · dados do navegador', () => {
  it('ativar cifra senhas, chaves de CRM e o conteúdo dos e-mails já guardados', async () => {
    const { name, repo } = setup();
    await repo.saveAccount({ ...account, password: 'senha-do-email-123' });
    await repo.saveIntegration({
      provider: 'hubspot',
      label: 'HubSpot',
      settings: {},
      secrets: { token: 'tok-crm-xyz' },
    });
    const folder = await repo.createFolder('Análise');
    await repo.addMessages(folder.id, [
      { fileName: 'a.eml', bytes: enc.encode('From: a@b\r\n\r\nCPF 123.456.789-00'), sha256: 'h1' },
    ]);
    expect(await rawDump(name)).toContain('CPF 123.456.789-00');

    const progress: number[] = [];
    await repo.enableVault(SENHA, (done) => progress.push(done));
    expect(progress.at(-1)).toBe(1);
    const dump = await rawDump(name);
    expect(dump).not.toContain('CPF 123.456.789-00');
    expect(await repo.vaultStatus()).toEqual({ enabled: true, unlocked: true });

    // Desbloqueado: tudo funciona como antes.
    const [msg] = await repo.listMessages(folder.id);
    expect(dec.decode(msg!.raw)).toContain('CPF 123.456.789-00');
    expect(msg!.sealedIv).toBeUndefined();
    const [acc] = await repo.listAccounts();
    expect(await repo.readPassword(acc!)).toBe('senha-do-email-123');
    const [integ] = await repo.listIntegrations();
    expect(await repo.readIntegrationSecrets(integ!)).toEqual({ token: 'tok-crm-xyz' });

    // A chave antiga (sem senha) não existe mais.
    const db = await openDB(name);
    expect(await db.get('keys', 'contas')).toBeUndefined();
    db.close();
  });

  it('bloqueado, nada é lido nem gravado; a senha certa libera de novo', async () => {
    const { repo } = setup();
    await repo.saveAccount({ ...account, password: 'p1' });
    const folder = await repo.createFolder('F');
    await repo.addMessages(folder.id, [
      { fileName: 'a.eml', bytes: enc.encode('From: x\r\n\r\noi'), sha256: 'h' },
    ]);
    await repo.enableVault(SENHA);
    repo.lockVault();
    expect(await repo.vaultStatus()).toEqual({ enabled: true, unlocked: false });
    await expect(repo.listMessages(folder.id)).rejects.toBeInstanceOf(VaultLockedError);
    const [acc] = await repo.listAccounts();
    await expect(repo.readPassword(acc!)).rejects.toBeInstanceOf(VaultLockedError);
    await expect(
      repo.addMessages(folder.id, [{ fileName: 'b.eml', bytes: enc.encode('x'), sha256: 'h2' }]),
    ).rejects.toBeInstanceOf(VaultLockedError);
    await expect(repo.unlockVault('senha-errada-123')).rejects.toBeInstanceOf(WrongPassphraseError);
    await repo.unlockVault(SENHA);
    expect(await repo.listMessages(folder.id)).toHaveLength(1);
  });

  it('e-mails novos já entram cifrados, e o cofre sobrevive a reabrir o navegador', async () => {
    const { name, repo } = setup();
    await repo.enableVault(SENHA);
    const folder = await repo.createFolder('F');
    await repo.addMessages(folder.id, [
      { fileName: 'n.eml', bytes: enc.encode('From: x\r\n\r\nsigiloso'), sha256: 'h' },
    ]);
    expect(await rawDump(name)).not.toContain('sigiloso');
    await repo.close();
    const reopened = new IndexedDbFolderRepository(name, { kdfIterations: FAST });
    expect(await reopened.vaultStatus()).toEqual({ enabled: true, unlocked: false });
    await reopened.unlockVault(SENHA);
    const [m] = await reopened.listMessages(folder.id);
    expect(dec.decode(m!.raw)).toContain('sigiloso');
  });

  it('resume a área guardada e apaga análises antigas (minimização)', async () => {
    const { repo } = setup();
    const old = await repo.createFolder('Antiga');
    const fresh = await repo.createFolder('Nova');
    await repo.addMessages(old.id, [{ fileName: 'a.eml', bytes: enc.encode('x'.repeat(100)), sha256: 'a' }]);
    const summary = await repo.storageSummary();
    expect(summary).toMatchObject({ fileFolders: 2, messages: 1, bytes: 100, sealedMessages: 0 });
    const removed = await repo.deleteFileFoldersOlderThan(90, Date.now() + 100 * 86_400_000);
    expect(removed).toBe(2);
    expect(await repo.getFolder(fresh.id)).toBeUndefined();
  });
});

describe('ordem das listas', () => {
  it('integrações criadas no mesmo milissegundo saem sempre na mesma ordem (pelo nome)', async () => {
    const { repo } = setup();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    try {
      for (const label of ['Pipedrive', 'HubSpot', 'Agendor'])
        await repo.saveIntegration({ provider: 'hubspot', label, settings: {}, secrets: {} });
    } finally {
      now.mockRestore();
    }
    expect((await repo.listIntegrations()).map((i) => i.label)).toEqual(['Agendor', 'HubSpot', 'Pipedrive']);
  });
});
