import { useEffect, useRef, useState } from 'react';
import { Loader2Icon, LockKeyholeIcon, TriangleAlertIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { BrandMark } from '@/features/theme/brand-mark';
import { WrongPassphraseError } from '@/storage';
import { useSecurityStore } from '@/state/security-store';

/** Espera crescente depois de 5 erros seguidos (a derivação da chave já leva ~1 s por tentativa). */
const waitFor = (failures: number) => (failures < 5 ? 0 : Math.min(60, 2 ** (failures - 4)));

/**
 * Tela de desbloqueio: aparece antes de qualquer dado quando o cofre está ativo.
 * Nada é lido do banco até a senha abrir a chave.
 */
export function LockScreen() {
  const unlock = useSecurityStore((s) => s.unlock);
  const wipeAll = useSecurityStore((s) => s.wipeAll);
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failures, setFailures] = useState(0);
  const [cooldown, setCooldown] = useState(0);
  const [forgot, setForgot] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const submit = async () => {
    if (!passphrase || busy || cooldown > 0) return;
    setBusy(true);
    setError(null);
    try {
      await unlock(passphrase);
    } catch (e) {
      const next = failures + 1;
      setFailures(next);
      setCooldown(waitFor(next));
      setError(e instanceof WrongPassphraseError ? 'Senha incorreta.' : 'Não foi possível abrir o cofre.');
      setPassphrase('');
      setTimeout(() => inputRef.current?.focus(), 0);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="bg-muted/40 flex min-h-svh items-center justify-center p-4">
      <div className="bg-card w-full max-w-sm space-y-5 rounded-xl border p-6 shadow-sm">
        <BrandMark />
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 text-lg font-semibold">
            <LockKeyholeIcon className="size-5" aria-hidden /> Inspetor bloqueado
          </h1>
          <p className="text-muted-foreground text-sm">
            Os e-mails e senhas deste navegador estão cifrados. Digite a senha do cofre para abrir.
          </p>
        </div>

        {!forgot ? (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="cofre-senha">Senha do cofre</Label>
              <Input
                ref={inputRef}
                id="cofre-senha"
                type="password"
                autoComplete="current-password"
                autoFocus
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                aria-invalid={!!error}
                aria-describedby={error ? 'cofre-erro' : undefined}
              />
            </div>
            {error && (
              <p id="cofre-erro" role="alert" className="text-destructive text-sm">
                {error}
                {cooldown > 0 && ` Aguarde ${cooldown} s para tentar de novo.`}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={!passphrase || busy || cooldown > 0}>
              {busy && <Loader2Icon className="animate-spin" />} Desbloquear
            </Button>
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground w-full text-center text-xs underline-offset-2 hover:underline"
              onClick={() => setForgot(true)}
            >
              Esqueci a senha
            </button>
          </form>
        ) : (
          <div className="space-y-3">
            <p className="risk-golpe flex gap-2 rounded-md bg-(--cs) p-3 text-sm">
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-(--ci)" aria-hidden />
              <span>
                Sem a senha não há como decifrar. A saída é <strong>apagar os dados deste navegador</strong>:
                os e-mails das contas voltam ao sincronizar de novo, mas as análises de arquivos e as senhas
                salvas se perdem. Nada muda nos servidores de e-mail.
              </span>
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="cofre-apagar">Digite APAGAR para confirmar</Label>
              <Input id="cofre-apagar" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => setForgot(false)}>
                Voltar
              </Button>
              <Button
                variant="destructive"
                className="flex-1"
                disabled={confirmText.trim().toUpperCase() !== 'APAGAR'}
                onClick={() => void wipeAll()}
              >
                Apagar e recomeçar
              </Button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
