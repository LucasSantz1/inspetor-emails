import type { RiskLevel } from './types.js';

export interface RiskLevelInfo {
  readonly id: RiskLevel;
  /** Rótulo completo, ex.: "Provável golpe (phishing)". */
  readonly label: string;
  /** Rótulo curto para etiquetas e gráficos. */
  readonly shortLabel: string;
  /** Plural para filtros e cartões. */
  readonly pluralLabel: string;
  /** Orientação ao usuário. */
  readonly advice: string;
  /** Ordem do mais grave (0) ao menos grave. */
  readonly severity: number;
}

export const RISK_LEVELS: Readonly<Record<RiskLevel, RiskLevelInfo>> = {
  golpe: {
    id: 'golpe',
    label: 'Provável golpe (phishing)',
    shortLabel: 'Golpe',
    pluralLabel: 'Golpes',
    advice:
      'Vários sinais clássicos de golpe. Não clique em links, não abra anexos e não informe dados. Exclua ou marque como phishing.',
    severity: 0,
  },
  suspeito: {
    id: 'suspeito',
    label: 'Suspeito',
    shortLabel: 'Suspeito',
    pluralLabel: 'Suspeitos',
    advice:
      'Há sinais que merecem desconfiança. Confirme o remetente por outro canal (site ou telefone oficial) antes de clicar ou responder.',
    severity: 1,
  },
  spam: {
    id: 'spam',
    label: 'Spam / propaganda indesejada',
    shortLabel: 'Spam',
    pluralLabel: 'Spam',
    advice:
      'Parece mensagem em massa não solicitada. Em geral não é perigosa, mas não clique em links nem compre nada por ela.',
    severity: 2,
  },
  atencao: {
    id: 'atencao',
    label: 'Atenção',
    shortLabel: 'Atenção',
    pluralLabel: 'Atenção',
    advice: 'Alguns sinais de alerta isolados. Provavelmente legítimo, mas vale conferir os pontos abaixo.',
    severity: 3,
  },
  ok: {
    id: 'ok',
    label: 'Sem sinais de risco',
    shortLabel: 'Normal',
    pluralLabel: 'Normais',
    advice:
      'As verificações automáticas não encontraram sinais relevantes. Isso não é garantia: desconfie sempre de pedidos de senha, dados ou dinheiro.',
    severity: 4,
  },
};

export const RISK_LEVEL_ORDER: readonly RiskLevel[] = ['golpe', 'suspeito', 'spam', 'atencao', 'ok'];

/** Níveis que contam como "problema" (para listas de arquivos suspeitos). */
export const FLAGGED_LEVELS: readonly RiskLevel[] = ['golpe', 'suspeito', 'spam'];
