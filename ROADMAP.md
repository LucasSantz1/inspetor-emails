# Roadmap

O Inspetor de E-mails **nunca é tratado como sistema final**. Este roadmap é revisto a cada release, e
qualquer pessoa pode propor mudanças por issue ou RFC. Cada release só começa quando a anterior cumpre um
critério medido.

> **Foco atual: só desenvolvimento.** Preços, planos pagos, piloto pago, metas de clientes pagantes e
> datas de lançamento estão [em espera](#plano-comercial-em-espera), com o que fazer para retomar. As
> releases não têm data: avançam por critério técnico.

| Release                             | Foco                                             | Critério para avançar                                                                       |
| ----------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| **R0 · Uso em casa**                | Base no servidor próprio, precisão medida        | Detector ≥ 95% em 500 e-mails rotulados                                                     |
| **R1 · Trabalho em equipe** (atual) | Login, cargos, tempo real e caixa compartilhada  | Duas semanas de uso da equipe sem erro bloqueante; testes de permissões e isolamento verdes |
| R2 · Versão 1.0                     | Painéis, relatórios, e-mail marketing, prontidão | Teste de invasão sem achado crítico ou alto; atualização sem perda de dados; detector ≥ 97% |
| R3 · Inteligência e integrações     | IA, WhatsApp, CRM nos dois sentidos              | IA avaliada num conjunto rotulado; nenhum dado sai do servidor sem opção explícita          |
| R4 · Plataforma                     | Grandes empresas                                 | Revisão a cada release                                                                      |

## R0 · Uso em casa (sprints 1 a 4)

- [x] Servidor próprio em Docker com HTTPS (PLT-01) — base entregue na 0.3.0
- [x] Licença, guia de contribuição e código de conduta (OSS-01)
- [x] Recebimento por POP3 (PLT-14) — antecipado, entregue na 0.4.0
- [x] Temas, editor e logo da empresa (PLT-15) — antecipado, entregue na 0.5.0 ([docs/temas.md](docs/temas.md))
- [x] Integrações com CRM: cliente no e-mail, buscar e inserir imóvel, lead no ImobiBrasil (INT-01 a INT-04) — antecipado, entregue na 0.6.0 ([docs/integracoes-crm.md](docs/integracoes-crm.md))
- [x] Segurança da plataforma: auditoria com correções, cofre com senha, central de segurança, CI de segurança e matriz ISO/LGPD (SEC-01 a SEC-05) — entregue na 0.7.0 ([docs/seguranca/](docs/seguranca/README.md))
- [x] Imagem Docker publicada pela CI a cada versão, com SBOM (OPS-01) — Sprint 1, versão 0.8.0
- [x] Precisão do detector medida na CI (SEG-01) — Sprint 2, versão 0.9.0 ([docs/qualidade-do-detector.md](docs/qualidade-do-detector.md))
- [x] Erros com contexto, sem dados pessoais (PLT-04) — Sprint 2, versão 0.9.0
- [x] Letra trocada destacada (SEG-02) — Sprint 2, versão 0.9.0
- [x] Conversas agrupadas com prévia (PRD-01) — Sprint 3, versão 0.10.0
- [x] Painéis ajustáveis como no Thunderbird (PLT-02) — Sprint 3, versão 0.10.0
- [x] Aviso de domínio recém-criado (SEG-03) — entregue na 0.11.0
- [x] Aviso de anexo esquecido e destinatário estranho (SEG-04) — entregue na 0.11.0
- [x] Análise pronta guardada (PLT-03) — entregue na 0.11.0
- [x] Antecipadas da R1 (funcionam no navegador): primeira vez e histórico do remetente (SEG-05), nota de confiança e selo verde (SEG-06), QR Code em imagens (SEG-08) — entregue na 0.12.0

## R1 · Trabalho em equipe

- [x] Login individual com segundo fator e sessão em cookie seguro (PLT-05, SEC-08), convites e desativação (PLT-06), assinatura com a logo (PRD-10) — Sprint 5, versão 0.13.0 ([docs/login-da-equipe.md](docs/login-da-equipe.md))
- [x] Acesso simples como webmail: usuário e senha, cadastro pelo administrador com senha temporária, duas etapas opcional — versão 0.14.0 ([ADR-0012](docs/adr/0012-acesso-simples.md))
- [x] Configurações num lugar só (engrenagem com seções), versão 0.15.0
- [x] ImobiBrasil: token da API, servidor 1 ou 2, cadastro do remetente como cliente — versões 0.16 a 0.18
- [x] Cargos com permissões no servidor e trilha de auditoria (PLT-07), senhas dos e-mails cifradas no servidor com rotação da chave (PLT-08) — Sprint 6, versão 0.19.0 ([ADR-0013](docs/adr/0013-cargos-e-cofre-no-servidor.md))
- [x] E-mail novo na hora por IMAP IDLE (PLT-09), análise em segundo plano com fila e novas tentativas (PLT-10), CRM configurado uma vez para a empresa (INT-05), bloqueio de tentativas valendo para todas as réplicas (SEC-09) — Sprint 7, versão 0.20.0 ([ADR-0014](docs/adr/0014-tempo-real-segundo-plano-e-crm-da-empresa.md))

- [x] Pastas no servidor como no Thunderbird (criar, subpastas, renomear, apagar), Spam e Arquivo padronizados, Arquivar e Mover para — pedido do PO, versão 0.21.0

- [x] Caixa contato@ da equipe com responsável, status e aviso de resposta em duplicidade (PRD-02), notas internas com menções (PRD-03), tema da empresa definido pelo administrador (PLT-16), política que exige o cofre com relatório (SEC-10) — Sprint 8, versão 0.22.0 ([ADR-0015](docs/adr/0015-caixa-da-equipe-tema-e-politica.md))

Próximo: Sprint 9 — conhecer quem escreve, agora no servidor e para a equipe toda (histórico do
remetente e selo de confiança, SEG-05 e SEG-06), erros agrupados no GlitchTip (PLT-11) e a base do
e-mail marketing: contatos e listas com a base legal da LGPD (MKT-01). Depois, a Sprint 10: anexos e
QR Code em PDF inspecionados (SEG-07, SEG-08) e descadastro em um clique (MKT-03).

## R2 · Versão 1.0

Painel de leads e tempo até a 1ª resposta, painel do gestor (comparar períodos, mapa de calor, barras
que filtram), PDF com a marca, relatório semanal, modelos de resposta, corretor ortográfico, backup
testado, direitos do titular (LGPD), teste de invasão externo, relatório de segurança e privacidade para o encarregado (SEC-11), atualização com volta e
**e-mail marketing** com estimativa de envios e limite por servidor (ADR-0007).

## R3 · Inteligência e integrações

Triagem com IA, resumo do dia, tom de voz, WhatsApp, registrar o e-mail no histórico do cliente e agendar visita no CRM (INT-07, com Kenlo, ImobiBrasil e Vista), contatos do CRM nas campanhas (INT-06), catálogo para outros segmentos — produtos, pacotes e planos (INT-10), imagem assinada, aviso de dados sensíveis ao enviar e auditoria por versão maior (SEC-06, SEC-07, SEC-12), Salesforce e Zoho por OAuth (INT-08), conectores dedicados para Imobzi, Superlógica e Kenlo com clientes (INT-09), custo por lead (Meta Ads),
auditoria mensal, réguas automáticas e segmentação de campanhas, galeria online de temas da comunidade, 2 réplicas com métricas e alertas, logs para SIEM, instalação sem internet com IA local.

## R4 · Plataforma

SSO (OIDC/SAML) e SCIM, várias empresas isoladas por servidor, Kubernetes com Helm, API pública e
webhooks, memória institucional, base coletiva de golpes com opt-in, IP dedicado para e-mail marketing.

## Depois disso

Versões para contabilidade, advocacia e clínicas; aplicativo de celular; simulações de golpe para
treinar equipes; tradução para espanhol. Ideias novas entram pelas issues com o rótulo `ideia`.

## Plano comercial (em espera)

Guardado da versão anterior deste roadmap (outubro de 2026) para retomar quando fizer sentido. Enquanto
estiver em espera, nada aqui muda a ordem do backlog.

| Release             | Período        | Meta comercial                                                              | Critério       |
| ------------------- | -------------- | --------------------------------------------------------------------------- | -------------- |
| R1 · Piloto pago    | jan a mar 2027 | Cinco empresas trabalham em equipe: login, tempo real e caixa compartilhada | 4 de 5 renovam |
| R2 · Lançamento 1.0 | abr a jun 2027 | Versão 1.0 aberta, planos pagos, painéis, e-mail marketing                  | 20 pagantes    |
| R3 · Escala         | jul a dez 2027 | IA, WhatsApp, escrita no CRM e custo por lead                               | 40 pagantes    |
| R4 · Plataforma     | 2028           | Grandes empresas                                                            | Revisão anual  |

O que ficou parado no backlog: planos pagos com módulos ligados por licença (OSS-03); créditos, saldo e
franquia mensal do e-mail marketing (MKT-04, ADR-0007); plano hospedado com várias empresas (PLT-13 segue
como recurso técnico); piloto pago com cinco imobiliárias.

**Para retomar:**

1. Atualizar preços, planos e projeções do plano de negócios com o produto como estiver no dia.
2. Pôr datas nas releases pela velocidade medida (média das 3 últimas sprints), não pelo calendário antigo.
3. Definir o piloto: quantas empresas, se é pago e o critério de renovação.
4. Recolocar a OSS-03 antes da 1.0 (chave de licença que funciona offline; o núcleo segue inteiro sem `ee/`).
5. Devolver créditos e franquia à MKT-04.
6. Antes de vender um plano hospedado: auditoria externa do isolamento entre empresas.

Regra que vale com ou sem plano comercial: **nenhuma proteção fica fora do núcleo aberto**.
