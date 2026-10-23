# Matriz de controles: ISO/IEC 27001, 27701, OWASP e LGPD

Mostra, controle a controle, **o que o software já faz** e **o que a empresa que instala precisa
fazer**. Certificação ISO é da organização (ela precisa de um sistema de gestão — SGSI/SGPI —,
riscos, auditorias internas e um organismo certificador); o Inspetor é feito para não atrapalhar
e para fornecer as evidências técnicas.

Legenda: ✅ atendido no produto · 🟡 parcial / depende de configuração · 🔜 planejado (história) ·
🏢 responsabilidade de quem opera.

Normas consideradas: ISO/IEC 27001:2022 (Anexo A, 93 controles) e 27002:2022 (orientação);
ISO/IEC 27701:2025 (privacidade, agora norma independente); OWASP ASVS 5.0 (maio/2025, alvo
nível 2 — aplicações com dados pessoais); OWASP Top 10:2025; LGPD (Lei 13.709/2018) e
resoluções da ANPD.

## ISO/IEC 27001:2022 — Anexo A (controles que tocam o software)

| Controle                                    | O que pede                  | Como o Inspetor atende                                                                                                                                                                                                                                                      | Situação                                     |
| ------------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 5.1 Políticas                               | Política de segurança       | `SECURITY.md`, este diretório, código de conduta                                                                                                                                                                                                                            | ✅ / 🏢 aprovar a própria                    |
| 5.7 Inteligência de ameaças                 | Acompanhar ameaças          | Dependabot, `npm audit` semanal na CI, regras de golpe atualizadas                                                                                                                                                                                                          | ✅                                           |
| 5.12–5.13 Classificação e rotulagem         | Classificar a informação    | E-mail = confidencial (ver [lgpd.md](lgpd.md))                                                                                                                                                                                                                              | 🏢                                           |
| 5.14 Transferência de informação            | Proteger dados em trânsito  | HTTPS (Caddy/Vercel, HSTS), TLS 1.2+ com IMAP/POP3/SMTP e CRMs                                                                                                                                                                                                              | ✅                                           |
| 5.15 / 5.18 Controle e direitos de acesso   | Quem acessa o quê           | Login individual por usuário e senha, cadastro pelo administrador com senha temporária e desativação imediata (0.14); cada pessoa conecta só a própria conta; cargos (administrador, gestor, corretor, auditor) com permissões conferidas no servidor em cada pedido (0.19) | ✅                                           |
| 5.17 Informação de autenticação             | Proteger senhas             | Sem login da equipe: senhas cifradas no navegador (cofre opcional). Com login (0.19): senhas dos e-mails no servidor com cifra de envelope (chave por senha + chave mestra fora do banco), rotação com `npm run chaves:rotacionar`; o navegador guarda só a referência      | ✅                                           |
| 5.23 Serviços em nuvem                      | Segurança ao usar nuvem     | Servidor próprio como padrão; Vercel opcional documentada                                                                                                                                                                                                                   | ✅ / 🏢 contrato                             |
| 5.24–5.28 Incidentes                        | Plano, resposta, evidências | [resposta-a-incidentes.md](resposta-a-incidentes.md); trilha de segurança                                                                                                                                                                                                   | 🟡 / 🏢 executar                             |
| 5.30 Continuidade de TIC                    | Recuperação                 | Servidor sem estado (sobe de novo do zero); e-mails voltam do servidor de e-mail                                                                                                                                                                                            | ✅ / 🏢 backup do `.env`                     |
| 5.31 / 5.34 Requisitos legais e privacidade | LGPD                        | [lgpd.md](lgpd.md), eliminação local, minimização                                                                                                                                                                                                                           | ✅ / 🏢 RIPD                                 |
| 5.37 Procedimentos documentados             | Operação documentada        | `docs/servidor-proprio.md`, `.env.example`                                                                                                                                                                                                                                  | ✅                                           |
| 6.3 Conscientização                         | Treinar pessoas             | O detector explica cada alerta em português (educa a equipe)                                                                                                                                                                                                                | ✅ / 🏢 treinamento                          |
| 7.7 Mesa e tela limpas                      | Bloquear tela               | Bloqueio automático do cofre por inatividade                                                                                                                                                                                                                                | ✅                                           |
| 7.10 / 7.14 Mídias e descarte               | Apagar com segurança        | “Apagar tudo deste navegador”; cofre torna cópias ilegíveis                                                                                                                                                                                                                 | ✅                                           |
| 8.1 Dispositivos do usuário                 | Proteger o computador       | Cofre com senha, alerta na central                                                                                                                                                                                                                                          | 🟡 / 🏢 disco cifrado e antivírus            |
| 8.3 Restrição de acesso à informação        | Mínimo necessário           | Servidor não guarda nada; integrações “só leitura” recomendadas                                                                                                                                                                                                             | ✅                                           |
| 8.5 Autenticação segura                     | Bloqueio e força bruta      | Senha de 12+ caracteres sem as mais comuns, scrypt, segundo fator TOTP com recuperação, bloqueio por e-mail e por IP                                                                                                                                                        | ✅                                           |
| 8.7 Proteção contra malware                 | Anti-malware                | Anexos nunca abertos; detector alerta executáveis, macros, HTML/SVG                                                                                                                                                                                                         | ✅                                           |
| 8.8 Vulnerabilidades técnicas               | Gerir falhas                | `npm audit`, CodeQL, Semgrep, Trivy, Dependabot; auditoria por versão                                                                                                                                                                                                       | ✅                                           |
| 8.9 Configuração                            | Endurecimento               | Docker sem root, só leitura, sem capacidades; servidor não sobe inseguro em produção                                                                                                                                                                                        | ✅                                           |
| 8.10 / 8.11 Exclusão e mascaramento         | Apagar e minimizar          | Eliminação local; retenção de análises (90 dias)                                                                                                                                                                                                                            | ✅                                           |
| 8.12 Prevenção de vazamento                 | DLP                         | Aviso ao responder golpe; anexos limitados                                                                                                                                                                                                                                  | 🟡 → aviso de destinatário estranho (SEG-04) |
| 8.15 / 8.16 Registros e monitoramento       | Logs                        | Registro de pedidos sem dados; trilha de segurança; `/api/health`; trilha de auditoria por pessoa (0.19): entradas, e-mails abertos/enviados/organizados, CRM, equipe, tentativas negadas, só metadados, só inclusão, com tela e CSV                                        | 🟡 → SIEM (OPS-07, R3)                       |
| 8.20–8.22 Redes                             | Segmentação                 | Porta 3000 só local; SSRF bloqueado; listas de servidores permitidos                                                                                                                                                                                                        | ✅                                           |
| 8.23 Filtragem web                          | Bloquear sites maliciosos   | Links do e-mail não navegam; destinos analisados                                                                                                                                                                                                                            | ✅                                           |
| 8.24 Criptografia                           | Uso correto                 | AES-GCM 256, PBKDF2-SHA256 600 mil, TLS 1.2+, SHA-256 para comparar segredos                                                                                                                                                                                                | ✅                                           |
| 8.25 Ciclo de desenvolvimento seguro        | SSDLC                       | [desenvolvimento-seguro.md](desenvolvimento-seguro.md)                                                                                                                                                                                                                      | ✅                                           |
| 8.26 Requisitos de segurança da aplicação   | Requisitos                  | ASVS 5.0 nível 2 (abaixo)                                                                                                                                                                                                                                                   | 🟡                                           |
| 8.27 Arquitetura segura                     | Princípios                  | Servidor sem estado, defesa em profundidade, ADRs                                                                                                                                                                                                                           | ✅                                           |
| 8.28 Codificação segura                     | Boas práticas               | TypeScript estrito, validação zod, revisão, lint, testes de ataque                                                                                                                                                                                                          | ✅                                           |
| 8.29 Testes de segurança                    | Testar                      | 85 testes de ataque na CI; teste de invasão externo antes da 1.0                                                                                                                                                                                                            | 🟡 → OPS-04 (R2)                             |
| 8.31 Ambientes separados                    | Dev x produção              | `MAIL_ALLOW_PRIVATE_HOSTS` recusado em produção                                                                                                                                                                                                                             | ✅                                           |
| 8.32 Gestão de mudanças                     | Controle de mudanças        | Pull request com revisão, CI obrigatória, CHANGELOG                                                                                                                                                                                                                         | ✅                                           |

## ISO/IEC 27701:2025 — privacidade (pontos do produto)

| Tema                          | Como o Inspetor ajuda                                                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Minimização e finalidade      | O servidor não guarda e-mails; o navegador guarda só o que a pessoa abriu; retenção de análises                          |
| Direitos do titular           | Eliminação local completa; exportação em CSV; no servidor, exportar ou apagar um contato com registro (OPS-03, R2)       |
| Privacidade desde a concepção | Imagens externas bloqueadas, sem telemetria, sem terceiros por padrão                                                    |
| Operador x controlador        | A empresa que usa é a controladora; o projeto não recebe dados quando instalado no servidor próprio ([lgpd.md](lgpd.md)) |
| Registro de tratamento        | Inventário de dados em [lgpd.md](lgpd.md)                                                                                |

## OWASP ASVS 5.0 — nível 2 (capítulos)

| Capítulo                      | Situação | Observação                                                                |
| ----------------------------- | -------- | ------------------------------------------------------------------------- |
| V1 Codificação e sanitização  | ✅       | Sanitizador do leitor, CSV, React                                         |
| V2 Validação e lógica         | ✅       | zod em todas as rotas, limites                                            |
| V3 Segurança do front-end web | ✅       | CSP, COOP/CORP, quadro isolado, sem `innerHTML`                           |
| V4 API e serviços web         | ✅       | Só JSON, Content-Type, origem, operações explícitas                       |
| V5 Arquivos                   | ✅       | Tamanhos, nada é executado, caminhos dentro da pasta do site              |
| V6 Autenticação               | ✅       | Login individual, senha forte, scrypt, TOTP, bloqueio (0.13)              |
| V7 Sessão                     | ✅       | Cookie `__Host-` HttpOnly/Strict, inatividade 8 h, máx. 7 dias, revogação |
| V8 Autorização                | 🟡       | Cargos na R1 (PLT-07)                                                     |
| V9 Tokens autossuficientes    | n/a      | Não usa JWT                                                               |
| V10 OAuth/OIDC                | 🔜       | Salesforce/Zoho e SSO (INT-08, PLT-12)                                    |
| V11 Criptografia              | ✅       | AES-GCM, PBKDF2 600 mil, chaves não exportáveis em memória                |
| V12 Comunicação segura        | ✅       | TLS em tudo, HSTS                                                         |
| V13 Configuração              | ✅       | Recusa subir inseguro, sem `.map`, cabeçalhos                             |
| V14 Proteção de dados         | ✅       | Cofre, eliminação, sem cache da API (`no-store`)                          |
| V15 Arquitetura segura        | ✅       | Modelo de ameaças, ADRs, dependências com SBOM                            |
| V16 Registro e erros          | 🟡       | Logs sem dados e trilha de segurança; auditoria por usuário na R1         |
| V17 WebRTC                    | n/a      | —                                                                         |

## OWASP Top 10:2025

| Risco                               | Principais controles                                                 |
| ----------------------------------- | -------------------------------------------------------------------- |
| A01 Controle de acesso quebrado     | Código de acesso, origem, SSRF bloqueado (inclui IPv6)               |
| A02 Configuração insegura           | Recusa produção insegura, cabeçalhos, Docker endurecido, Trivy       |
| A03 Falhas na cadeia de suprimentos | Lockfile, `--ignore-scripts`, audit, Dependabot, SBOM, ações fixadas |
| A04 Falhas criptográficas           | AES-GCM/PBKDF2, TLS 1.2+, sem afirmações falsas                      |
| A05 Injeção                         | Sanitizador, zod, nodemailer (cabeçalhos), CSV                       |
| A06 Design inseguro                 | Servidor sem estado, modelo de ameaças                               |
| A07 Falhas de autenticação          | Bloqueio por tentativas, comparação constante                        |
| A08 Integridade de software e dados | CI obrigatória, temas só dados, ações por commit                     |
| A09 Falhas de registro e alerta     | Trilha de segurança JSON                                             |
| A10 Condições excepcionais          | Operações explícitas, tetos de memória, erros sem detalhes internos  |

## LGPD — artigos

| Artigo  | Exigência                                                  | Atendimento                                                                               |
| ------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 6º      | Princípios (finalidade, necessidade, segurança, prevenção) | Minimização, sem coleta no servidor, cofre                                                |
| 7º / 10 | Base legal                                                 | 🏢 a empresa define (em geral execução de contrato e legítimo interesse)                  |
| 16      | Eliminação ao fim do tratamento                            | Apagar análises antigas e apagar tudo                                                     |
| 18      | Direitos do titular                                        | 🏢 com apoio do app (busca, exportação, eliminação)                                       |
| 37      | Registro das operações                                     | Inventário em [lgpd.md](lgpd.md)                                                          |
| 38      | RIPD                                                       | Modelo em [lgpd.md](lgpd.md)                                                              |
| 46      | Medidas de segurança                                       | Esta matriz                                                                               |
| 47      | Sigilo de quem participa do tratamento                     | 🏢 termos com a equipe                                                                    |
| 48      | Comunicação de incidente                                   | [resposta-a-incidentes.md](resposta-a-incidentes.md) (3 dias úteis, Res. CD/ANPD 15/2024) |
| 49      | Sistemas que atendam padrões de segurança                  | Esta matriz e a auditoria                                                                 |
