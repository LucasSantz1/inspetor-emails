import { registrableDomain } from '../../domain/domain.js';
import { getHeader } from '../../mime/headers.js';
import { declaredDkimDomains, readAuthResults, readServerSpam } from '../headers-facts.js';
import type { Rule } from '../types.js';
import { signalsFor } from './helpers.js';

export const serverSpamRule: Rule = {
  id: 'server-spam',
  label: 'Marcado como spam pelo servidor',
  evaluate({ email }) {
    const s = signalsFor(this.id);
    const { flagged, score } = readServerSpam(email.headers, email.subject);
    if (flagged) {
      const note = score !== null ? ` (nota ${score})` : '';
      return [s.danger('spam', 25, `O servidor de e-mail marcou esta mensagem como SPAM${note}.`)];
    }
    if (score !== null && score >= 5) {
      return [s.warning('spam', 15, `O filtro anti-spam do servidor deu nota alta (${score}).`)];
    }
    return [];
  },
};

export const authenticationRule: Rule = {
  id: 'authentication',
  label: 'Falha de autenticação (SPF/DKIM/DMARC)',
  evaluate({ email }) {
    const s = signalsFor(this.id);
    const { spf, dkim, dmarc } = readAuthResults(email.headers);
    const out = [];
    if (spf === 'fail') {
      out.push(
        s.danger(
          'phishing',
          25,
          'Falha na verificação SPF: o servidor que enviou NÃO está autorizado a enviar por esse domínio (forte sinal de falsificação).',
        ),
      );
    } else if (spf === 'softfail') {
      out.push(
        s.warning('phishing', 15, 'SPF «softfail»: o servidor de envio não é o esperado para esse domínio.'),
      );
    } else if (spf === 'pass') {
      out.push(s.positive('SPF aprovado: o servidor de envio está autorizado pelo domínio.'));
    }
    if (dkim === 'fail')
      out.push(
        s.danger(
          'phishing',
          20,
          'Falha na assinatura DKIM: a mensagem pode ter sido alterada ou falsificada.',
        ),
      );
    else if (dkim === 'pass') out.push(s.positive('Assinatura DKIM válida.'));
    if (dmarc === 'fail')
      out.push(
        s.danger(
          'phishing',
          25,
          'Falha no DMARC: o remetente exibido não bate com a autenticação do domínio.',
        ),
      );
    else if (dmarc === 'pass') out.push(s.positive('DMARC aprovado.'));
    if (!spf && !dkim && !dmarc) {
      out.push(
        s.info(
          'O servidor não registrou o resultado de SPF/DKIM/DMARC nesta mensagem; a autenticidade do remetente não pôde ser confirmada por essa via.',
        ),
      );
    }
    const declared = declaredDkimDomains(email.headers);
    if (declared.length) {
      out.push(
        s.info(
          `Assinatura DKIM declarada por: ${declared.join(', ')} (apenas declarada; não verificada criptograficamente).`,
        ),
      );
    }
    return out;
  },
};

export const displayNameSpoofRule: Rule = {
  id: 'display-name-spoof',
  label: 'Nome exibido com outro domínio',
  evaluate({ email, sender }) {
    if (!sender.displayNameDomain) return [];
    return [
      signalsFor(this.id).danger(
        'phishing',
        30,
        `O nome exibido contém o endereço «${sender.displayNameDomain}», mas o e-mail real é de «${email.from.domain}».`,
      ),
    ];
  },
};

export const brandImpersonationRule: Rule = {
  id: 'brand-impersonation',
  label: 'Imitação de marca conhecida',
  evaluate({ email, sender }) {
    const s = signalsFor(this.id);
    const match = sender.brand;
    if (!match) return [];
    const domain = email.from.domain || '?';
    switch (match.kind) {
      case 'official':
        return [s.positive(`O domínio «${domain}» é um domínio oficial conhecido de «${match.brand.name}».`)];
      case 'related':
        return [
          s.warning(
            'phishing',
            25,
            `O remetente se apresenta como «${match.brand.name}» e o domínio «${domain}» contém o nome da marca, mas NÃO é um domínio oficial conhecido. Pode ser campanha legítima de terceiro ou imitação — confirme no site oficial.`,
          ),
        ];
      case 'unrelated':
        return [
          s.danger(
            'phishing',
            50,
            `O remetente se apresenta como «${match.brand.name}», mas o domínio «${domain}» não tem relação com essa marca. Usar o nome de uma empresa em domínio alheio é prática típica de golpe.`,
          ),
        ];
    }
  },
};

export const internationalDomainRule: Rule = {
  id: 'international-domain',
  label: 'Domínio com caracteres especiais / outro alfabeto',
  evaluate({ email }) {
    const s = signalsFor(this.id);
    const d = email.fromDomain;
    if (d.isMixedScript) {
      return [
        s.danger(
          'phishing',
          55,
          `O domínio «${d.unicode}» MISTURA alfabetos (${d.scripts.join(', ')} + latino). É a técnica clássica de falsificação visual (letras parecidas).`,
        ),
      ];
    }
    if (d.isNonLatin) {
      return [
        s.warning(
          'phishing',
          30,
          `O domínio «${d.unicode}» usa alfabeto ${d.scripts.join(', ')} (fora do latino). Alguns webmails não exibem isso corretamente e podem dar erro.`,
        ),
      ];
    }
    if (d.isIdn) {
      return [
        s.warning(
          'caution',
          15,
          `O domínio do remetente tem caracteres especiais (IDN): aparece como «${d.ascii}» nos cabeçalhos, mas o nome real é «${d.unicode}». Alguns webmails exibem isso de forma quebrada. Confirme se a empresa existe.`,
        ),
      ];
    }
    return [];
  },
};

export const throwawayDomainRule: Rule = {
  id: 'throwaway-domain',
  label: 'Domínio descartável / criado em série',
  evaluate({ sender }) {
    if (!sender.throwawayReason) return [];
    return [
      signalsFor(this.id).warning('spam', 12, `Domínio do remetente suspeito: ${sender.throwawayReason}.`),
    ];
  },
};

export const routingRule: Rule = {
  id: 'routing',
  label: 'Remetente técnico / resposta para outro domínio',
  evaluate({ email, sender }) {
    const s = signalsFor(this.id);
    const out = [];
    const org = sender.organization;
    const rp = email.returnPath;
    if (rp.domain && org && registrableDomain(rp.domain) !== org && !sender.isBulk) {
      out.push(
        sender.isSuspicious
          ? s.warning(
              'caution',
              6,
              `O remetente técnico (Return-Path: ${rp.address}) é de outro domínio que o exibido.`,
            )
          : s.info(
              'O remetente técnico (Return-Path) é de outro domínio — comum em serviços de envio (Amazon SES, etc.).',
            ),
      );
    }
    const reply = email.replyTo[0];
    if (reply?.domain && org && registrableDomain(reply.domain) !== org && !sender.isBulk) {
      out.push(
        sender.isSuspicious
          ? s.warning(
              'caution',
              6,
              `As respostas vão para outro domínio (${reply.address}) que o do remetente exibido.`,
            )
          : s.info(`As respostas vão para outro domínio (${reply.address}).`),
      );
    }
    if (/undisclosed-recipients/i.test(getHeader(email.headers, 'to'))) {
      out.push(
        s.warning(
          'spam',
          12,
          'Enviado para «destinatários ocultos» (undisclosed-recipients): sinal de mensagem em massa.',
        ),
      );
    }
    return out;
  },
};
