# Inspetor de E-mails

Cliente de e-mail web com **detecção de golpes**. Conecta às contas da equipe por IMAP ou POP3, com envio
por SMTP (como o Thunderbird), para **receber, analisar, responder e organizar** mensagens, e também lê **arquivos de
e-mail brutos** (`.eml` ou arquivos Maildir do servidor, como `1784721847.M380488P4287.server01…`).

Cada mensagem é classificada (golpe, suspeito, spam, atenção, normal) com os motivos explicados em
português.

## Funcionalidades

**Contas de e-mail (IMAP ou POP3, envio por SMTP)**

- Várias contas por pessoa; as pastas do servidor (Entrada, Spam, Enviados, Lixeira…) aparecem na barra lateral.
- **POP3** para provedores sem IMAP: só a caixa de entrada; "lida" fica no navegador; Spam e Lixeira não
  existem no servidor, então o app oferece "Excluir do servidor" (com confirmação).
- Sincronização incremental: baixa as 150 mais recentes na primeira vez, depois só as novas; verifica a
  cada 3 minutos com a pasta aberta e reflete o que mudou em outros programas (lidas, movidas, apagadas).
- Ações no servidor: marcar como lida/não lida, **mover para Spam**, "não é spam", Lixeira, excluir.
- **"Mover N golpes para Spam"** com um clique, a partir da classificação.
- **Pastas como no Thunderbird:** criar pastas e subpastas no servidor, renomear, apagar, **Arquivar** e
  **Mover para…**; toda conta IMAP tem Spam e Arquivo.
- Escrever, responder, responder a todos e encaminhar, com anexos (até 3 MB) e cópia salva em "Enviados".
- Aviso ao responder uma mensagem classificada como golpe.

**Análise de arquivos**

- Cada envio de arquivos vira uma pasta salva, com título editável, fixar e excluir.

**Em tudo**

- Painel com gráficos: distribuição, e-mails por dia, domínios que mais enviaram e sinais mais frequentes
  (cada gráfico também em tabela).
- Leitura segura: HTML isolado sem scripts, links desativados (o destino real fica na aba Links), anexos
  nunca abertos, imagens externas bloqueadas.
- Domínios `xn--…` (acentos, cirílico) traduzidos para a forma legível; detecção de alfabetos misturados.
- **Conversas:** mensagens que respondem umas às outras ficam juntas (cabeçalhos de resposta ou mesmo
  assunto com alguém em comum), com quem escreveu, prévia de duas linhas e a pior classificação da
  conversa; uma barra acima da leitura pula entre as mensagens. Dá para desagrupar no menu "Exibição".
- **Tela ajustável como no Thunderbird:** arraste a divisória (ou use o teclado) para mudar o tamanho
  da lista; leitura ao lado ou embaixo; a escolha fica lembrada neste navegador.
- **Letra trocada destacada:** quando o remetente ou um link imita outro domínio («rn» no lugar de
  «m», «а» cirílico, «0» no lugar de «o», letra a mais), o app mostra os dois lado a lado e marca a
  diferença. Vale para bancos, governo, portais, assinatura digital e o **domínio da própria empresa**
  (golpe do falso diretor).
- **Domínio recém-criado:** remetente ou link de um domínio registrado há menos de 30 dias ganha
  alerta (menos de 7 dias pesa como golpe). O servidor consulta só o nome do domínio no registro
  oficial (RDAP), com cache de 7 dias; `DOMAIN_AGE_LOOKUP=off` desliga.
- **Revise antes de enviar:** o app avisa quando o texto fala em anexo e nenhum arquivo foi anexado,
  e quando um destinatário tem domínio parecido com o de alguém conhecido (o erro que manda contrato
  ou boleto para um golpista).
- **Pastas abrem na hora:** a leitura e a análise ficam guardadas (cifradas com o cofre) e só o que
  mudou é processado de novo.
- **Quem é o remetente:** "primeira vez que escreve", histórico com datas e assuntos, nota de
  confiança de 0 a 100 explicada e **selo verde** para remetentes conhecidos (SPF e DKIM aprovados e
  histórico).
- **QR Code nas imagens:** o app lê o QR Code das imagens e mostra o destino (ou o recebedor do
  Pix) sem você apontar a câmera; destino suspeito vira alerta.
- Alerta para pedido de **troca de conta bancária ou chave Pix** (repasse de aluguel, sinal, fornecedores).
- Precisão do detector medida a cada mudança em 500 e-mails rotulados
  ([docs/qualidade-do-detector.md](docs/qualidade-do-detector.md)).
- Erro inesperado mostra uma tela amigável com **código para o suporte**; o mesmo código está no
  registro do servidor, sem dados pessoais.
- Exportação da lista de suspeitos e planilha CSV; celular.
- **Temas e marca da empresa:** temas prontos e da comunidade, editor com logo e nome da empresa, cores
  dos modos claro e escuro, exportar e importar tema ([docs/temas.md](docs/temas.md)). As cores de alerta
  de golpe nunca mudam.

**Login da equipe** ([docs/login-da-equipe.md](docs/login-da-equipe.md))

- Simples como um webmail: **usuário e senha**; quem quiser liga a **verificação em duas etapas**
  pelo celular.
- O administrador **cadastra** cada pessoa (o app gera uma senha temporária, trocada no primeiro
  acesso), **gera nova senha** para quem esqueceu e **desativa** quem sai: o acesso cai na hora.
  Trilha de auditoria de entradas, cadastros e desativações.
- **Cargos** (administrador, gestor, corretor, auditor) conferidos no servidor e **trilha de
  auditoria** com tela: quem abriu, enviou e mudou o quê, sem guardar conteúdo.
- **Senhas dos e-mails cifradas no servidor** (cifra de envelope, chave mestra fora do banco), com
  rotação da chave; as contas acompanham a pessoa em qualquer computador.
- **E-mail novo na hora:** o servidor fica ouvindo a Caixa de Entrada (IMAP IDLE) e a tela atualiza
  sozinha, com o selo "ao vivo"; caiu, reconecta sozinho.
- **Várias réplicas:** com `REDIS_URL`, o bloqueio por tentativas vale para todas; sem ele, o banco
  guarda as tentativas.
- **Caixa da equipe (contato@):** várias pessoas atendem a mesma conta, com status (novo, em
  andamento, resolvido), responsável, filtros "minhas" e "sem responsável", aviso de "fulano está
  respondendo" e pergunta antes de responder em dobro. **Notas internas** com `@menção`, que o
  cliente nunca vê. Tudo ao vivo, mesmo com várias réplicas ([docs/caixa-da-equipe.md](docs/caixa-da-equipe.md)).
- **Tema da empresa e política do cofre:** o administrador define o tema para todos e pode exigir o
  cofre e um tempo máximo de bloqueio, com relatório de quem cumpre.
- Liga com o PostgreSQL da empresa (`docker compose --profile equipe up -d`); sem banco, vale o
  código de acesso da equipe.
- **Assinatura por conta** com a logo da empresa embutida na mensagem (nunca link externo) e
  versão em texto.

**Integrações com CRM** ([docs/integracoes-crm.md](docs/integracoes-crm.md))

- Ao abrir um e-mail, mostra quem é o remetente no CRM (empresa, telefones, link para o cadastro).
- **Buscar imóvel** por código, bairro, cidade, finalidade, dormitórios e preço e **responder com o
  imóvel** num clique; "Inserir imóvel" na janela de escrita.
- ImobiBrasil (imóveis e lead), Kenlo, Vista, Jetimob, qualquer CRM imobiliário pelo XML dos portais,
  HubSpot, Pipedrive, RD Station CRM, Bitrix24 e **API personalizada** para qualquer outro.
- **CRM da empresa:** com o login da equipe, o administrador conecta uma vez e todos usam, sem ver as
  chaves (cifradas no servidor).

**Segurança no próprio app** ([docs/seguranca/](docs/seguranca/README.md))

- **Cofre com senha:** e-mails, senhas e chaves de CRM cifrados neste navegador, com bloqueio
  automático por inatividade.
- **A tela não trava:** a leitura e a análise rodam em segundo plano (Web Worker), com novas
  tentativas; mil e-mails de uma vez sem congelar a tela.
- **Configurações num lugar só** (engrenagem): Minha conta, Contas de e-mail, Equipe, Aparência,
  Integrações, Segurança e Sobre.
- **Segurança** (nas configurações): o que precisa de atenção, o que está guardado, apagar análises antigas
  ou tudo deste navegador.

## Instalar no servidor da empresa (recomendado)

O caminho principal é rodar o Inspetor no **servidor próprio**, em Docker, com HTTPS automático pelo
Caddy. Servidor mínimo: 2 vCPU, 4 GB de RAM, 40 GB de disco, Ubuntu 24.04 e um domínio apontado para ele.

```bash
git clone <endereço-do-repositório> inspetor-emails && cd inspetor-emails
cp .env.example .env          # preencha DOMAIN, APP_ACCESS_CODE e MAIL_ALLOWED_HOSTS
docker compose up -d --build  # app + Caddy; o certificado HTTPS sai sozinho
curl https://SEU_DOMINIO/api/health
```

Cada versão também sai como **imagem pronta** (amd64 e arm64, com SBOM e proveniência) no GitHub
Container Registry: informe `INSPETOR_IMAGE` e `APP_VERSION` no `.env` e use
`docker compose pull && docker compose up -d`.

Passo a passo completo (firewall, atualização, backup, sem Docker, solução de problemas):
[docs/servidor-proprio.md](docs/servidor-proprio.md).

| Variável                | Obrigatória  | Exemplo                                             | Para que serve                                                                                         |
| ----------------------- | ------------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `DOMAIN`                | sim (Docker) | `inspetor.suaempresa.com.br`                        | Endereço do site; o Caddy emite o certificado HTTPS para ele.                                          |
| `APP_ACCESS_CODE`       | **sim**      | uma frase longa e aleatória (12+ caracteres)        | Código que a equipe digita no app. Em produção o servidor **não sobe** sem ele.                        |
| `MAIL_ALLOWED_HOSTS`    | recomendada  | `server01.imobilivre.com.br,*.gmimobiliaria.com.br` | Servidores de e-mail que o app pode acessar. Impede o uso do site para conectar em outros.             |
| `SOURCE_URL`            | recomendada  | `https://github.com/sua-org/inspetor-emails`        | Link "Código aberto" no app, exigido pela AGPL-3.0 para quem oferece o app pela rede.                  |
| `RATE_LIMIT_PER_MINUTE` | não          | `120`                                               | Pedidos à API de e-mail por minuto e por IP. Protege o código de acesso contra tentativas em massa.    |
| `CRM_ALLOWED_HOSTS`     | não          | `*.vistahost.com.br,admin01.imobibrasil.net`        | Endereços que as integrações com CRM podem acessar (XML, API personalizada). Vazio = qualquer público. |

> Nunca defina `MAIL_ALLOW_PRIVATE_HOSTS` em produção: o servidor se recusa a subir com ela.

### Sem Docker

```bash
npm ci
npm run build && npm run build:server
NODE_ENV=production APP_ACCESS_CODE="..." MAIL_ALLOWED_HOSTS="..." npm start   # porta 3000
```

Coloque um proxy com HTTPS na frente (Caddy, nginx) e defina `TRUST_PROXY=true`.

## Desenvolver na sua máquina

Requisitos: Node.js 26 (LTS) ou superior. O `.nvmrc` traz a versão: com nvm, `nvm use`.

```bash
npm install
npm run dev        # http://localhost:5173 — o site e a API de e-mail (/api/*)
```

| Script                 | O que faz                                                             |
| ---------------------- | --------------------------------------------------------------------- |
| `npm run dev`          | site + API em modo desenvolvimento (mesmo código do servidor próprio) |
| `npm run build`        | checagem de tipos + build do site (`dist/`)                           |
| `npm run build:server` | compila o servidor próprio (`dist-server/`)                           |
| `npm start`            | sobe o servidor próprio (site + API) na porta 3000                    |
| `npm run test`         | testes automatizados (Vitest), incluindo IMAP/SMTP                    |
| `npm run lint`         | ESLint                                                                |
| `npm run check`        | tipos + lint + testes (o mesmo que a CI executa)                      |

## Publicar na Vercel (opcional)

A Vercel continua funcionando como alternativa, com o mesmo código.

1. Envie o projeto para um repositório no GitHub e importe em [vercel.com/new](https://vercel.com/new).
2. Antes do primeiro deploy, em **Settings → Environment Variables**, cadastre `APP_ACCESS_CODE` e
   `MAIL_ALLOWED_HOSTS` (mesma tabela acima).
3. Clique em **Deploy**. Passe o endereço do site e o código de acesso para a equipe.

> O plano gratuito (Hobby) da Vercel é para uso pessoal/não comercial; para uso da empresa, verifique os
> termos e o plano Pro. Na Vercel, anexos ficam limitados a 3 MB por causa do limite de requisição.

### Configuração da conta no app

Use o mesmo e-mail e senha do Thunderbird/webmail. Padrão em hospedagens cPanel:

- **Recebimento (IMAP, recomendado):** `mail.seudominio.com.br`, porta **993**, SSL/TLS
- **Recebimento (POP3):** `mail.seudominio.com.br`, porta **995**, SSL/TLS (ou 110 com STARTTLS). Escolha
  em "Configurações do servidor → Como receber os e-mails".
- **Envio (SMTP):** `mail.seudominio.com.br`, porta **465**, SSL/TLS
- Se o certificado não bater com `mail.seudominio`, use o nome do servidor da hospedagem
  (ex.: `server01.imobilivre.com.br`).

## Segurança e privacidade

O app lida com e-mails da empresa, então segurança faz parte da definição de pronto. Detalhes,
auditoria e a matriz ISO/IEC 27001, 27701, OWASP e LGPD em [docs/seguranca/](docs/seguranca/README.md).

| Onde                         | O que acontece                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Navegador                    | Mensagens, análises, senhas e chaves de CRM ficam no IndexedDB **deste navegador**. Sem o cofre, quem copiar o perfil do navegador consegue ler os dados. Com o **cofre com senha** (opcional, recomendado), tudo é cifrado com AES-GCM 256 e uma chave derivada da senha (PBKDF2-SHA256, 600 mil iterações), que só existe na memória enquanto o app está desbloqueado; bloqueio automático por inatividade. |
| Segurança (configurações)    | Mostra o que precisa de atenção (cofre, certificado ignorado, CRM sem https, código de acesso), quanto está guardado, apaga análises antigas e **apaga tudo** deste navegador.                                                                                                                                                                                                                                |
| Leitura                      | HTML do e-mail num quadro isolado sem scripts, sem links clicáveis e sem imagens externas (a menos que a pessoa libere); anexos nunca são abertos.                                                                                                                                                                                                                                                            |
| Servidor (próprio ou Vercel) | Recebe a senha a cada pedido (por HTTPS), conecta ao servidor de e-mail e responde. **Nada é gravado**: sem banco de dados, sem logs com senha ou conteúdo (o registro guarda só método, rota, status e tempo, mais uma trilha de eventos de segurança com IP).                                                                                                                                               |
| Proteções da API             | Código de acesso da equipe (obrigatório em produção, comparação em tempo constante, **bloqueio após 10 erros**); só JSON do próprio site (contra CSRF); limite de pedidos por minuto; listas de servidores permitidos; bloqueio de rede interna (SSRF, inclusive formas IPv6 e NAT64); só portas de e-mail; TLS 1.2+; validação de todos os dados recebidos.                                                  |
| Integrações com CRM          | Chaves cifradas no navegador como as senhas; vão ao servidor só na hora da busca e não são gravadas. Só https, sem acesso à rede interna (checado na conexão e em cada redirecionamento), limites de tempo e tamanho, lista opcional `CRM_ALLOWED_HOSTS`.                                                                                                                                                     |
| Código e entrega             | CI com `npm audit`, CodeQL, Semgrep, gitleaks, Trivy, SBOM e 85 testes de ataque; Dependabot; ações fixadas por commit.                                                                                                                                                                                                                                                                                       |

Recomendações: ativar o cofre em todo computador da equipe, usar o app só em computadores de confiança
e trocar o `APP_ACCESS_CODE` quando alguém sair da equipe. Cada pessoa conecta a própria conta no
próprio navegador. Falhas de segurança: [SECURITY.md](SECURITY.md).

## Arquitetura

```
server/
├── standalone.ts         Servidor próprio (Node): site + API + /api/health, desligamento gracioso
├── http/app.ts           Rotas HTTP sem framework, cabeçalhos de segurança, limite de pedidos
├── http/static.ts        Arquivos do site com cache correto e volta ao app em qualquer rota
├── mail/handlers.ts      Roteamento + validação (zod) — independente de framework
├── mail/imap.ts          imapflow: pastas, sincronização, download, mover/marcar, salvar em Enviados
├── mail/pop3.ts          cliente POP3 próprio (TLS/STLS, UIDL, RETR, DELE), sem dependências
├── mail/smtp.ts          nodemailer: monta a mensagem uma vez, envia e reaproveita para "Enviados"
├── mail/guard.ts         código de acesso, lista de servidores, portas permitidas, bloqueio de rede interna
├── security/             bloqueio de força bruta, guarda da API (só JSON, mesma origem), faixas de IP proibidas
├── crm/handlers.ts       Integrações: /api/crm/* (testar, clientes, imóveis, lead) — independente de framework
├── crm/providers/        Um conector por CRM (XML dos portais, Vista, Jetimob, HubSpot, Pipedrive, RD, Bitrix24, API personalizada)
├── crm/http.ts           Cliente HTTP defensivo: só https, sem rede interna, limites de tempo e tamanho
├── db/schema.sql         esquema inicial do PostgreSQL (rascunho para a R1; veja docs/banco-de-dados.md)
├── mail/trim.ts          reduz mensagens > 3 MB (limite da Vercel) mantendo textos e nomes de anexos
└── dev-api-plugin.ts     serve /api/* no `npm run dev` com o mesmo código do servidor próprio
api/mail/[op].ts          Função da Vercel (adaptador fino, opcional) → server/mail
api/crm/[op].ts           Função da Vercel para as integrações → server/crm
deploy/Caddyfile          HTTPS automático na frente do app
Dockerfile                Imagem de produção (multi-stage, usuário sem privilégios, 15 MB de dependências)
docker-compose.yml        App + Caddy; banco, fila e worker já previstos para a próxima release
src/
├── shared/mail-api.ts    Contrato da API (tipos + schemas) usado pelos dois lados
├── shared/crm-*.ts       Catálogo de CRMs e contrato das integrações
├── themes/               Formato aberto de tema, validação, temas do app e da comunidade
├── core/                 Motor puro: leitura MIME, punycode e regras de risco
├── storage/              IndexedDB: pastas, mensagens, contas (com migração de versão); vault.ts = cofre com senha
├── services/mail/        Cliente da API, sincronização incremental, composição de respostas
├── services/             Leitura de arquivos, inspeção em lote, exportações
├── state/                Stores Zustand: pastas/análise, contas/sincronização, tela
├── features/             Telas: accounts, compose, folders, overview (gráficos), messages, reader, security…
└── components/ui/        Componentes shadcn/ui (Radix + Tailwind)
```

Decisões principais:

- **Bytes originais são a fonte da verdade.** O banco guarda a mensagem bruta; a análise é sempre
  derivada dela — quando as regras melhoram, basta reabrir a pasta.
- **Servidor próprio como alvo principal** ([ADR-001](docs/adr/0001-servidor-proprio.md)); a Vercel é
  um adaptador a mais do mesmo núcleo.
- **Servidor sem estado.** O app não guarda nada; escala e cai sem perder dados.
- **Contrato único** (`src/shared/mail-api.ts`) validado em tempo de execução no servidor.
- **Imports com extensão `.js`** no código do servidor: o Node e a Vercel executam ESM puro
  (o `tsconfig.server.json` usa `NodeNext` para garantir isso na checagem de tipos).

### Como adicionar uma nova verificação de golpe

1. Crie a regra (por exemplo em `src/core/analysis/rules/content-rules.ts`):

   ```ts
   export const pixRule: Rule = {
     id: 'pix-key-change',
     label: 'Pede troca de chave Pix',
     evaluate({ normalizedContent }) {
       if (!normalizedContent.includes('nova chave pix')) return [];
       return [
         signalsFor('pix-key-change').danger('phishing', 30, 'Pede pagamento para uma nova chave Pix.'),
       ];
     },
   };
   ```

2. Registre em `DEFAULT_RULES` (`src/core/analysis/rules/index.ts`) e escreva um teste.

Marcas, palavras-isca e domínios oficiais ficam em `src/core/analysis/lexicon.ts`; os limiares de
classificação, em `src/core/analysis/classify.ts`.

## Testes

- Motor, armazenamento (inclusive migração do banco), filtros, gráficos, exportação e sanitização de HTML.
- **Qualidade do detector:** 500 e-mails rotulados; a CI falha se a acurácia, a precisão, a detecção
  de golpes e spam ou o alarme falso piorarem mais de 0,5 ponto (`npm run detector:report`).
- **POP3 de verdade:** um servidor POP3 de teste (com TLS direto e STLS) exercita login, senha errada,
  sincronização, escape de pontos, exclusão só com QUIT e servidor sem UIDL.
- **Integração IMAP/SMTP de verdade:** os testes sobem um servidor IMAP (hoodiecrow) e um SMTP
  (smtp-server) locais e exercitam login, senha errada, pastas, sincronização, mover para Spam/Lixeira,
  envio com anexo e cópia em Enviados.
- Proteções do servidor (SSRF, portas, lista de servidores, código de acesso).
- **Testes de ataque** (`npm run test:security`, 85 testes): força bruta, CSRF, protótipo, IP falso
  no `X-Forwarded-For`, SSRF com IPv6/NAT64/números decimais, injeção de cabeçalho no SMTP, servidor
  POP3 malicioso, 31 testes de HTML hostil contra o leitor, cofre (nenhum texto aberto no banco do navegador),
  bloqueio automático e "apagar tudo".
- **Integrações com CRM:** um servidor que imita as APIs (formatos da documentação de cada fornecedor)
  exercita cada conector — XML VRSync e Carga ZAP, Vista, Jetimob paginado, HubSpot, Pipedrive, RD,
  Bitrix24, lead do ImobiBrasil e API personalizada — além de bloqueio de rede interna, gzip e limite de tamanho.
- Servidor próprio: site, cache, rotas, saída da pasta do site, limite de pedidos, corpo grande demais e
  recusa de subir em produção sem código de acesso.

Os testes usam apenas e-mails sintéticos — nunca versione e-mails reais (o `.gitignore` bloqueia `*.eml`).

## Limitações conhecidas

- Anexos enviados: até 3 MB no total (limite herdado da Vercel, mantido igual nos dois modos por enquanto). Mensagens recebidas acima de 3 MB
  chegam sem o conteúdo dos anexos (nomes e tipos aparecem, a análise funciona).
- Sem notificação do sistema (push): com o login da equipe, o e-mail novo aparece na hora com o app
  aberto; sem login, a caixa é verificada a cada 3 minutos.
- Texto simples no envio (sem formatação HTML).
- A classificação é automática e **não é garantia**. Na dúvida: não clique, não responda e confirme
  pelo site ou telefone oficial da empresa.

## Roadmap, contribuição e licença

O Inspetor é um projeto **open source em evolução contínua** — nunca tratado como versão final.

- **Roadmap:** [ROADMAP.md](ROADMAP.md) (releases R0 a R4, com os critérios para avançar).
- **Banco de dados:** [docs/banco-de-dados.md](docs/banco-de-dados.md) (como o PostgreSQL entra na R1).
- **E-mail marketing:** [ADR-0007](docs/adr/0007-email-marketing.md) (custo por disparo, regras e prazos).
- **Integrações com CRM:** [docs/integracoes-crm.md](docs/integracoes-crm.md) (como conectar e como criar um conector).
- **Segurança e LGPD:** [docs/seguranca/](docs/seguranca/README.md) (auditoria, ameaças, controles ISO, incidentes).
- **Como contribuir:** [CONTRIBUTING.md](CONTRIBUTING.md) · [Código de conduta](CODE_OF_CONDUCT.md).
- **Falhas de segurança:** [SECURITY.md](SECURITY.md) — nunca abra issue pública.
- **Decisões de arquitetura:** [docs/adr/](docs/adr/).
- **Histórico de versões:** [CHANGELOG.md](CHANGELOG.md).
- **Licença:** [AGPL-3.0](LICENSE). Módulos comerciais futuros ficarão em `ee/`, sem nunca tirar
  funcionalidades de proteção do núcleo aberto.
