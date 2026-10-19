import { registrableDomain } from '../../domain/domain.js';
import type { LinkFlag } from '../../types.js';
import { readServerSpam } from '../headers-facts.js';
import {
  ARCHIVE_EXTENSIONS,
  CREDENTIAL_HARVEST_EXTENSIONS,
  DANGEROUS_EXTENSIONS,
  DATA_LURE_TERMS,
  DOCUMENT_EXTENSIONS,
  DOCUMENT_LURE_TERMS,
  MACRO_EXTENSIONS,
  URGENCY_TERMS,
} from '../lexicon.js';
import { findTerms } from '../text.js';
import type { Rule, Signal } from '../types.js';
import { plural, signalsFor } from './helpers.js';

export const linksRule: Rule = {
  id: 'links',
  label: 'Links enganosos',
  evaluate({ email, sender }) {
    const s = signalsFor(this.id);
    const links = email.links;
    const out: Signal[] = [];
    if (links.length) {
      const count = (flag: LinkFlag) => links.filter((l) => l.flags.includes(flag)).length;
      const mismatch = count('text-mismatch');
      const ip = count('ip');
      const mixed = count('mixed-script');
      const generic = count('generic-host');
      const shortener = count('shortener');
      if (mismatch && !sender.isBulk)
        out.push(
          s.danger(
            'phishing',
            30,
            `${plural(mismatch, 'link')} mostram um endereço na tela mas levam para OUTRO site.`,
          ),
        );
      else if (mismatch)
        out.push(
          s.warning(
            'caution',
            8,
            `${plural(mismatch, 'link')} mostram um endereço na tela mas passam por outro site (comum em newsletters com rastreamento de cliques).`,
          ),
        );
      if (ip)
        out.push(
          s.danger(
            'phishing',
            25,
            `${plural(ip, 'link')} apontam direto para um número IP (comum em golpes).`,
          ),
        );
      if (mixed)
        out.push(s.danger('phishing', 40, `${plural(mixed, 'link')} usam domínio com alfabetos misturados.`));
      if (generic && !sender.isBulk)
        out.push(
          s.danger(
            'phishing',
            25,
            `${plural(generic, 'link')} levam a um servidor de hospedagem genérico (sem nome de empresa), usado para páginas e arquivos falsos.`,
          ),
        );
      else if (generic)
        out.push(
          s.warning('caution', 8, `${plural(generic, 'link')} levam a um servidor de hospedagem genérico.`),
        );
      if (shortener)
        out.push(
          s.warning('spam', 10, `${plural(shortener, 'link')} usam encurtador (escondem o destino real).`),
        );
      const domains = new Set(links.filter((l) => l.host).map((l) => registrableDomain(l.host)));
      out.push(
        s.info(
          `${plural(links.length, 'link')} no e-mail, para ${plural(domains.size, 'domínio')} diferente(s). Veja a aba «Links».`,
        ),
      );
    }
    if (email.trackingPixelCount) {
      out.push(
        s.info(
          `${plural(email.trackingPixelCount, 'imagem', 'imagens')} de rastreamento (1 pixel) — bloqueadas na visualização.`,
        ),
      );
    }
    return out;
  },
};

export const dataLureRule: Rule = {
  id: 'data-lure',
  label: 'Pede dados / isca de golpe',
  evaluate({ normalizedContent }) {
    const found = findTerms(normalizedContent, DATA_LURE_TERMS);
    if (!found.length) return [];
    return [
      signalsFor(this.id).danger(
        'phishing',
        Math.min(24, 8 * found.length),
        `Pede ou menciona atualização/confirmação de dados ou usa isca clássica de golpe: ${found.slice(0, 5).join(', ')}.`,
      ),
    ];
  },
};

export const documentLureRule: Rule = {
  id: 'document-lure',
  label: 'Falso documento/cobrança de remetente suspeito',
  evaluate({ normalizedContent, sender }) {
    if (!sender.isSuspicious) return [];
    const found = findTerms(normalizedContent, DOCUMENT_LURE_TERMS);
    if (!found.length) return [];
    return [
      signalsFor(this.id).danger(
        'phishing',
        Math.min(30, 10 * found.length),
        `Isca comum de golpe vinda de remetente suspeito (documento, comprovante, nota, boleto, pedágio, currículo…): ${found.slice(0, 5).join(', ')}.`,
      ),
    ];
  },
};

export const filePasswordRule: Rule = {
  id: 'file-password',
  label: 'Informa senha de arquivo',
  evaluate({ normalizedContent }) {
    if (!/senha (de acesso|para abrir|do arquivo|do anexo)\s*:?\s*\S+/.test(normalizedContent)) return [];
    return [
      signalsFor(this.id).danger(
        'phishing',
        25,
        'O e-mail informa a SENHA de um arquivo anexo/baixável — técnica usada para escapar de antivírus.',
      ),
    ];
  },
};

export const BANK_CHANGE =
  /\b(nova|outra) (chave pix|conta( bancaria| corrente| poupanca)?)\b|\b(novo|outro) (pix|qr ?code (do |de )?pix|banco)\b|\bpix (novo|diferente)\b|\b(mudei|troquei) de banco\b|\b(mudanca|alteracao|atualizacao|troca) (da|de|dos|das) (conta|chave pix|dados bancarios)\b|\bnovos dados bancarios\b|\bdados bancarios (novos|atualizados)\b/;
const PAYMENT_CONTEXT = /\b(pix|deposito|transferencia|repasse|pagamento|aluguel|boleto|fatura)\b/;

/**
 * Pedido para pagar em outra conta ou chave Pix (fraude de troca de dados bancários): golpe
 * comum em repasse de aluguel, sinal de compra, fornecedores e comissões.
 */
export const bankChangeRule: Rule = {
  id: 'bank-change',
  label: 'Pede para pagar em outra conta ou chave Pix',
  evaluate({ normalizedContent }) {
    if (!BANK_CHANGE.test(normalizedContent) || !PAYMENT_CONTEXT.test(normalizedContent)) return [];
    return [
      signalsFor(this.id).warning(
        'phishing',
        25,
        'Pede para pagar em outra conta bancária ou chave Pix. É um golpe comum em aluguel, repasse e pagamento a fornecedores: antes de pagar, confirme por telefone, com um número que você já tinha (nunca o do próprio e-mail).',
      ),
    ];
  },
};

export const urgencyRule: Rule = {
  id: 'urgency',
  label: 'Linguagem de pressão/urgência',
  evaluate({ normalizedContent }) {
    const found = findTerms(normalizedContent, URGENCY_TERMS);
    if (!found.length) return [];
    return [
      signalsFor(this.id).warning(
        'spam',
        Math.min(12, 4 * found.length),
        `Linguagem de pressão/urgência: ${found.slice(0, 5).join(', ')}.`,
      ),
    ];
  },
};

export const machineGeneratedRule: Rule = {
  id: 'machine-generated',
  label: 'Conteúdo gerado automaticamente',
  evaluate({ email }) {
    const s = signalsFor(this.id);
    const out: Signal[] = [];
    if (/^\s*```/.test(email.text)) {
      out.push(
        s.warning(
          'spam',
          12,
          'O texto começa com marcação de código (```html): mensagem em massa gerada automaticamente.',
        ),
      );
    }
    if (
      !email.attachments.length &&
      email.text.length < 80 &&
      /html viewer|visualizador html/i.test(email.text)
    ) {
      out.push(
        s.info(
          'A parte em texto diz apenas que é preciso um «visualizador HTML» — truque comum para esconder o conteúdo real.',
          'warning',
        ),
      );
    }
    return out;
  },
};

export const attachmentsRule: Rule = {
  id: 'attachments',
  label: 'Anexo perigoso',
  evaluate({ email, sender }) {
    const s = signalsFor(this.id);
    const out: Signal[] = [];
    for (const a of email.attachments) {
      if (DANGEROUS_EXTENSIONS.test(a.name))
        out.push(s.danger('phishing', 40, `Anexo executável/perigoso: «${a.name}». Nunca abra.`));
      else if (CREDENTIAL_HARVEST_EXTENSIONS.test(a.name))
        out.push(s.warning('phishing', 25, `Anexo HTML/SVG («${a.name}») é muito usado para roubar senhas.`));
      else if (MACRO_EXTENSIONS.test(a.name))
        out.push(s.warning('phishing', 20, `Anexo Office com macros («${a.name}»).`));
      else if (ARCHIVE_EXTENSIONS.test(a.name))
        out.push(
          s.warning('caution', 10, `Anexo compactado («${a.name}») pode esconder arquivos perigosos.`),
        );
    }
    if (sender.isSuspicious && email.attachments.some((a) => DOCUMENT_EXTENSIONS.test(a.name))) {
      out.push(s.warning('phishing', 8, 'Há anexo de documento enviado por remetente suspeito.'));
    }
    return out;
  },
};

export const campaignRule: Rule = {
  id: 'campaign',
  label: 'Mesma mensagem de vários remetentes',
  evaluate({ email, sender, batch }) {
    const n = batch.campaignDomains;
    if (n < 2) return [];
    const s = signalsFor(this.id);
    const flagged = readServerSpam(email.headers, email.subject).flagged;
    // Campanha de quem se passa por outro = golpe em massa; de domínio descartável ou já marcada
    // pelo servidor, sem imitação = spam em massa.
    const impersonates =
      (sender.brand !== null && sender.brand.kind !== 'official') || !!sender.displayNameDomain;
    if (impersonates) {
      return [
        s.danger(
          'phishing',
          20,
          `A mesma mensagem chegou de ${n} remetentes/domínios diferentes nesta pasta, sempre se passando por outra empresa — padrão de golpe em massa.`,
        ),
      ];
    }
    if (sender.isSuspicious || flagged) {
      return [
        s.warning(
          'spam',
          15,
          `A mesma mensagem (assunto, texto ou anexo) chegou de ${n} remetentes/domínios diferentes nesta pasta — padrão de campanha de spam.`,
        ),
      ];
    }
    return [
      s.info(
        `Mensagem parecida chegou de ${n} domínios diferentes nesta pasta (pode ser apenas um encaminhamento).`,
      ),
    ];
  },
};
