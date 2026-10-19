import { useEffect } from 'react';
import { useFoldersStore } from '@/state/folders-store';

const PREFIX = '#/pasta/';
const folderFromHash = () =>
  location.hash.startsWith(PREFIX) ? decodeURIComponent(location.hash.slice(PREFIX.length)) : null;

/**
 * Sincroniza a pasta aberta com a URL (#/pasta/<id>), permitindo voltar/avançar
 * no navegador e recarregar a página sem perder a pasta aberta.
 */
export function useHashRoute() {
  const foldersLoaded = useFoldersStore((s) => s.foldersLoaded);
  const activeFolderId = useFoldersStore((s) => s.activeFolderId);
  const openFolder = useFoldersStore((s) => s.openFolder);

  useEffect(() => {
    if (!foldersLoaded) return;
    void openFolder(folderFromHash());
    const onHash = () => void openFolder(folderFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [foldersLoaded, openFolder]);

  useEffect(() => {
    if (!foldersLoaded) return;
    const target = activeFolderId ? PREFIX + encodeURIComponent(activeFolderId) : '';
    if (location.hash !== target) {
      history.pushState(null, '', target || location.pathname + location.search);
    }
  }, [activeFolderId, foldersLoaded]);
}
