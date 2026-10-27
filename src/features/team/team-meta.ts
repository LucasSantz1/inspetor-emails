import { CircleCheckIcon, CircleDotIcon, CircleIcon } from 'lucide-react';
import type { ConversationStatus, Person } from '@/shared/team-api';

/** O que a lista mostra de uma conversa da caixa da equipe. */
export interface TeamRowInfo {
  readonly status: ConversationStatus;
  readonly reaberta: boolean;
  readonly responsavel: Person | null;
  readonly souEu: boolean;
  readonly notas: number;
  readonly mencoes: number;
  readonly respondendo: Person | null;
}

export const STATUS_ICON: Record<ConversationStatus, typeof CircleIcon> = {
  novo: CircleIcon,
  andamento: CircleDotIcon,
  resolvido: CircleCheckIcon,
};

/** Cores neutras (não as de risco): status de atendimento não é alerta de golpe. */
export const STATUS_CLASS: Record<ConversationStatus, string> = {
  novo: 'border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300',
  andamento: 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300',
  resolvido: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300',
};

export const firstName = (p: Person | null | undefined) =>
  (p?.nome ?? '').split(/\s+/)[0] || p?.usuario || '';
