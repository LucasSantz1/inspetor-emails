/**
 * Avisos antes de enviar (SEG-04): anexo citado e esquecido, e destinatário com domínio
 * parecido com o de alguém conhecido (letra trocada) — o erro que manda contrato, boleto ou
 * documento de cliente para um golpista.
 */
import { buildLookalikeIndex, findLookalike } from '@/core/domain/lookalike';
import { LOOKALIKE_TARGETS } from '@/core/analysis/lexicon';
import { normalizeText, type SignalHighlight } from '@/core';

export interface SendWarning {
  readonly id: 'anexo-esquecido' | 'destinatario-parecido' | 'resposta-duplicada';
  readonly message: string;
  readonly highlight?: SignalHighlight;
}

const MENTIONS_ATTACHMENT =
  /\b(segue[m]? (o |a |os |as )?(em )?anexos?|em anexo|anexei|anexad[oa]s?|anexo (o|a|os|as|segue)|conforme anexo|arquivos? anexos?|vai anexo|envio (em )?anexo|estou anexando|attached|attachment|please find attached)\b/;

/** Só o texto novo: corta a citação da mensagem respondida. */
export function newTextOf(body: string): string {
  const lines: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*>/.test(line)) break;
    if (/^\s*(em|on)\s.+(escreveu|wrote)\s*:?\s*$/i.test(line)) break;
    if (/^\s*-{2,}\s*(mensagem original|original message|mensagem encaminhada|forwarded message)/i.test(line))
      break;
    lines.push(line);
  }
  return lines.join('\n');
}

export function mentionsAttachment(body: string): boolean {
  return MENTIONS_ATTACHMENT.test(normalizeText(newTextOf(body)));
}

const ADDRESS = /[\w.+-]+@([\w-]+(?:\.[\w-]+)+)/g;

export function recipientDomains(...fields: string[]): string[] {
  const out = new Set<string>();
  for (const f of fields) for (const m of f.matchAll(ADDRESS)) out.add(m[1]!.toLowerCase());
  return [...out];
}

export interface SendCheckInput {
  readonly body: string;
  readonly attachmentCount: number;
  readonly to: string;
  readonly cc?: string;
  readonly bcc?: string;
  /** Domínios de quem a pessoa conhece: as próprias contas, remetentes confiáveis, a mensagem respondida. */
  readonly knownDomains: readonly string[];
}

export function sendWarnings(input: SendCheckInput): SendWarning[] {
  const out: SendWarning[] = [];
  if (!input.attachmentCount && mentionsAttachment(input.body)) {
    out.push({
      id: 'anexo-esquecido',
      message: 'O texto fala em anexo, mas nenhum arquivo foi anexado.',
    });
  }
  const index = buildLookalikeIndex([...input.knownDomains, ...LOOKALIKE_TARGETS]);
  for (const domain of recipientDomains(input.to, input.cc ?? '', input.bcc ?? '')) {
    const m = findLookalike(domain, index);
    if (m) {
      out.push({
        id: 'destinatario-parecido',
        message: `Destinatário estranho: ${m.summary} Confira o endereço antes de enviar.`,
        highlight: { shown: m.shown, real: m.real, parts: m.parts },
      });
    }
  }
  return out;
}
