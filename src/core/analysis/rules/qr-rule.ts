import { registrableDomain } from '../../domain/domain.js';
import { findLookalike } from '../../domain/lookalike.js';
import type { LinkFlag, QrCode } from '../../types.js';
import { throwawayDomainReason } from '../sender-profile.js';
import type { Rule, RuleContext, Signal } from '../types.js';
import { BANK_CHANGE } from './content-rules.js';
import { signalsFor } from './helpers.js';
import { knownLookalikeIndex } from './lookalike-rule.js';
import { NEW_DOMAIN_DAYS } from './new-domain-rule.js';

const FLAG_REASON: Partial<Record<LinkFlag, string>> = {
  ip: 'aponta direto para um número IP',
  'mixed-script': 'usa domínio com alfabetos misturados',
  'generic-host': 'leva a um servidor de hospedagem genérico',
  shortener: 'usa encurtador, que esconde o destino',
};

/** Pede para escanear: o golpe do QR Code ("quishing") tira o link do alcance dos filtros. */
const ASKS_TO_SCAN =
  /\b(escaneie|escaneia|escanear|escaneando|aponte (a )?camera|leia o qr|qr ?code|codigo qr)\b/;

function dangerReason(qr: QrCode, ctx: RuleContext): string | null {
  const link = qr.link!;
  for (const flag of link.flags) if (FLAG_REASON[flag]) return FLAG_REASON[flag]!;
  const lookalike = findLookalike(link.host, knownLookalikeIndex());
  if (lookalike) return `imita «${lookalike.real}»`;
  const throwaway = throwawayDomainReason(link.host);
  if (throwaway) return throwaway;
  const age = ctx.facts.ageDays[registrableDomain(link.host)];
  if (age !== undefined && age < NEW_DOMAIN_DAYS) return `o domínio foi registrado há ${age} dias`;
  return null;
}

const money = (amount: string) => {
  const n = Number(amount);
  return Number.isFinite(n) ? n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : amount;
};

/**
 * QR Code dentro de imagem (SEG-08). O filtro de links não enxerga o destino de um QR Code;
 * aqui ele passa pelas mesmas checagens dos links (IP, hospedagem genérica, imitação, domínio
 * novo). QR de Pix mostra o recebedor para conferir antes de pagar.
 */
export const qrCodeRule: Rule = {
  id: 'qr-code',
  label: 'QR Code em imagem',
  evaluate(ctx) {
    const { email, sender, normalizedContent } = ctx;
    const codes = email.qrCodes ?? [];
    if (!codes.length) return [];
    const s = signalsFor(this.id);
    const out: Signal[] = [];
    const senderOrg = sender.organization;
    const asksToScan = ASKS_TO_SCAN.test(normalizedContent);

    for (const qr of codes.slice(0, 5)) {
      if (qr.pix) {
        const who = [qr.pix.name, qr.pix.city].filter(Boolean).join(', ') || 'recebedor não informado';
        const value = qr.pix.amount ? `, valor ${money(qr.pix.amount)}` : '';
        const key = qr.pix.key ? ` (chave ${qr.pix.key})` : '';
        const text = `QR Code de Pix para ${who}${key}${value}.`;
        out.push(
          sender.isSuspicious
            ? s.danger(
                'phishing',
                25,
                `${text} O remetente tem sinais de falsificação: não pague por este QR Code.`,
              )
            : BANK_CHANGE.test(normalizedContent)
              ? s.danger(
                  'phishing',
                  25,
                  `${text} O e-mail troca o Pix de pagamento: confirme por telefone, com um número que você já tinha, antes de pagar.`,
                )
              : s.warning(
                  'caution',
                  5,
                  `${text} Confira o nome do recebedor no app do banco antes de pagar.`,
                ),
        );
        continue;
      }
      const link = qr.link;
      if (!link?.isWeb || !link.host) {
        out.push(s.info(`QR Code na imagem «${qr.source}» com texto: «${qr.text.slice(0, 80)}».`));
        continue;
      }
      const reason = dangerReason(qr, ctx);
      if (reason) {
        out.push(
          s.danger(
            'phishing',
            30,
            `QR Code na imagem leva a «${link.host}», que ${reason}. Golpes usam QR Code para esconder o link dos filtros.`,
          ),
        );
      } else if (registrableDomain(link.host) !== senderOrg && (asksToScan || sender.isSuspicious)) {
        out.push(
          s.warning(
            'phishing',
            12,
            `O e-mail pede para escanear um QR Code que leva a outro site («${link.host}»), não ao do remetente. Confira antes de abrir no celular.`,
          ),
        );
      } else {
        out.push(s.info(`QR Code na imagem leva a «${link.host}». Veja a aba «Links».`));
      }
    }
    return out;
  },
};
