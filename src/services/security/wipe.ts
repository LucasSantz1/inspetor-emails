import { DB_NAME, type VaultRepository } from '@/storage';

/**
 * Apaga tudo o que o Inspetor guardou NESTE navegador: e-mails, análises, contas e senhas,
 * integrações, cofre, tema e código de acesso (LGPD art. 16 — eliminação; art. 18, VI).
 * Não mexe em nada nos servidores de e-mail nem no CRM.
 */
export async function wipeBrowserData(repo: VaultRepository, dbName = DB_NAME): Promise<void> {
  await repo.close();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(dbName);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Não foi possível apagar o banco local.'));
    // Outra aba aberta segura o banco; ele é apagado quando ela fechar.
    req.onblocked = () => resolve();
  });
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith('inspetor:')) keys.push(k);
    }
    for (const k of keys) localStorage.removeItem(k);
    sessionStorage.clear();
  } catch {
    /* armazenamento indisponível */
  }
}
