import { useEffect } from 'react';
import { useSecurityStore } from '@/state/security-store';

const ACTIVITY = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

/**
 * Bloqueia o cofre depois de N minutos sem uso (ou ao voltar para a aba depois desse tempo).
 * ISO/IEC 27002:2022 8.5 e 7.7 (tela limpa) · OWASP ASVS 5.0 V7 (tempo de sessão).
 */
export function useAutoLock(now: () => number = Date.now) {
  const unlocked = useSecurityStore((s) => s.vault?.enabled && s.vault.unlocked);
  const minutes = useSecurityStore((s) => s.autoLockMinutes);
  const lockNow = useSecurityStore((s) => s.lockNow);

  useEffect(() => {
    if (!unlocked || minutes <= 0) return;
    const limit = minutes * 60_000;
    let last = now();
    const touch = () => {
      last = now();
    };
    const check = () => {
      if (now() - last >= limit) lockNow();
    };
    for (const e of ACTIVITY) window.addEventListener(e, touch, { passive: true });
    document.addEventListener('visibilitychange', check);
    const timer = window.setInterval(check, 15_000);
    return () => {
      for (const e of ACTIVITY) window.removeEventListener(e, touch);
      document.removeEventListener('visibilitychange', check);
      window.clearInterval(timer);
    };
  }, [unlocked, minutes, lockNow, now]);
}
