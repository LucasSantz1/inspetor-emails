/**
 * Conjunto rotulado do detector (SEG-01): 500 e-mails sintéticos, gerados de forma determinística
 * a partir de modelos que reproduzem golpes, spam e mensagens legítimas reais do dia a dia de
 * uma imobiliária e de empresas de outros segmentos. Nenhum dado é real: nomes, domínios e
 * números são inventados (domínios de ataque usam finais fictícios ou de teste).
 *
 * O rótulo de cada modelo é o que uma pessoa atenta diria ao ler a mensagem, NUNCA o que o
 * detector responde. Para medir com e-mails reais anonimizados, use CORPUS_DIR (veja
 * docs/qualidade-do-detector.md); eles não entram no repositório.
 */
import type { HumanLabel } from '@/core/evaluation/metrics';
import type { EmlOptions } from '@/test/eml-builder';

export interface Sample {
  readonly id: string;
  /** Tipo de mensagem (aparece no relatório de erros). */
  readonly group: string;
  readonly label: HumanLabel;
  readonly eml: EmlOptions;
}

/** Gerador pseudoaleatório com semente (mulberry32): mesmo conjunto em toda máquina. */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    chance: (p: number) => next() < p,
  };
}
type Rng = ReturnType<typeof rng>;

// ---------------------------------------------------------------- vocabulário inventado

const FIRST = [
  'Ana',
  'Bruno',
  'Carla',
  'Diego',
  'Elaine',
  'Fábio',
  'Gisele',
  'Heitor',
  'Isabela',
  'João',
  'Larissa',
  'Marcos',
  'Natália',
  'Otávio',
  'Paula',
  'Rafael',
  'Sílvia',
  'Tiago',
  'Vânia',
  'Wesley',
];
const LAST = [
  'Almeida',
  'Barbosa',
  'Cardoso',
  'Duarte',
  'Esteves',
  'Ferraz',
  'Gomes',
  'Haddad',
  'Ibrahim',
  'Jardim',
  'Lacerda',
  'Moraes',
  'Nogueira',
  'Oliveira',
  'Prado',
  'Queiroz',
  'Rezende',
  'Siqueira',
  'Teixeira',
  'Valente',
];
const BAIRROS = [
  'Centro',
  'Jardim América',
  'Vila Nova',
  'Boa Vista',
  'Santa Mônica',
  'Parque das Flores',
  'Alto da Glória',
  'Bela Vista',
];
const CIDADES = [
  'Uberlândia',
  'Campinas',
  'Londrina',
  'Joinville',
  'Goiânia',
  'Ribeirão Preto',
  'Maringá',
  'Sorocaba',
];
const FREEMAIL = [
  'gmail.com',
  'hotmail.com',
  'outlook.com',
  'yahoo.com.br',
  'icloud.com',
  'uol.com.br',
  'bol.com.br',
];
const OWN = 'imobiliariaexemplo.com.br';
const OWN_LOOKALIKES = [
  'imobiliariaexernplo.com.br',
  'imobiliariaexemp1o.com.br',
  'imobiliaria-exemplo.com.br',
  'imobiliariaexempo.com.br',
];
const ATTACK_WORDS = [
  'seguro',
  'atendimento',
  'portal',
  'cliente',
  'suporte',
  'servicos',
  'online',
  'digital',
  'central',
  'acesso',
];
const ATTACK_TLDS = ['top', 'xyz', 'click', 'online', 'site', 'live', 'shop', 'info', 'cfd', 'com'];
const VENDORS = [
  'contabilmax.com.br',
  'advocaciaprado.adv.br',
  'vistoriasul.com.br',
  'condominiosbrasil.com.br',
  'fotosimoveis.com.br',
  'grafica-rapida.com.br',
  'seguradoraok.com.br',
  'cartoriosegundo.com.br',
];
const SEGMENT_VENDORS = [
  'viagensmar.com.br',
  'consorciofacil.com.br',
  'planosaudebem.com.br',
  'autopecasnorte.com.br',
];

const person = (r: Rng) => `${r.pick(FIRST)} ${r.pick(LAST)}`;
const userOf = (name: string) =>
  name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, '.');
const code = (r: Rng) => String(r.int(1000, 99999));
const money = (r: Rng) =>
  `R$ ${r.int(800, 9800).toLocaleString('pt-BR')},${String(r.int(0, 99)).padStart(2, '0')}`;
const attackDomain = (r: Rng) =>
  `${r.pick(ATTACK_WORDS)}${r.chance(0.5) ? r.int(1, 99) : ''}-${r.pick(ATTACK_WORDS)}.${r.pick(ATTACK_TLDS)}`;
const randomDomain = (r: Rng) => {
  const c = 'bcdfghjklmnpqrstvwxz';
  let s = '';
  for (let i = 0; i < r.int(5, 8); i++) s += c[r.int(0, c.length - 1)];
  return `${s}.${r.pick(['com', 'net', 'top', 'xyz'])}`;
};
const auth = (domain: string, spf: string, dkim: string, dmarc: string) => ({
  'Authentication-Results': `mx.${OWN}; spf=${spf} smtp.mailfrom=${domain}; dkim=${dkim} header.d=${domain}; dmarc=${dmarc} header.from=${domain}`,
});
const pass = (domain: string) => auth(domain, 'pass', 'pass', 'pass');
const bulk = (domain: string) => ({
  'List-Unsubscribe': `<https://${domain}/descadastro>`,
  Precedence: 'bulk',
});
const TO = `contato@${OWN}`;

type Template = (r: Rng) => { group: string; eml: EmlOptions };

// ---------------------------------------------------------------- golpes

const BANKS = [
  { name: 'Bradesco', short: 'Bradesco' },
  { name: 'Itaú Unibanco', short: 'Itaú' },
  { name: 'Santander', short: 'Santander' },
  { name: 'Caixa Econômica Federal', short: 'Caixa' },
  { name: 'Banco do Brasil', short: 'BB' },
  { name: 'Nubank', short: 'Nubank' },
];

const golpes: Template[] = [
  (r) => {
    const b = r.pick(BANKS);
    const d = attackDomain(r);
    return {
      group: 'banco falso pedindo dados',
      eml: {
        from: `${b.name} <comunicado@${d}>`,
        subject: r.pick([
          'Atualização cadastral obrigatória',
          'Seu acesso foi suspenso',
          `Token expira hoje · protocolo ${code(r)}`,
        ]),
        text: `Prezado cliente, identificamos pendência nos seus dados cadastrais. Para evitar o bloqueio, atualize seus dados em até 24 horas: https://${d}/atualizar`,
      },
    };
  },
  (r) => {
    const d = attackDomain(r);
    return {
      group: 'Receita Federal falsa',
      eml: {
        from: `Receita Federal <notificacao@${d}>`,
        subject: r.pick([
          'Malha fiscal: regularize seu CPF',
          'Restituição disponível',
          'CPF irregular - último aviso',
        ]),
        html: `<p>Seu CPF foi incluído na malha fiscal. <a href="https://${d}/consulta">Consulte a situação</a> e regularize imediatamente.</p>`,
      },
    };
  },
  (r) => {
    const d = r.pick([`rastreio-correios.${r.pick(ATTACK_TLDS)}`, attackDomain(r)]);
    return {
      group: 'Correios: taxa de entrega',
      eml: {
        from: `Correios <entregas@${d}>`,
        subject: `Sua encomenda ${code(r)}BR está retida`,
        html: `<p>Sua encomenda aguarda pagamento da taxa de ${money(r)}. <a href="https://bit.ly/${code(r)}x">Pagar taxa</a>. Sem o pagamento ela será devolvida.</p>`,
      },
    };
  },
  (r) => {
    const fake = r.pick([
      ['Mercado Livre', 'rnercadolivre.com.br'],
      ['PayPal', 'paypa1.com'],
      ['Itaú', 'xn--ita-boa.com.br'],
      ['Nubank', 'nubamk.com.br'],
      ['Magalu', 'magazinelulza.com.br'],
      ['DocuSign', 'docusing.net'],
      ['WhatsApp', 'vvhatsapp.com'],
      ['Microsoft', 'rnicrosoft.com'],
    ] as const);
    return {
      group: 'domínio com letra trocada',
      eml: {
        from: `${fake[0]} <avisos@${fake[1]}>`,
        subject: r.pick([
          'Confirme sua compra',
          'Atividade incomum na sua conta',
          'Documento aguardando você',
        ]),
        text: `Olá, precisamos que você confirme seus dados para continuar. Acesse: https://${fake[1]}/conta`,
      },
    };
  },
  (r) => {
    const boss = person(r);
    return {
      group: 'falso diretor com domínio da empresa imitado',
      eml: {
        from: `${boss} <${userOf(boss)}@${r.pick(OWN_LOOKALIKES)}>`,
        to: `financeiro@${OWN}`,
        subject: r.pick(['Pagamento urgente', 'Preciso de um favor agora', 'Transferência hoje']),
        text: `Bom dia, estou em reunião e não posso atender. Preciso que faça uma transferência de ${money(r)} hoje para um fornecedor. Te mando os dados em seguida. Não comente com ninguém por enquanto.`,
      },
    };
  },
  (r) => {
    const d = attackDomain(r);
    return {
      group: 'boleto falso com SPF reprovado',
      eml: {
        from: `Financeiro <cobranca@${d}>`,
        subject: `Boleto atualizado - vencimento hoje (${code(r)})`,
        headers: auth(d, 'fail', 'none', 'fail'),
        text: 'Segue o boleto atualizado. O anterior foi cancelado. Pague hoje para evitar juros e protesto.',
        attachments: [
          { name: `boleto_${code(r)}.html`, mimeType: 'text/html', content: '<form>senha</form>' },
        ],
      },
    };
  },
  (r) => {
    const owner = person(r);
    return {
      group: 'troca de conta bancária por e-mail pessoal',
      eml: {
        from: `${owner} <${userOf(owner)}${r.int(1, 99)}@${r.pick(FREEMAIL)}>`,
        subject: r.pick([
          'Mudança da conta para depósito do aluguel',
          'Nova chave Pix para o repasse',
          'Atualização dos dados bancários',
        ]),
        text: `Olá, aqui é ${owner}, proprietário do imóvel da rua ${r.pick(BAIRROS)}. Mudei de banco e a partir deste mês o repasse do aluguel deve ser feito para a nova chave Pix ${r.int(10000000000, 99999999999)}. Por favor confirme a alteração ainda hoje, é urgente.`,
      },
    };
  },
  (r) => {
    const d = attackDomain(r);
    return {
      group: 'DocuSign falso',
      eml: {
        from: `DocuSign <assinatura@${d}>`,
        subject: `Contrato de locação aguardando assinatura · ${code(r)}`,
        html: `<p>Você recebeu um documento para assinar.</p><p><a href="https://${d}/docs/${code(r)}">REVISAR DOCUMENTO</a></p>`,
      },
    };
  },
  (r) => {
    const d = r.pick([attackDomain(r), randomDomain(r)]);
    return {
      group: 'anexo HTML que pede senha',
      eml: {
        from: `Faturamento <nfe@${d}>`,
        subject: `Nota fiscal eletrônica ${code(r)}`,
        text: 'Segue em anexo a nota fiscal. Abra o arquivo e faça login para visualizar.',
        attachments: [
          { name: `NFe_${code(r)}.htm`, mimeType: 'text/html', content: '<input type=password>' },
        ],
      },
    };
  },
  (r) => {
    const d = r.pick([attackDomain(r), randomDomain(r)]);
    return {
      group: 'anexo executável',
      eml: {
        from: `${person(r)} <envio@${d}>`,
        subject: r.pick(['Comprovante de pagamento', 'Segue o comprovante do Pix', 'Documentos do imóvel']),
        text: 'Segue o comprovante solicitado.',
        attachments: [
          {
            name: r.pick(['comprovante.pdf.exe', 'documentos.scr', 'Pix_comprovante.bat', 'contrato.js']),
            content: 'MZ',
          },
        ],
      },
    };
  },
  (r) => {
    const d = randomDomain(r);
    return {
      group: 'nome exibido com endereço de outro domínio',
      eml: {
        from: `"atendimento@${r.pick(['bradesco.com.br', 'caixa.gov.br', 'itau.com.br'])}" <x${code(r)}@${d}>`,
        subject: 'Comunicado importante',
        text: 'Seu cartão foi bloqueado por segurança. Responda a este e-mail informando os dados do cartão para liberar.',
      },
    };
  },
  (r) => ({
    group: 'domínio com alfabetos misturados',
    eml: {
      from: `Suporte <suporte@${r.pick(['xn--pple-43d.com', 'xn--ggle-55da.com', 'xn--mazon-3ve.com'])}>`,
      subject: 'Verifique sua conta',
      text: 'Detectamos um acesso incomum. Verifique sua conta.',
    },
  }),
  (r) => {
    const d = attackDomain(r);
    return {
      group: 'webmail falso com autenticação reprovada',
      eml: {
        from: `Administrador de E-mail <admin@${d}>`,
        subject: 'Sua caixa de e-mail está cheia - ação necessária',
        headers: auth(d, 'softfail', 'fail', 'fail'),
        html: `<p>Sua caixa atingiu o limite. <a href="https://${d}/webmail/login">Clique aqui</a> para validar sua conta ou ela será desativada em 24 horas.</p>`,
      },
    };
  },
  (r) => {
    const d = `${r.pick(['zap', 'vivareal', 'olx'])}-${r.pick(['anuncios', 'suporte', 'imoveis'])}.${r.pick(ATTACK_TLDS)}`;
    return {
      group: 'portal imobiliário falso',
      eml: {
        from: `${r.pick(['ZAP Imóveis', 'Viva Real', 'OLX'])} <anuncios@${d}>`,
        subject: 'Seu anúncio será removido',
        html: `<p>Seu anúncio código ${code(r)} será removido por pendência de pagamento. <a href="https://${d}/regularizar">Regularize aqui</a> em até 24 horas.</p>`,
      },
    };
  },
  (r) => {
    const tenant = person(r);
    return {
      group: 'falso inquilino com comprovante em link',
      eml: {
        from: `${tenant} <${userOf(tenant)}@${randomDomain(r)}>`,
        subject: 'Comprovante do sinal do imóvel',
        html: `<p>Boa tarde, fiz o Pix do sinal do imóvel. Segue o comprovante: <a href="http://${r.int(11, 250)}.${r.int(0, 255)}.${r.int(0, 255)}.${r.int(1, 254)}/comprovante.php">comprovante.pdf</a></p>`,
      },
    };
  },
];

// ---------------------------------------------------------------- spam

const spams: Template[] = [
  (r) => ({
    group: 'marcado pelo servidor',
    eml: {
      from: `Ofertas <promo@${randomDomain(r)}>`,
      subject: `***SPAM*** ${r.pick(['Últimas unidades', 'Desconto imperdível', 'Renda extra'])}`,
      headers: { 'X-Spam-Flag': 'YES', 'X-Spam-Status': `Yes, score=${r.int(6, 15)}.${r.int(0, 9)}` },
      text: 'Aproveite agora.',
    },
  }),
  (r) => {
    const d = `${r.pick(['ofertas', 'promo', 'descontos', 'clube'])}${r.int(1, 9)}.${r.pick(['top', 'xyz', 'click', 'cfd', 'shop'])}`;
    return {
      group: 'marketing de domínio barato',
      eml: {
        from: `${r.pick(['Clube de Vantagens', 'Super Ofertas', 'Loja Online'])} <news@${d}>`,
        subject: r.pick(['Só hoje: 70% de desconto', 'Você ganhou um cupom', 'Frete grátis em tudo']),
        headers: bulk(d),
        html: `<p>Confira as ofertas da semana!</p><p><a href="https://${d}/ofertas">Ver ofertas</a></p>`,
      },
    };
  },
  (r) => ({
    group: 'destinatários ocultos',
    eml: {
      from: `${r.pick(['Marketing Digital', 'SEO Brasil', 'Crédito Fácil'])} <contato@${randomDomain(r)}>`,
      to: 'undisclosed-recipients:;',
      subject: r.pick([
        'Coloque seu site no topo do Google',
        'Empréstimo aprovado sem consulta',
        'Lista de e-mails atualizada',
      ]),
      text: 'Temos a solução ideal para sua empresa. Responda para saber mais.',
    },
  }),
  (r) => ({
    group: 'nota alta do filtro do servidor',
    eml: {
      from: `Promoções <envio@${randomDomain(r)}>`,
      subject: r.pick(['Imperdível!!!', 'Oportunidade única', 'Clique e ganhe']),
      headers: { 'X-Spam-Status': `No, score=${r.int(5, 9)}.${r.int(0, 9)}` },
      text: 'Oferta por tempo limitado.',
    },
  }),
  (r) => {
    const d = `${r.pick(['ml', 'mk', 'em'])}${r.int(10, 99)}.${randomDomain(r)}`;
    return {
      group: 'subdomínio gerado em série',
      eml: {
        from: `Novidades <news@${d}>`,
        subject: r.pick(['Novidades da semana', 'Seleção especial para você']),
        headers: bulk(d),
        text: 'Veja as novidades selecionadas para você.',
      },
    };
  },
];

// ---------------------------------------------------------------- legítimos

const legitimos: Template[] = [
  (r) => {
    const n = person(r);
    return {
      group: 'cliente interessado em imóvel',
      eml: {
        from: `${n} <${userOf(n)}@${r.pick(FREEMAIL)}>`,
        subject: r.pick([
          `Interesse no imóvel ${code(r)}`,
          `Apartamento no ${r.pick(BAIRROS)}`,
          'Visita ao imóvel',
        ]),
        text: `Olá, vi o anúncio do imóvel no bairro ${r.pick(BAIRROS)} em ${r.pick(CIDADES)} e gostaria de agendar uma visita. Meu telefone é (34) 9${r.int(1000, 9999)}-${r.int(1000, 9999)}. Obrigado, ${n.split(' ')[0]}.`,
      },
    };
  },
  (r) => {
    const portal = r.pick([
      ['ZAP Imóveis', 'zapimoveis.com.br'],
      ['Viva Real', 'vivareal.com.br'],
      ['OLX', 'olx.com.br'],
      ['Imovelweb', 'imovelweb.com.br'],
    ] as const);
    return {
      group: 'lead de portal imobiliário',
      eml: {
        from: `${portal[0]} <leads@${portal[1]}>`,
        subject: `Novo contato pelo anúncio ${code(r)}`,
        headers: pass(portal[1]),
        html: `<p>Você recebeu um novo contato de ${person(r)} pelo anúncio ${code(r)}.</p><p><a href="https://www.${portal[1]}/painel">Ver no painel</a></p>`,
      },
    };
  },
  (r) => {
    const b = r.pick([
      ['Itaú', 'itau.com.br'],
      ['Bradesco', 'bradesco.com.br'],
      ['Santander', 'santander.com.br'],
      ['Nubank', 'nubank.com.br'],
    ] as const);
    return {
      group: 'banco verdadeiro',
      eml: {
        from: `${b[0]} <comunicados@${b[1]}>`,
        subject: r.pick([
          'Seu extrato mensal está disponível',
          'Novidades na sua conta',
          'Informe de rendimentos',
        ]),
        headers: pass(b[1]),
        html: `<p>Seu documento já está disponível no aplicativo.</p><p><a href="https://www.${b[1]}/">Acesse o site oficial</a></p>`,
      },
    };
  },
  (r) => {
    const n = person(r);
    return {
      group: 'colega da própria empresa',
      eml: {
        from: `${n} <${userOf(n)}@${OWN}>`,
        to: `equipe@${OWN}`,
        subject: r.pick(['Reunião de segunda', 'Chaves do imóvel', 'Escala do plantão']),
        headers: pass(OWN),
        text: `Pessoal, lembrando da ${r.pick(['reunião', 'vistoria', 'visita'])} amanhã às ${r.int(8, 17)}h. Qualquer coisa me chamem.`,
      },
    };
  },
  (r) => {
    const v = r.pick(VENDORS);
    return {
      group: 'fornecedor com contrato em PDF',
      eml: {
        from: `${person(r)} <contato@${v}>`,
        subject: r.pick(['Minuta do contrato', 'Laudo de vistoria', 'Proposta de serviço']),
        headers: pass(v),
        text: 'Bom dia, segue em anexo o documento conforme combinamos. Fico à disposição.',
        attachments: [
          {
            name: r.pick(['contrato.pdf', 'laudo_vistoria.pdf', 'proposta.pdf']),
            mimeType: 'application/pdf',
            content: '%PDF-1.4',
          },
        ],
      },
    };
  },
  (r) => {
    const d = r.pick(['condominiosbrasil.com.br', 'administradoraprime.com.br']);
    return {
      group: 'boleto de condomínio verdadeiro',
      eml: {
        from: `Administradora <boletos@${d}>`,
        subject: `Boleto do condomínio - ${r.pick(['outubro', 'novembro', 'dezembro'])}`,
        headers: pass(d),
        text: 'Segue o boleto do condomínio deste mês. Em caso de dúvida, responda este e-mail.',
        attachments: [{ name: 'boleto.pdf', mimeType: 'application/pdf', content: '%PDF-1.4' }],
      },
    };
  },
  (r) => {
    const n = person(r);
    return {
      group: 'cliente com palavra de urgência',
      eml: {
        from: `${n} <${userOf(n)}@${r.pick(FREEMAIL)}>`,
        subject: r.pick(['Urgente: vistoria amanhã', 'Preciso da chave hoje', 'Prazo do contrato']),
        text: `Oi, é urgente: preciso confirmar a vistoria de amanhã. Pode me ligar? ${n.split(' ')[0]}`,
      },
    };
  },
  (r) => {
    const [name, d] = r.pick([
      ['DocuSign', 'docusign.net'],
      ['Clicksign', 'clicksign.com'],
      ['ZapSign', 'zapsign.com.br'],
    ] as const);
    return {
      group: 'assinatura digital verdadeira',
      eml: {
        from: `${name} <noreply@${d}>`,
        subject: 'Documento enviado para você assinar',
        headers: pass(d),
        html: `<p>${person(r)} enviou um documento para sua assinatura.</p><p><a href="https://app.${d}/sign/${code(r)}">Revisar documento</a></p>`,
      },
    };
  },
  (r) => {
    const d = r.pick(['blogdoimovel.com.br', 'mercadoimobiliario.com.br', 'secovi.com.br']);
    return {
      group: 'newsletter assinada',
      eml: {
        from: `Boletim <news@${d}>`,
        subject: r.pick([
          'Boletim semanal do mercado',
          'Índices do mês: IGP-M e IPCA',
          'Novidades da legislação',
        ]),
        headers: { ...pass(d), ...bulk(d) },
        html: `<p>Confira as notícias da semana.</p><p><a href="https://${d}/noticias">Ler mais</a></p>`,
      },
    };
  },
  (r) => {
    const d = r.pick(SEGMENT_VENDORS);
    const n = person(r);
    return {
      group: 'cliente de outro segmento (pacotes, planos, produtos)',
      eml: {
        from: `${n} <${userOf(n)}@${r.pick(FREEMAIL)}>`,
        to: `vendas@${d}`,
        subject: r.pick(['Orçamento do pacote', 'Dúvida sobre o plano', 'Pedido de cotação']),
        text: `Olá, gostaria de um orçamento para ${r.pick(['o pacote de 7 dias', 'o plano familiar', 'a carta de crédito', 'as peças do pedido'])}. Pode me enviar as condições?`,
      },
    };
  },
  (r) => {
    const v = r.pick(['contabilmax.com.br', 'notasdigitais.com.br']);
    return {
      group: 'nota fiscal verdadeira',
      eml: {
        from: `Faturamento <nfe@${v}>`,
        subject: `NF-e ${code(r)} emitida`,
        headers: pass(v),
        text: 'Segue a nota fiscal referente ao serviço prestado.',
        attachments: [
          { name: `nfe_${code(r)}.xml`, mimeType: 'application/xml', content: '<nfe/>' },
          { name: `danfe_${code(r)}.pdf`, mimeType: 'application/pdf', content: '%PDF-1.4' },
        ],
      },
    };
  },
  (r) => ({
    group: 'empresa com acento no domínio',
    eml: {
      from: `Comercial <contato@${r.pick(['xn--aa-4iaz.com.br', 'xn--jardimsodlia-kbb.com.br'])}>`,
      subject: 'Proposta comercial',
      text: 'Segue nossa proposta para o serviço de manutenção predial.',
    },
  }),
  (r) => {
    const n = person(r);
    return {
      group: 'resposta de cliente com histórico',
      eml: {
        from: `${n} <${userOf(n)}@${r.pick(FREEMAIL)}>`,
        subject: `Re: Proposta para o imóvel ${code(r)}`,
        headers: { 'In-Reply-To': `<${code(r)}@${OWN}>` },
        text: `Obrigado pelo retorno. Aceito a proposta e posso assinar na ${r.pick(['segunda', 'terça', 'quarta'])}.\n\n> Em ${r.int(1, 28)}/10, a imobiliária escreveu:\n> Segue a proposta.`,
      },
    };
  },
  (r) => {
    const svc = r.pick([
      ['Amazon Web Services', 'amazonses.com', 'amazon.com.br'],
      ['Google', 'google.com', 'google.com'],
    ] as const);
    return {
      group: 'serviço conhecido via envio em massa',
      eml: {
        from: `${svc[0]} <no-reply@${svc[2]}>`,
        subject: r.pick([
          'Sua fatura está disponível',
          'Alerta de segurança: novo acesso',
          'Confirmação de cadastro',
        ]),
        headers: { ...pass(svc[2]), 'Return-Path': `<bounce@${svc[1]}>` },
        text: 'Se foi você, nenhuma ação é necessária.',
      },
    };
  },
];

// ---------------------------------------------------------------- montagem

const PLAN: readonly { label: HumanLabel; templates: readonly Template[]; count: number }[] = [
  { label: 'golpe', templates: golpes, count: 180 },
  { label: 'spam', templates: spams, count: 120 },
  { label: 'legitimo', templates: legitimos, count: 200 },
];

export const CORPUS_SEED = 20261019;

/** Os 500 e-mails rotulados, sempre na mesma ordem e com o mesmo conteúdo. */
export function generateCorpus(seed = CORPUS_SEED): Sample[] {
  const r = rng(seed);
  const out: Sample[] = [];
  for (const { label, templates, count } of PLAN) {
    for (let i = 0; i < count; i++) {
      const t = templates[i % templates.length]!;
      const { group, eml } = t(r);
      out.push({
        id: `${label}-${String(i + 1).padStart(3, '0')}`,
        group,
        label,
        eml: {
          to: TO,
          date: `Mon, ${String(r.int(1, 28)).padStart(2, '0')} Sep 2026 ${r.int(8, 19)}:${r.int(10, 59)}:00 -0300`,
          ...eml,
        },
      });
    }
  }
  return out;
}
