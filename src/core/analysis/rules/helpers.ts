import type { Signal, SignalCategory, SignalTone } from '../types.js';

/** Fábrica de sinais de uma regra — mantém o `ruleId` consistente. */
export function signalsFor(ruleId: string) {
  const make =
    (tone: SignalTone) =>
    (category: SignalCategory, points: number, message: string): Signal => ({
      ruleId,
      category,
      tone,
      points,
      message,
    });
  return {
    danger: make('danger'),
    warning: make('warning'),
    positive: (message: string): Signal => ({
      ruleId,
      category: 'positive',
      tone: 'positive',
      points: 0,
      message,
    }),
    info: (message: string, tone: SignalTone = 'neutral'): Signal => ({
      ruleId,
      category: 'info',
      tone,
      points: 0,
      message,
    }),
  };
}

export const plural = (n: number, singular: string, pluralForm = singular + 's') =>
  `${n} ${n === 1 ? singular : pluralForm}`;
