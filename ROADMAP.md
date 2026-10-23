# Roadmap

O Inspetor de E-mails **nunca é tratado como sistema final**. Este roadmap é revisto a cada trimestre,
e qualquer pessoa pode propor mudanças por issue ou RFC. Cada release só começa quando a anterior bate
um critério medido.

| Release                      | Período        | Meta                                                                                     | Critério para avançar                   |
| ---------------------------- | -------------- | ---------------------------------------------------------------------------------------- | --------------------------------------- |
| **R0 · Uso em casa** (atual) | out a dez 2026 | A imobiliária usa o Inspetor no próprio servidor todos os dias, com a precisão medida    | Detector ≥ 95% em 500 e-mails rotulados |
| R1 · Piloto pago             | jan a mar 2027 | Cinco empresas trabalham em equipe: login, tempo real e caixa compartilhada              | 4 de 5 renovam                          |
| R2 · Lançamento 1.0          | abr a jun 2027 | Versão 1.0 aberta, planos pagos, painéis de leads e do gestor, e-mail marketing          | 20 pagantes                             |
| R3 · Escala                  | jul a dez 2027 | IA, WhatsApp, escrita no CRM e custo por lead                                            | 40 pagantes                             |
| R4 · Plataforma              | 2028           | Grandes empresas: SSO, várias empresas por servidor, conectores, base coletiva de golpes | Revisão trimestral                      |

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

## R1 · Piloto pago

- [x] Login individual com segundo fator e sessão em cookie seguro (PLT-05, SEC-08), convites e desativação (PLT-06), assinatura com a logo (PRD-10) — Sprint 5, versão 0.13.0 ([docs/login-da-equipe.md](docs/login-da-equipe.md))
- [x] Acesso simples como webmail: usuário e senha, cadastro pelo administrador com senha temporária, duas etapas opcional — versão 0.14.0 ([ADR-0012](docs/adr/0012-acesso-simples.md))
- [x] Configurações num lugar só (engrenagem com seções), versão 0.15.0
- [x] ImobiBrasil: token da API, servidor 1 ou 2, cadastro do remetente como cliente — versões 0.16 a 0.18
- [x] Cargos com permissões no servidor e trilha de auditoria (PLT-07), senhas dos e-mails cifradas no servidor com rotação da chave (PLT-08) — Sprint 6, versão 0.19.0 ([ADR-0013](docs/adr/0013-cargos-e-cofre-no-servidor.md))

Login individual com MFA e sessão em cookie seguro (SEC-08), bloqueio de força bruta compartilhado no Redis (SEC-09), política do administrador que exige o cofre (SEC-10),
login e banco (PostgreSQL, veja `docs/banco-de-dados.md`), cargos e trilha de auditoria, cofre de senhas, e-mails em tempo real
(IMAP IDLE), análise em segundo plano (Redis), caixa contato@ compartilhada com notas, histórico do
remetente e selo de confiança no servidor (no navegador desde a 0.12.0), inspeção de anexos e QR Code em PDF (SEG-07), monitoramento de erros (GlitchTip) e a base
do e-mail marketing: contatos com base legal da LGPD e descadastro em um clique; tema da empresa definido pelo administrador para todos e assinatura de
e-mail com logo; integrações com CRM configuradas uma vez pelo administrador, com chaves no cofre (INT-05).

## R2 · Lançamento 1.0

Painel de leads e tempo até a 1ª resposta, painel do gestor (comparar períodos, mapa de calor, barras
que filtram), PDF com a marca, relatório semanal, modelos de resposta, corretor ortográfico, backup
testado, direitos do titular (LGPD), teste de invasão externo, relatório de segurança e privacidade para o encarregado (SEC-11), atualização com volta, planos pagos e
**e-mail marketing com custo por disparo** (primeiro disparo no fim de abril de 2027; ADR-0007).

## R3 · Escala

Triagem com IA, resumo do dia, tom de voz, WhatsApp, registrar o e-mail no histórico do cliente e agendar visita no CRM (INT-07, com Kenlo, ImobiBrasil e Vista), contatos do CRM nas campanhas (INT-06), catálogo para outros segmentos — produtos, pacotes e planos (INT-10), imagem assinada, aviso de dados sensíveis ao enviar e auditoria por versão maior (SEC-06, SEC-07, SEC-12), Salesforce e Zoho por OAuth (INT-08), conectores dedicados para Imobzi, Superlógica e Kenlo com clientes (INT-09), custo por lead (Meta Ads),
auditoria mensal, réguas automáticas e segmentação de campanhas, galeria online de temas da comunidade, 2 réplicas com métricas e alertas, logs para SIEM, instalação sem internet com IA local.

## R4 · Plataforma

SSO (OIDC/SAML) e SCIM, várias empresas isoladas por servidor, Kubernetes com Helm, API pública e
webhooks, memória institucional, base coletiva de golpes com opt-in, IP dedicado para e-mail marketing.

## Depois disso

Versões para contabilidade, advocacia e clínicas; aplicativo de celular; simulações de golpe para
treinar equipes; tradução para espanhol. Ideias novas entram pelas issues com o rótulo `ideia`.
