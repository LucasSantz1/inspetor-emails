/** Quem está usando o app (login da equipe): nome, cargo, "Equipe" e "Minha conta". */
import { CircleUserRoundIcon, UsersIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuthStore } from '@/state/auth-store';

export function UserBar() {
  const user = useAuthStore((s) => s.user);
  const openTeam = useAuthStore((s) => s.openTeam);
  const openProfile = useAuthStore((s) => s.openProfile);
  if (!user) return null;
  return (
    <div className="border-sidebar-border flex items-center gap-2 border-t px-4 py-2.5">
      <span
        className="bg-primary text-primary-foreground flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
        aria-hidden
      >
        {user.nome.trim().charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1 text-xs leading-snug">
        <p className="truncate font-medium">{user.nome}</p>
        <p className="text-muted-foreground truncate">{user.empresa}</p>
      </div>
      {user.cargo === 'admin' && (
        <Button variant="ghost" size="icon-sm" aria-label="Equipe" title="Equipe" onClick={openTeam}>
          <UsersIcon />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Minha conta"
        title="Minha conta"
        onClick={openProfile}
      >
        <CircleUserRoundIcon />
      </Button>
    </div>
  );
}
