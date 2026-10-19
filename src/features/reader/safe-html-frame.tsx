import { useMemo, useRef, useState } from 'react';
import { sanitizeEmailHtml } from './sanitize-html';

const MIN_HEIGHT = 320;
const MAX_HEIGHT = 20_000;

/**
 * Renderiza o HTML do e-mail num iframe isolado. `sandbox` sem `allow-scripts`
 * impede qualquer execução; `allow-same-origin` só serve para medir a altura.
 */
export function SafeHtmlFrame({ html, allowRemoteImages }: { html: string; allowRemoteImages: boolean }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(MIN_HEIGHT);
  const srcDoc = useMemo(() => sanitizeEmailHtml(html, { allowRemoteImages }), [html, allowRemoteImages]);

  const measure = () => {
    try {
      const doc = ref.current?.contentDocument;
      if (doc) setHeight(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, doc.documentElement.scrollHeight + 8)));
    } catch {
      setHeight(800);
    }
  };

  return (
    <iframe
      ref={ref}
      title="Conteúdo do e-mail"
      sandbox="allow-same-origin"
      referrerPolicy="no-referrer"
      srcDoc={srcDoc}
      onLoad={() => {
        measure();
        // imagens embutidas podem mudar a altura após o carregamento
        setTimeout(measure, 300);
      }}
      style={{ height }}
      className="block w-full rounded-lg border bg-white"
    />
  );
}
