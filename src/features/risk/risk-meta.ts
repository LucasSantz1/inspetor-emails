import {
  CircleAlertIcon,
  MegaphoneIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  TriangleAlertIcon,
  type LucideIcon,
} from 'lucide-react';
import type { RiskLevel } from '@/core';

export const RISK_ICON: Record<RiskLevel, LucideIcon> = {
  golpe: ShieldAlertIcon,
  suspeito: TriangleAlertIcon,
  spam: MegaphoneIcon,
  atencao: CircleAlertIcon,
  ok: ShieldCheckIcon,
};

/** Classe utilitária que define as variáveis --c / --cs / --ci do nível. */
export const riskClass = (level: RiskLevel) => `risk-${level}`;

/** Cor CSS do nível (para gráficos SVG). */
export const riskColor = (level: RiskLevel) => `var(--risk-${level})`;
