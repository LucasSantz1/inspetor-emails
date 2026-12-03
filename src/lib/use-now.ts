import { useEffect, useState } from 'react';

/**
 * Hora atual (ms) para a tela, atualizada a cada `intervalMs`. Ler `Date.now()` direto durante a
 * renderização deixa o resultado preso à última renderização; assim, um prazo vence na tela sozinho.
 */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
