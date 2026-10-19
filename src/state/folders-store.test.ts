import { buildEml } from '@/test/eml-builder';
import { IndexedDbFolderRepository } from '@/storage';
import { createFoldersStore } from './folders-store';

let n = 0;
const makeStore = () => createFoldersStore(new IndexedDbFolderRepository(`store-${++n}`));
const emlFile = (name: string, from: string, subject: string, text = 'Olá') =>
  new File([buildEml({ from, subject, text }) as BlobPart], name);

describe('folders-store', () => {
  it('importar sem pasta ativa cria uma pasta nova, abre e analisa', async () => {
    const store = makeStore();
    await store.getState().loadFolders();
    const summary = await store
      .getState()
      .importFiles([
        emlFile(
          '1.eml',
          'Comunicado | Bradesco <x@ciacontabil2.com>',
          'Recadastro TOKEN 1',
          'Atualize seus dados cadastrais',
        ),
        emlFile('2.eml', 'Meta <noreply@facebookmail.com>', 'Aviso'),
        new File(['não é e-mail'], 'nota.txt'),
      ]);
    const s = store.getState();
    expect(summary.added).toBe(2);
    expect(summary.rejected).toEqual([{ name: 'nota.txt', reason: 'não parece um e-mail' }]);
    expect(s.activeFolderId).toBe(summary.folderId);
    expect(s.status).toBe('ready');
    expect(s.emails).toHaveLength(2);
    expect(s.folders[0]!.levelCounts).toEqual({ golpe: 1, ok: 1 });
    expect(s.folders[0]!.title).toMatch(/^Lote de /);
  });

  it('reimportar o mesmo arquivo na mesma pasta é ignorado como duplicado', async () => {
    const store = makeStore();
    const f = emlFile('a.eml', 'a@ex.com', 'Oi');
    const { folderId } = await store.getState().importFiles([f]);
    const again = await store.getState().importFiles([emlFile('a-copia.eml', 'a@ex.com', 'Oi')], folderId);
    expect(again.added).toBe(0);
    expect(again.duplicates).toEqual(['a-copia.eml']);
  });

  it('renomeia, fixa e exclui pastas', async () => {
    const store = makeStore();
    const folder = await store.getState().createFolder('Antigo');
    await store.getState().openFolder(folder.id);
    await store.getState().renameFolder(folder.id, 'Clientes outubro');
    expect(store.getState().folders[0]!.title).toBe('Clientes outubro');
    await store.getState().togglePinned(folder.id);
    expect(store.getState().folders[0]!.pinned).toBe(true);
    await store.getState().deleteFolder(folder.id);
    expect(store.getState().folders).toEqual([]);
    expect(store.getState().activeFolderId).toBeNull();
  });

  it('remove um e-mail e atualiza o resumo', async () => {
    const store = makeStore();
    await store
      .getState()
      .importFiles([emlFile('1.eml', 'a@ex.com', 'Um'), emlFile('2.eml', 'b@ex.com', 'Dois')]);
    await store.getState().removeEmail(store.getState().emails[0]!.id);
    expect(store.getState().emails).toHaveLength(1);
    expect(store.getState().folders[0]!.messageCount).toBe(1);
  });
});
