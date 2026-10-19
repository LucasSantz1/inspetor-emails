# Qualidade do detector

O detector é medido a cada mudança contra um conjunto de **500 e-mails rotulados** (SEG-01). Se
alguma métrica principal piorar mais de 0,5 ponto, a CI falha e o relatório aparece no resumo do
pull request.

## Resultado atual (versão 0.9.0)

| Métrica                           | Valor  |
| --------------------------------- | ------ |
| Acurácia geral (3 classes)        | 100%   |
| Precisão dos alertas de golpe     | 100%   |
| Golpes detectados                 | 100%   |
| Golpes no nível máximo ("golpe")  | 92,22% |
| Alarme falso em mensagens normais | 0%     |
| Spam detectado                    | 100%   |

A primeira medição, antes das correções desta versão, deu **75,4%** de acurácia e achou quatro
falhas reais, todas corrigidas e cobertas por teste:

1. Campanha de spam (mesma mensagem de vários domínios) contava como golpe; agora conta como spam,
   e só vira golpe quando quem envia se passa por outra empresa.
2. Muitos pontos de spam levavam ao nível "suspeito"; agora só pontos de golpe e de cautela levam.
3. Pedido de **troca de conta bancária ou chave Pix** (fraude comum em repasse de aluguel, sinal
   e fornecedores) passava como normal; nova regra `bank-change`.
4. "Itaú Unibanco" com acento não era reconhecido como marca; DocuSign, Clicksign, ZapSign, D4Sign,
   ZAP Imóveis, Viva Real, OLX, QuintoAndar, WhatsApp e Magalu entraram na lista de marcas.

> **O que esse número significa e o que não significa.** O conjunto é sintético: os e-mails são
> gerados a partir de modelos de golpes, spam e mensagens reais do dia a dia, com nomes e domínios
> inventados. Ele mede se uma mudança **piorou** o detector nesses casos conhecidos. Não prova a
> precisão em e-mails reais, que têm variações que nenhum modelo cobre. O critério da R0
> ("≥ 95% em 500 e-mails") deve ser conferido também com e-mails reais anonimizados (abaixo).

## Como o conjunto é feito

- Arquivo: `src/test/corpus/generate.ts`, com semente fixa: o mesmo conjunto em toda máquina.
- 180 golpes, 120 spams e 200 legítimos, em 34 tipos de mensagem. Exemplos:
  - **golpes:** banco ou Receita falsos, taxa dos Correios, domínio com letra trocada, falso
    diretor com o domínio da empresa imitado, boleto falso, troca de chave Pix, DocuSign e portal
    imobiliário falsos, anexo HTML ou executável;
  - **spam:** marcado pelo servidor, marketing de domínio barato, destinatários ocultos;
  - **legítimos:** cliente interessado em imóvel, lead de portal, banco verdadeiro, colega,
    fornecedor com PDF, boleto de condomínio, assinatura digital verdadeira, newsletter assinada,
    cliente de outros segmentos (pacotes, planos, produtos).
- O **rótulo é o que uma pessoa atenta diria**, nunca o que o detector responde.
- A pasta inteira passa pelo `analyzeBatch`, como no app (detecção de campanha incluída).

## Métricas

| Métrica                       | Conta                                                       |
| ----------------------------- | ----------------------------------------------------------- |
| Acurácia geral                | Mensagens com o rótulo certo (golpe, spam ou legítimo)      |
| Precisão dos alertas de golpe | Dos alertas "golpe" ou "suspeito", quantos eram golpe       |
| Golpes detectados             | Dos golpes, quantos receberam "golpe" ou "suspeito"         |
| Alarme falso em legítimos     | Das mensagens legítimas, quantas receberam alerta ou "spam" |
| Spam detectado                | Dos spams, quantos receberam "spam"                         |

"Atenção" conta como legítimo: é um aviso leve, não um alarme. Travas na CI: nenhuma das cinco
métricas acima piora mais de 0,5 ponto (`baseline.json`), alarme falso no máximo 5% e pelo menos
90% dos golpes detectados.

## Comandos

```bash
npm run detector:report     # gera relatorio-detector.md
npm run detector:baseline   # grava a nova linha de base (só quando a mudança melhora)
```

Mudou uma regra e o detector melhorou? Rode `detector:baseline` e versione o `baseline.json`
junto, explicando no pull request o que melhorou. Piorou em algum caso de propósito? Explique e
peça revisão: a trava existe para essa conversa acontecer.

## Medir com e-mails reais anonimizados

E-mails reais **nunca** entram no repositório (o `.gitignore` bloqueia `*.eml`). Para medir na sua
máquina:

```text
minha-pasta/
├── golpe/      *.eml
├── spam/       *.eml
└── legitimo/   *.eml
```

```bash
CORPUS_DIR=/caminho/minha-pasta npx vitest run src/core/evaluation
```

O relatório sai no terminal. Antes de juntar e-mails para essa pasta, tire nomes, telefones,
CPFs e endereços de clientes do corpo (os cabeçalhos de autenticação e os domínios podem ficar,
porque são o que o detector usa). Guarde a pasta com o mesmo cuidado dos e-mails originais e
apague quando terminar (LGPD, art. 6º, III e art. 16).

## Próximos passos

- Juntar 500 e-mails reais anonimizados da imobiliária de uso em casa para o critério da R0.
- Usar o mesmo relatório na auditoria mensal (SEG-09) e no botão "isto é golpe" (fila de revisão).
