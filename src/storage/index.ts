import { IndexedDbFolderRepository } from './indexeddb-repository';
import type { AccountRepository, FolderRepository, IntegrationRepository, VaultRepository } from './types';

export type * from './types';
export { IndexedDbFolderRepository, FolderNotFoundError } from './indexeddb-repository';

/** Instância usada pelo app. Troque aqui para outra implementação (ex.: nuvem). */
const repository = new IndexedDbFolderRepository();
export const folderRepository: FolderRepository = repository;
export const accountRepository: AccountRepository = repository;
export const integrationRepository: IntegrationRepository = repository;
export const vaultRepository: VaultRepository = repository;
export { DB_NAME } from './indexeddb-repository';
export { VaultLockedError, WrongPassphraseError } from './vault';
