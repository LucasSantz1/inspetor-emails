# 0007 · E-mail marketing com custo por disparo

- Status: proposta (base na R1, primeiro disparo na R2). Créditos e cobrança: em espera desde 23/10/2026,
  junto com o plano comercial (veja o ROADMAP).
- Data: 2026-10-17

## Contexto

As imobiliárias querem enviar campanhas (lançamentos, imóveis novos, reativação de leads) pelo mesmo
sistema em que atendem. Cada disparo tem custo de infraestrutura, e as regras dos provedores de caixa
de entrada ficaram rígidas: Gmail e Yahoo (desde 2024) e Outlook (desde maio de 2025) exigem SPF, DKIM e
DMARC alinhados para quem envia em volume, descadastro em um clique e reclamações abaixo de 0,3%.

## Decisão

- **Envio separado do e-mail do dia a dia.** Campanhas saem por um subdomínio próprio
  (ex.: `news.suaimobiliaria.com.br`) e por um provedor de envio em massa, para que uma campanha ruim
  nunca prejudique a entrega dos e-mails de atendimento.
- **Provedores plugáveis** (`provedores_envio`): SMTP próprio para pouco volume, Amazon SES e Brevo por
  API. Quem roda no próprio servidor usa a própria conta do provedor e paga direto a ele.
- **Créditos de disparo** _(em espera)_ (1 crédito = 1 e-mail) nos planos hospedados: franquia mensal incluída no plano
  e pacotes extras. Saldo calculado pelos movimentos (`creditos_movimentos`), estimativa de custo antes
  de enviar e bloqueio sem saldo. Enquanto o plano comercial está em espera, o mesmo controle vale
  como **estimativa de envios e limite por servidor de envio**, sem preço.
- **Conformidade embutida, não opcional:** base legal da LGPD por contato, cabeçalho `List-Unsubscribe`
  com um clique (RFC 8058), supressão automática de descadastros, devoluções e reclamações, envio em
  fila com limite por hora e assistente de SPF, DKIM e DMARC.
- **O detector também revisa a campanha** antes do envio: links encurtados, domínios parecidos com
  marcas e palavras típicas de golpe derrubam a entrega e a reputação.
- Código do envio no núcleo aberto; a revenda de créditos é o que se cobra no plano hospedado.

## Consequências

- Depende do banco (R1) e da fila no Redis (R1). Primeiro disparo na Sprint 12, sem data.
- _(Em espera.)_ Receita nova com margem alta: o Amazon SES cobra US$ 0,10 por mil e-mails, cerca de R$ 0,51 com o dólar
  a R$ 5,12 (setembro de 2026).
- Risco de abuso por cliente que compra lista: mitigado por base legal obrigatória, limite de volume
  para contas novas e suspensão automática se as reclamações passarem de 0,3%.

## Alternativas consideradas

- Enviar pelo SMTP da hospedagem (cPanel): limites baixos por hora e risco de bloquear o e-mail da
  empresa inteira. Fica só para volumes pequenos.
- Integrar com uma ferramenta pronta (RD Station, Brevo) em vez de ter o módulo: perde a ligação direta
  com leads, conversas e painel do gestor, que é o diferencial.
