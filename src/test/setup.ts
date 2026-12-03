import 'fake-indexeddb/auto';

// Node 25+ tem localStorage e sessionStorage próprios (Web Storage do Node), que ficam vazios
// (`undefined`) sem a opção --localstorage-file e escondem os do jsdom nos testes. Usa os do jsdom,
// como no navegador.
const jsdom = (globalThis as { jsdom?: { window: Window } }).jsdom;
if (jsdom)
  for (const key of ['localStorage', 'sessionStorage'] as const)
    if (!globalThis[key])
      Object.defineProperty(globalThis, key, {
        configurable: true,
        get: () => jsdom.window[key],
      });

// O jsdom não implementa Blob.arrayBuffer (todos os navegadores modernos implementam).
if (typeof Blob !== 'undefined' && !Blob.prototype.arrayBuffer) {
  Blob.prototype.arrayBuffer = function arrayBuffer(this: Blob): Promise<ArrayBuffer> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(this);
    });
  };
}

// O jsdom não tem ResizeObserver (usado por alguns componentes do Radix).
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

// Nem matchMedia (usado pelo tema claro/escuro).
if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
}
