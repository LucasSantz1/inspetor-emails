# Histórico de versões

Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e
[versionamento semântico](https://semver.org/lang/pt-BR/). Antes da 1.0, versões `0.x` podem mudar
sem aviso.

## [Não lançado]

Próximos passos na [ROADMAP.md](ROADMAP.md) (R1 · Trabalho em equipe, Sprint 9).

## [0.22.6] · 2026-12-03

### Mudou

- **ESLint 10** (antes 9), com `@eslint/js` 10 e **eslint-plugin-react-hooks 7** (o 5 não aceita o
  ESLint 10). A configuração usa o `defineConfig` do próprio ESLint.
- As regras novas acharam e corrigimos:
  - valores iniciais que nunca eram lidos (`no-useless-assignment`);
  - erros relançados sem a causa original (`preserve-caught-error`);
  - ícone de pasta criado durante a renderização, agora o componente `MailboxIcon`;
  - leitura da hora durante a renderização.
- O aviso "Vencido" do token do ImobiBrasil agora aparece sozinho quando o prazo passa com a tela
  aberta (`useNow`).
- A regra `react-hooks/set-state-in-effect` ficou como aviso: 10 telas ainda sincronizam estado num
  efeito (formulário que zera ao abrir, lista carregada ao montar). Corrigir isso pede refatorar essas
  telas, fora desta atualização.

## [0.22.5] · 2026-12-03

### Mudou

- **Vite 8** (antes 7) e **@vitejs/plugin-react 6** (antes 5). O Vite 8 empacota com o Rolldown: o
  build do app ficou cerca de 7 vezes mais rápido, e a divisão em pedaços (`charts`, `react`, `ui`)
  passou de `manualChunks` para `rolldownOptions.output.codeSplitting`, com o mesmo resultado.
- `vite.config.ts` importa o plugin da API de desenvolvimento com a extensão `.ts`, como pede o
  carregador de configuração nativo que o Vite vai adotar.

## [0.22.4] · 2026-12-03

### Mudou

- **Recharts 3** nos gráficos da Visão geral (antes 2.15). A aparência e o clique nas categorias da
  rosca continuam iguais: o clique agora usa a posição do setor, como pede a nova versão, e o realce
  ao passar o mouse e os números ao lado das barras foram ajustados para ficar como antes.

## [0.22.3] · 2026-12-03

### Mudou

- **Node.js 26 LTS** (antes 22): `.nvmrc`, imagem Docker (`node:26-alpine`), testes do GitHub e
  `@types/node` 26. O Node 26 é LTS desde outubro de 2026, com suporte até abril de 2029; o 22 sai de
  suporte em abril de 2027. Requisito para rodar na sua máquina: Node.js 26 ou superior.
- Testes: no Node 25 ou superior, o `localStorage` do próprio Node escondia o do jsdom. A preparação
  dos testes usa o do jsdom, como no navegador.

## [0.22.2] · 2026-12-03

### Mudou

- Dependências atualizadas (versões pequenas, sem mudança de uso): imapflow 2.12, nodemailer 10.6,
  fast-xml-parser 5.12, zustand 5.1, PGlite 0.6, Prettier 3.10, typescript-eslint 8.74 e outras
  ferramentas de desenvolvimento; ações do GitHub (CodeQL, Trivy, docker/login,
  dependency-review) nas versões novas.
- Dependabot agrupado: toda segunda-feira, no máximo um pull request com as atualizações pequenas do
  npm, um com as ações do GitHub e um para a imagem do Docker. Versões maiores continuam em pull
  requests separados. `@types/node` e a imagem `node` acompanham o Node 22 do projeto.

### Segurança

- Falhas publicadas depois da 0.22.1: imagem Docker com os pacotes do Alpine atualizados na hora do
  build (OpenSSL: CVE-2026-107494 e CVE-2026-124709; BusyBox: CVE-2026-140044); ferramentas de teste
  com `ws` e `cross-spawn` corrigidos (não vão para o servidor).

### Corrigido

- Integrações e contas criadas no mesmo milissegundo apareciam em ordem aleatória (e um teste falhava
  às vezes). Agora o desempate é pelo nome.
- Teste do segundo fator depois da rotação de chaves falhava às vezes (o código de teste podia cair
  dois passos de 30 s à frente). Só o teste mudou.

## [0.22.1] · 2026-10-28

Primeira verificação de segurança no GitHub. Detalhes no pull request.

### Segurança

- **zod 3.25 → 4.6.7** (GHSA-mrhx-c7xc-m3w5, alta): um pedido com lista muito grande podia esgotar a
  memória do servidor na validação. Os campos de integração passaram a ter nome e quantidade
  limitados.
- **AES-GCM com etiqueta de 16 bytes sempre conferida** nas senhas e segredos guardados no servidor;
  cifrado cortado é recusado (achado do Semgrep).
- **Imagem Docker sem npm, npx, corepack e yarn**: eles traziam falhas conhecidas (sigstore,
  pacote, picomatch, brace-expansion, ip-address) e o app não precisa deles para rodar.

### Mudou

- Mensagens de validação da API em português.
- Verificação de segurança funciona em repositório privado: achados de CodeQL, Semgrep, gitleaks e
  Trivy viram anotações no pull request e os relatórios ficam como artefato.

## [0.22.0] · 2026-10-27

Sprint 8: a caixa contato@ atendida pela equipe. Detalhes em
[docs/caixa-da-equipe.md](docs/caixa-da-equipe.md) e no
[ADR-0015](docs/adr/0015-caixa-da-equipe-tema-e-politica.md).

### Adicionado

- **Caixa da equipe (PRD-02):** o administrador ou o gestor conecta uma conta da empresa (ex.:
  contato@) em **Configurações → Caixas da equipe** e escolhe quem participa. A caixa aparece no topo
  da barra lateral de quem participa; a senha fica cifrada no servidor e nunca volta.
  - Cada conversa tem **status** (Novo, Em andamento, Resolvido) e **responsável**, com **Assumir**
    num clique. Filtros **Abertas · Minhas · Sem responsável · Todas**.
  - **Resposta em duplicidade:** quem abre a resposta aparece como "está respondendo" para os outros;
    quem já respondeu aparece na conversa e na janela de resposta; e o app pergunta antes de enviar se
    alguém respondeu enquanto você escrevia. Responder pela caixa marca a conversa como "Em
    andamento" com você como responsável (se ninguém tinha assumido).
  - Resolvida em que o cliente escreveu de novo aparece como **Reaberta**.
- **Notas internas (PRD-03):** em cada conversa da caixa, notas que o cliente nunca vê, com `@menção`
  a colegas que participam (sugestão enquanto digita). Quem é mencionado recebe o aviso na hora e vê o
  número de menções na barra lateral.
- **Tudo ao vivo, mesmo com várias réplicas:** avisos pelo PostgreSQL (`LISTEN/NOTIFY`), sem Redis.
  No teste com duas réplicas, a outra pessoa viu a mudança em 0,1 a 0,4 s.
- **Tema da empresa (PLT-16):** em **Aparência**, o administrador usa um tema para toda a equipe;
  quem está com o app aberto vê na hora. Cada pessoa ainda escolhe claro ou escuro.
- **Política do cofre (SEC-10):** em **Segurança → Política da empresa**, o administrador pode exigir o
  cofre em todo navegador e um tempo máximo de bloqueio automático. Quem não tem cofre cria antes de
  continuar; o bloqueio acima do máximo baixa sozinho. Administrador e gestor veem **quem cumpre**
  (contam os navegadores usados na última semana).
- Permissões novas: `caixas.gerir` (administrador e gestor), `conversas.atender` (quem trabalha; o
  auditor lê as notas, mas não escreve) e `empresa.configurar` (administrador).
- Trilha: caixa criada/alterada/removida, status e responsável da conversa, nota (sem o texto) e nota
  apagada, tema e política da empresa. Ler e responder pela caixa fica na trilha com o id da caixa.

### Segurança e privacidade

- O servidor guarda só o atendimento: a conversa é o resumo SHA-256 do Message-ID; assunto,
  remetente e texto dos e-mails não vão para o banco. Avisos em tempo real levam só ids.
- Só quem participa abre a caixa, as conversas e as notas (nem o administrador, se não participa).
  Quem sai perde o acesso na hora, e a cópia das mensagens sai do navegador dela.
- A chave mestra também recifra as senhas das caixas (`npm run chaves:rotacionar`).
- Modelo de ameaças: T25 a T27.

### Mudou

- O canal de eventos fica ligado sempre que há login da equipe (antes, só com conta pessoal no
  servidor), para levar os avisos da equipe.

## [0.21.2] · 2026-10-27

### Corrigido

- **ImobiBrasil "deu errado" com o token gerado:** gerar o token e o teste logo depois eram tratados
  como uma coisa só; se o teste falhasse, a tela dizia que tinha dado errado (e perguntava se queria
  salvar), embora o token estivesse certo. Agora o token gerado é **salvo sempre**; o teste aparece
  separado, como aviso. Problema ao salvar também aparece como "o token foi gerado, mas não deu para
  salvar", nunca como erro ao gerar.
- **API do ImobiBrasil "desconectando":**
  - token vencido ou recusado: o erro agora diz se o token venceu ou se a conta fica no outro
    servidor (e qual);
  - quedas momentâneas (rede, tempo esgotado, 502/503/504) em consultas são repetidas uma vez;
  - na cota do minuto, o app espera até 10 s por uma vaga em vez de recusar na hora;
  - o teste não reprova o token quando só a rota `account/status` está fora do ar.
- **Imóveis pela API iguais aos do XML:** o ImobiBrasil devolve endereço, área e fotos como listas
  (`api.json`), e o app lia como texto: os cartões vinham sem foto, sem área e sem endereço. Agora
  saem com foto de destaque, endereço, bairro/cidade/estado, área, quartos, suítes, banheiros, vagas e
  o link do imóvel. A busca pela API traz até 8 imóveis (antes 5).

### Adicionado

- **Renovar sozinho quando vencer** (ImobiBrasil, opcional): guarda a senha do CRM cifrada; quando o
  token vence, o servidor gera outro e repete o pedido. No CRM da empresa o token novo fica no
  servidor e a troca entra na trilha (**Token do CRM renovado sozinho**).

## [0.21.1] · 2026-10-23

### Corrigido

- **Equipe e Trilha de auditoria "sumidas":** sem o banco de dados (modo código de acesso), as duas
  seções simplesmente não apareciam nas configurações. Agora aparecem sempre, marcadas como
  **desligado**, e explicam por quê e como ligar (Docker com `--profile equipe`, ou `DATABASE_URL` no
  `.env.local` para o `npm run dev`).
- **`npm run dev` com o banco fora do ar** ficava no modo código de acesso sem avisar ninguém. Agora o
  terminal mostra o motivo, a tela também (sem a senha do banco), e o servidor tenta de novo a cada
  30 s.
- `/api/health` informa se o login da equipe está ligado (`"login": "ligado" | "sem-banco" |
"banco-indisponivel"`).

## [0.21.0] · 2026-10-23

### Adicionado

- **Pastas no servidor, como no Thunderbird:** no menu **⋯** da conta, **Nova pasta**; no menu **⋯** de
  cada pasta, **Nova subpasta**, **Renomear** e **Apagar pasta**. As pastas ficam no servidor de e-mail
  (aparecem também no Thunderbird, no Outlook e no celular); subpastas aparecem recuadas. Apagar manda
  as mensagens da pasta para a Lixeira; pasta com subpastas precisa ser esvaziada antes. Acentos
  funcionam. As pastas do sistema não podem ser renomeadas nem apagadas.
- **Spam e Arquivo em toda conta IMAP:** se o servidor não tiver, o app cria (`Junk` e `Archive`, nomes
  que outros programas reconhecem) e mostra como **Spam** e **Arquivo**, na mesma ordem em todas as
  contas.
- **Arquivar** e **Mover para…** na leitura do e-mail: arquivar leva para o Arquivo da conta; "Mover
  para" lista todas as pastas da conta, inclusive as criadas.
- Trilha de auditoria registra quem criou, renomeou ou apagou pastas (sem o nome da pasta, que pode
  ter nome de cliente).
- Contas POP3 não têm pastas no servidor: o menu não aparece para elas.

## [0.20.1] · 2026-10-23

Correções pedidas depois de testar a 0.20.0.

### Corrigido

- **Token do ImobiBrasil:** o login era aceito, mas o app não achava o token na resposta ("aceitou o
  login, mas não devolveu um token"). Agora procura também em `resultSet` (o envelope da API do
  ImobiBrasil), em outros nomes de campo, no cabeçalho da resposta e em qualquer texto com cara de
  token. `status: false` com HTTP 200 passa a ser "login recusado", com a mensagem do ImobiBrasil. Se
  ainda assim não achar, a mensagem mostra só os nomes dos campos recebidos (nunca os valores), para
  o suporte ajustar.
- **Mais de uma conta de e-mail:** "Escrever" agora sai pela conta da pasta aberta (antes, sempre pela
  primeira conta), e a cópia vai para os Enviados dessa conta. O aviso diz por qual conta saiu.
- **Funções de CRM que sumiram na 0.20:** o gestor volta a conectar e configurar o CRM (agora o da
  empresa, junto com o administrador); qualquer pessoa volta a poder conectar um CRM só para si, neste
  navegador, e a gerar o token do ImobiBrasil, como na 0.19. Só o CRM da empresa fica só para consulta
  para corretores e auditores.
- Uma integração que não conseguir subir para a empresa fica funcionando no navegador (antes, um erro
  podia esconder todas).
- Conta que não está mais no servidor não é mais apagada sozinha deste navegador: o app avisa e
  oferece "Remover daqui"; as mensagens ficam.

## [0.20.0] · 2026-10-23

Sprint 7 da R1: PLT-09, PLT-10, INT-05 e SEC-09.

### Adicionado

- **E-mail novo na hora (PLT-09):** com o login da equipe, o servidor ouve a Caixa de Entrada (IMAP
  IDLE) e avisa a tela por um canal de eventos (`/api/eventos`). A pasta se atualiza sozinha e o
  cabeçalho mostra **ao vivo**; caiu, reconecta com espera crescente. O aviso não leva conteúdo.
- **Análise em segundo plano (PLT-10):** leitura e regras num Web Worker, em lotes, com novas
  tentativas (worker novo → uma mensagem por vez → leitura na página → "não analisada"). Cada
  mensagem mostra o próprio estado. A lista desenha em páginas e cresce ao rolar. Mil e-mails:
  nenhuma tarefa longa da análise na página (antes, ~0,2 s numa máquina rápida) e a aba Mensagens
  abre em 0,2 s (antes, ~1 s travada).
- **CRM da empresa (INT-05):** o administrador conecta uma vez e a equipe toda usa sem ver as
  chaves, guardadas no servidor em cifra de envelope (entram na rotação). Quem usa manda só o id;
  trocar o endereço da chave é recusado. Ver o token fica na trilha. As integrações do navegador do
  administrador sobem sozinhas.
- **Bloqueio entre réplicas (SEC-09):** contador de tentativas no Redis (`REDIS_URL`) ou no PostgreSQL,
  com chaves em SHA-256; se cair, conta na memória da réplica. `/api/health` informa onde está.
- Serviço `redis` opcional no `docker-compose.yml` (perfil `replicas`); Caddy sem compressão nem buffer
  no canal de eventos.
- Migração `0004_tentativas_e_crm` e [ADR-0014](docs/adr/0014-tempo-real-segundo-plano-e-crm-da-empresa.md).

### Corrigido

- Várias réplicas subindo juntas disputavam a mesma migração do banco (uma caía). As migrações agora
  rodam numa transação com bloqueio do PostgreSQL.
- Conta de e-mail desconectada em outro aparelho continuava aparecendo (com erro) neste navegador;
  agora sai daqui também.

### Documentação

- Planos com foco só em desenvolvimento: o roadmap deixa de ter preços, planos pagos, piloto pago, metas
  de pagantes e datas de lançamento. As releases avançam por critério técnico. A parte comercial não foi
  apagada: está na seção "Plano comercial (em espera)" do `ROADMAP.md`, com o que fazer para retomar.
- ADR-0007: créditos e cobrança do e-mail marketing em espera; o controle vale como estimativa de envios
  e limite por servidor.

## [0.19.0] · 2026-10-23

Sprint 6 da R1: PLT-07 e PLT-08.

### Adicionado

- **Cargos com permissões (PLT-07):** administrador, gestor, corretor e auditor. O servidor confere
  o cargo em cada pedido (e-mail, CRM, equipe, trilha). Gestor cadastra e cuida de corretores e
  auditores; auditor só consulta (não envia, não move, não grava no CRM). O administrador muda o
  cargo pelo menu **⋯** da pessoa em Equipe; vale na hora. A tela mostra só o que o cargo permite.
- **Trilha de auditoria:** nova seção em Configurações (administrador, gestor e auditor) com quem
  entrou, abriu e enviou e-mails, organizou mensagens, consultou ou cadastrou clientes no CRM,
  conectou contas, mudou cargos e tentou algo sem permissão. Filtros por tipo e pessoa, planilha
  (CSV). Só metadados; consultar a trilha também fica registrado.
- **Senhas dos e-mails no servidor (PLT-08):** com o login da equipe, as contas de e-mail ficam no
  servidor, com a senha em cifra de envelope (chave própria por senha + chave mestra fora do banco).
  O navegador guarda só a referência. Contas antigas sobem sozinhas na próxima abertura; em outro
  computador, as contas já aparecem.
- **Rotação da chave mestra:** `APP_MASTER_KEY_ANTERIOR` + `npm run chaves:rotacionar`.
- Migração `0003_cargos_e_cofre` e [ADR-0013](docs/adr/0013-cargos-e-cofre-no-servidor.md).

### Segurança

- O pedido de e-mail manda só o id da conta; servidor, usuário e senha vêm do banco. Mudar o
  servidor ou o usuário de uma conta exige digitar a senha de novo.
- A senha nunca volta ao navegador; o contexto da cifra amarra cada senha à conta e à dona.
- Tentativas de usar algo que o cargo não permite são recusadas (403) e registradas.

## [0.18.0] · 2026-10-23

### Adicionado

- **ImobiBrasil: cadastrar o remetente como cliente** pela API (`POST /pessoa/inserir`), com o
  token. O botão no cartão do CRM abre uma janela com o **nome** (do "De" do e-mail) e o **e-mail**
  já preenchidos, a escolha **pessoa física ou jurídica** e o **telefone** opcional. Vai como
  cliente ativo, origem de captação "E-mail", "cliente desde" hoje e o assunto e o começo da
  mensagem em "Mais informações". A resposta do ImobiBrasil (código do cliente ou o motivo da
  recusa) aparece na tela.
- A janela de cadastro vale também para a API de Integração de Leads (nome e telefone).

### Mudado

- "Cadastrar lead" passa a se chamar **Cadastrar cliente**.
- A busca de imóveis continua pelo XML dos portais; a API só é usada quando não há XML.

## [0.17.0] · 2026-10-23

Ajustes pela documentação da API do ImobiBrasil (`api.json`, enviada pelo dono do produto).

### Adicionado

- **Busca de imóveis pela API do ImobiBrasil** quando não há XML: `GET /imovel/lista` (ativos, por
  referência, bairro ou cidade e valor máximo) e `GET /imovel/dados/{codigoImovel}` para os detalhes
  (título, tipo, finalidade, valor, dormitórios, suítes, banheiros, vagas, bairro, cidade e
  descrição). Até 5 imóveis por busca; detalhes guardados 15 minutos.
- "Testar conexão" usa `GET /account/status` e avisa se a conta estiver inativa.

### Mudado

- O token também vai no cabeçalho `token`, como o `api.json` descreve, além de
  `X-Authorization: Bearer`.
- Erros da API mostram o texto do ImobiBrasil (`{"status": false, "resultSet": "…"}`); "nenhum
  encontrado" vira lista vazia, não erro.
- Com XML e token, a busca de imóveis usa o XML (fotos e sem gastar a cota).

### Segurança

- Cota contada **por conta** (servidor + login), como a documentação define: todos os tokens da
  mesma conta dividem as 20 vagas por minuto. O app respeita `Retry-After` (429) e
  `X-RateLimit-Remaining: 0`, e diz quantos segundos esperar.
- Rotas montadas só com caracteres seguros (sem `..`), sempre no servidor 1 ou 2 fixo no código.

## [0.16.1] · 2026-10-23

### Adicionado

- **ImobiBrasil: servidor da conta.** O quadro "Token da API" ganhou a escolha **Servidor 1**
  (`api1.imobibrasil.app/v1/app/`) ou **Servidor 2** (`api2.imobibrasil.app/v1/app/`, o padrão).
  Os pedidos à API vão para o servidor escolhido, e a tela mostra o link usado. Com o servidor
  errado, o teste avisa e sugere trocar.

### Segurança

- O servidor só aceita "1" ou "2": o endereço da API nunca vem do usuário (sem SSRF).

## [0.16.0] · 2026-10-20

### Adicionado

- **ImobiBrasil: token da API.** Em Configurações → Integrações → ImobiBrasil, o quadro **Token da
  API** gera o token com o login e a senha do acesso administrador do CRM (`POST
api1.imobibrasil.app/v1/app/account/login` com `manterLogin: true` e `origin: "API"`), mostra o
  token com **mostrar/copiar/gerar novo/remover**, a situação (Ativo, Vencido) e a validade, testa e
  salva. Os pedidos à API vão para `api2.imobibrasil.app/v1/app/` com `X-Authorization: Bearer`.
- O link do XML de imóveis do ImobiBrasil passa a ser opcional quando há token.

### Segurança

- A senha do CRM vai só no pedido de login e não é guardada nem registrada; o token fica cifrado
  no navegador como os outros segredos das integrações e só aparece inteiro quando a pessoa pede.
- Pausa automática em 18 pedidos por minuto por token, abaixo do limite de 20 do ImobiBrasil (que
  bloqueia o token).
- Endereços do ImobiBrasil fixos no código (`server/crm/endpoints.ts`), nunca vindos do usuário.

## [0.15.0] · 2026-10-20

Configurações num lugar só, a pedido do dono do produto: antes elas estavam espalhadas em
cinco janelas e quatro ícones no rodapé.

### Mudado

- **Engrenagem "Configurações"** no rodapé da barra lateral (e no topo, no celular) abre uma
  janela com as seções à esquerda, agrupadas: **Você** (Minha conta, Contas de e-mail),
  **Empresa** (Equipe, Aparência, Integrações), **Proteção** (Segurança) e **App** (Sobre). No
  celular, primeiro a lista e depois a seção, com "voltar".
- O rodapé fica com quem está usando (clique abre "Minha conta") e a engrenagem. Pontos de
  segurança que pedem atenção aparecem como um ponto na engrenagem e um número ao lado de
  "Segurança".
- **Aparência** junta o modo claro/escuro/igual ao sistema (antes num menu à parte) com os temas
  e o editor.
- Nova seção **Contas de e-mail**: lista as contas, com editar (servidor, senha, assinatura),
  conectar outra e desconectar.
- Nova seção **Sobre**: versão, tipo de acesso, onde ficam os e-mails e a licença (AGPL-3.0)
  com o link do código-fonte.
- Os atalhos de outras telas (ex.: "Configurar CRM" no cartão do contato) abrem a seção certa.
- "Equipe" só aparece para administradores; "Minha conta", só com o login da equipe.

## [0.14.0] · 2026-10-19

Acesso simples, como um webmail. Ajuste do login da 0.13 a pedido do dono do produto.

### Mudado

- **Entrar com usuário e senha.** A tela de entrada pede só usuário e senha (com "mostrar
  senha"); o código do celular aparece numa segunda tela, só para quem ligou a verificação em
  duas etapas, com "Voltar".
- **O administrador cadastra as pessoas** em Equipe: nome, usuário (sugerido a partir do nome) e
  cargo. O app gera uma **senha temporária**, mostrada uma vez com o botão "Copiar". No primeiro
  acesso a pessoa cria a própria senha ("Olá, Ana!") e só então usa o app.
- Menu **⋯** de cada pessoa: **Gerar nova senha** (esqueceu a senha), **Desligar duas etapas**
  (perdeu o celular), **Desativar** e **Reativar**. A lista mostra quem ainda não fez o primeiro
  acesso.
- "Segundo fator" passa a se chamar **verificação em duas etapas**, opcional; a central de
  segurança mostra como dica, não como alerta. Tela de primeiro acesso da instalação renomeada
  para "Configurar o Inspetor", com o usuário sugerido.
- Quem já tinha acesso na 0.13 entra com o e-mail no campo "Usuário" e a mesma senha.

### Removido

- Convites por link (tela, rotas `convite-*` e tabela `convites`).

### Segurança

- Senha temporária com ≈59 bits, sem letras ambíguas; enquanto não é trocada, a sessão só cria a
  senha definitiva ou sai (e-mail, CRM e equipe respondem `403 TROCAR_SENHA`). Nunca vai para a
  trilha de auditoria.
- Bloqueio de força bruta por usuário (5 erros em 15 minutos) e por IP (20).
- A senha não pode conter o usuário. "Gerar nova senha" encerra todas as sessões da pessoa.
- Migração `0002_acesso_simples` e [ADR-0012](docs/adr/0012-acesso-simples.md).

## [0.13.0] · 2026-10-19

Sprint 5 (início da R1): PLT-05, PLT-06 e PRD-10. Antecipa a SEC-08 (MFA e sessão em cookie
seguro), que estava na Sprint 6.

### Adicionado

- **Login da equipe (PLT-05):** com `DATABASE_URL`, cada pessoa entra com e-mail e senha próprios.
  Tela de primeiro acesso (cria a empresa e o administrador com o `APP_ACCESS_CODE`), entrada com
  **segundo fator** opcional (aplicativo autenticador, TOTP) e oito códigos de recuperação, troca
  de senha (encerra as sessões nos outros aparelhos) e "Sair". Sessão expira após 8 horas sem uso
  e no máximo em 7 dias. A API de e-mail e de CRM passa a exigir sessão. Se outra pessoa entrar
  no mesmo navegador, o app pede para apagar os dados da anterior.
- **Equipe (PLT-06):** o administrador convida por link (1, 3 ou 7 dias, uso único, opcionalmente
  só para um e-mail), cancela convites, vê quem tem segundo fator e o último acesso, e **desativa**
  ou reativa pessoas; desativar encerra as sessões na hora.
- **Assinatura com a logo (PRD-10):** assinatura por conta, inserida antes do texto citado e
  trocada ao mudar o "De". Com a opção ligada, a logo do tema vai **embutida** na mensagem (cid),
  logo abaixo da assinatura, numa versão HTML gerada no servidor a partir do texto; a versão em
  texto continua igual para quem não vê imagens. SVG vira PNG.
- PostgreSQL: migração `0001_login` (empresas, pessoas, sessões, convites, auditoria com
  Row-Level Security), aplicada ao subir ou com `npm run db:migrate`. Serviço `db` no
  `docker-compose.yml` (perfil `equipe`). Guia `docs/login-da-equipe.md` e ADR-0011.

### Segurança

- Senha com pelo menos 12 caracteres, sem as mais comuns nem o nome/e-mail (mesma regra no
  navegador e no servidor), guardada com scrypt (N=2¹⁷).
- Cookie `__Host-inspetor_sessao` com `HttpOnly`, `Secure` e `SameSite=Strict`; no banco, só o
  resumo SHA-256 dos tokens de sessão e de convite. Token do convite depois do `#` do link.
- Bloqueio: 5 senhas erradas por e-mail ou 20 por IP em 15 minutos bloqueiam por 15 minutos; a
  mensagem não revela se o e-mail existe (mesmo tempo de resposta).
- Segredo do segundo fator cifrado com `APP_MASTER_KEY` (AES-256-GCM, amarrado à pessoa); código
  usado não vale de novo. Produção não sobe com banco e sem chave mestra.
- Consultas da empresa com Row-Level Security num papel que não pode alterar nem apagar a
  trilha de auditoria. Testado no PGlite e num PostgreSQL 16 com usuário sem superpoderes.
- A central de segurança alerta quem entra sem segundo fator.

## [0.12.0] · 2026-10-19

Histórias da R1 antecipadas pelo Product Owner por funcionarem só no navegador (SEG-05, SEG-06,
SEG-08).

### Adicionado

- **Quem é o remetente (SEG-05):** cartão "Remetente" no e-mail com **Primeira vez que escreve**
  (ou "primeira vez deste endereço" quando o domínio já é conhecido), quantas vezes já escreveu e
  desde quando, e a lista dos e-mails anteriores com data, assunto e classificação. O histórico
  junta todas as pastas deste navegador; a pasta **Enviados** conta "você já escreveu para este
  endereço". Só e-mails sem alerta viram histórico: golpista que insiste não ganha confiança, e
  e-mails dele na pasta de spam pesam contra. A lista mostra "1ª vez" ao lado da classificação.
- **Nota de confiança e selo verde (SEG-06):** nota de 0 a 100 explicada fator a fator (SPF, DKIM,
  DMARC, histórico, há quanto tempo é conhecido, alertas do detector). O **selo verde** ("Conhecido"
  na lista) exige SPF e DKIM aprovados, histórico (você já escreveu para ele ou recebeu pelo menos
  2 e-mails antes) e nenhum alerta. Quem imita um cliente conhecido não herda a confiança dele.
- **QR Code nas imagens (SEG-08):** o app lê QR Codes de imagens anexadas, embutidas e no corpo
  do e-mail (jsQR, no próprio navegador, só nas mensagens novas). O destino passa pelas mesmas
  checagens dos links (IP, hospedagem genérica, encurtador, imitação, domínio novo); "escaneie o QR
  Code" levando a outro site gera alerta. **QR de Pix** mostra recebedor, cidade, chave e valor; com
  remetente falso ou e-mail que troca o Pix, vira alerta forte. A aba Links lista os QR Codes.
- A regra de troca de conta passa a reconhecer "novo Pix", "outro Pix" e "Pix diferente".

### Segurança

- Imagens com mais de 25 milhões de pixels (bomba de descompressão) nem são decodificadas: o
  tamanho é lido do cabeçalho antes. A imagem nunca é exibida nem enviada a lugar nenhum.
- O histórico de remetentes fica no navegador, junto da análise, e é cifrado pelo cofre.

### Mudado

- Motor de análise versão 6 e leitor versão 2: as pastas são relidas uma vez para procurar QR
  Codes.

## [0.11.0] · 2026-10-19

Sprint 4 da R0 (SEG-03, SEG-04, PLT-03). Com ela, todas as histórias da R0 estão entregues.

### Adicionado

- **Domínio recém-criado (SEG-03):** nova regra `new-domain`. Remetente com domínio registrado há
  menos de 30 dias recebe alerta de atenção; com menos de 7 dias, pesa como golpe. Links para
  domínios novos também. O servidor consulta a data de registro no RDAP (registro.br, Verisign e a
  tabela oficial da IANA), só com o nome do domínio, com cache de 7 dias (6 horas quando falha).
  O navegador pula domínios conhecidos, provedores de e-mail e os das próprias contas, e não
  pergunta de novo por 7 dias. Sem servidor ou sem resposta, o app segue sem o aviso. Nova
  operação `/api/mail/domainAge` e variável `DOMAIN_AGE_LOOKUP=off` para desligar.
- **Revise antes de enviar (SEG-04):** ao enviar, o app avisa quando o texto novo fala em anexo
  ("segue em anexo", "anexei", "attached"…) e nenhum arquivo foi anexado, e quando um destinatário
  tem domínio parecido com o de uma conta própria, de um remetente sem alerta da pasta ou de um
  domínio conhecido, mostrando os dois lado a lado. "Voltar e corrigir" é o botão em foco.
- **Análise pronta guardada (PLT-03):** a leitura de cada mensagem e a análise da pasta ficam
  guardadas no navegador (cifradas quando o cofre está ativo). Reabrir uma pasta não relê nem
  reanalisa nada; mensagem nova é lida sozinha; regras novas refazem só a análise. Leituras de
  mensagens apagadas saem junto.

### Mudado

- Busca de domínio parecido ficou indexada (rápida com muitos e-mails e muitos domínios
  conhecidos). Versão do motor de análise: 5.

## [0.10.0] · 2026-10-18

Sprint 3 da R0 (PRD-01, PLT-02).

### Adicionado

- **Conversas com prévia (PRD-01):** a lista agrupa mensagens pela cadeia de respostas
  (Message-ID, In-Reply-To, References) e, quando faltam esses cabeçalhos, pelo mesmo assunto sem
  "Re:/Enc:" entre pessoas em comum (assuntos genéricos como "Olá" não juntam). Cada conversa mostra
  quem escreveu, quantas mensagens, prévia de duas linhas sem citação nem assinatura, não lidas e a
  pior classificação (um golpe acende a conversa toda). Ao abrir, as mensagens aparecem em ordem e
  uma barra acima da leitura pula entre elas. Mensagens soltas também ganham prévia de duas linhas.
  "Agrupar em conversas" pode ser desligado no novo menu **Exibição**.
- **Painéis ajustáveis (PLT-02):** divisória entre lista e leitura arrastável com mouse ou toque e
  ajustável pelo teclado (setas, Shift + setas, Home, End, Enter volta ao padrão; duplo clique
  também), no padrão WAI-ARIA de divisória. Leitura ao lado ou embaixo da lista. Tamanhos e escolhas
  ficam lembrados neste navegador.

### Corrigido

- Respostas de uma conversa vindas de domínios diferentes eram apontadas como "mesma mensagem de
  vários domínios" (campanha).

## [0.9.0] · 2026-10-18

Sprint 2 da R0 (SEG-01, PLT-04, SEG-02).

### Adicionado

- **Letra trocada destacada (SEG-02):** nova regra `lookalike-domain` acusa remetente ou link que
  imita outro domínio por letra parecida («rn» × «m», «vv» × «w», «cl» × «d», letras cirílicas e
  gregas, acentos, «0» × «o», «1» × «l») ou por erro de digitação proposital (letra a mais, a menos
  ou trocada de lugar). O leitor mostra o domínio do e-mail e o verdadeiro lado a lado, com a
  diferença marcada. Compara com bancos, governo, provedores de e-mail, assinatura digital, portais
  e CRMs imobiliários, comércio e com o **domínio da própria empresa** (golpe do falso diretor).
- **Precisão medida na CI (SEG-01):** 500 e-mails rotulados sintéticos (180 golpes, 120 spams, 200
  legítimos, 34 tipos), métricas de acurácia, precisão e detecção, matriz de confusão e relatório no
  resumo do pull request. A CI falha se alguma métrica principal piorar mais de 0,5 ponto.
  `CORPUS_DIR` mede e-mails reais anonimizados na máquina de quem testa, sem versioná-los.
  Guia em `docs/qualidade-do-detector.md`.
- **Erros com contexto (PLT-04):** erro inesperado ou de conexão gera um código (`E-…` no servidor,
  `C-…` no navegador), mostrado para a pessoa e gravado no registro JSON com rota, classe e mensagem
  sem dados pessoais (e-mails, endereços, IPs, documentos, senhas e chaves são removidos). Tela de
  erro amigável com "Copiar detalhes para o suporte"; um e-mail que quebre a leitura não derruba o
  app. Falhas fora de pedidos (promessas e exceções sem tratamento) também são registradas.
- Regra `bank-change`: alerta para pedido de pagar em outra conta ou chave Pix.
- Marcas novas: DocuSign, Clicksign, ZapSign, D4Sign, ZAP Imóveis, Viva Real, OLX, QuintoAndar,
  WhatsApp e Magalu.

### Corrigido

- Campanha de spam de vários domínios era classificada como golpe ("suspeito").
- Muitos pontos de spam levavam ao nível "suspeito" sem nenhum indício de golpe.
- "Itaú" com acento não era reconhecido como marca no nome do remetente.
- A tela de erro mostrava a mensagem técnica crua, que podia conter trechos de e-mail.

### Mudado

- Versão do motor de análise 4: pastas antigas são reanalisadas ao abrir.

## [0.8.0] · 2026-10-18

Sprint 1 da R0 (OPS-01).

### Adicionado

- **Imagem Docker publicada a cada versão:** ao criar a tag `vX.Y.Z`, a CI confere se a tag, o
  `package.json` e o CHANGELOG batem, roda todos os testes, os testes de ataque e o `npm audit`,
  gera a imagem para amd64 e arm64 e publica no GitHub Container Registry com as etiquetas `0.8.0`,
  `0.8` e `latest`, com SBOM e proveniência anexados (`.github/workflows/release.yml`).
- Release no GitHub com as notas do CHANGELOG, o digest da imagem e dois SBOMs CycloneDX
  (dependências e imagem completa).
- Instalação pela imagem pronta: `INSPETOR_IMAGE` e `APP_VERSION` no `.env`, depois
  `docker compose pull && docker compose up -d`. Atualizar e voltar de versão viram uma troca de
  `APP_VERSION`. Guia em `docs/servidor-proprio.md`, com como conferir SBOM, proveniência e digest.
- `scripts/release.mjs` (`check` e `notes`), com testes.

## [0.7.0] · 2026-10-18

Versão de segurança. Auditoria completa do código (23 achados, todos os altos e médios corrigidos,
cada um com um teste que reproduz o ataque) — relatório em
[docs/seguranca/auditoria-2026-10.md](docs/seguranca/auditoria-2026-10.md).

### Adicionado

- **Cofre com senha:** e-mails guardados, senhas das contas e chaves de CRM passam a ser cifrados
  com AES-GCM 256 e uma chave derivada da senha (PBKDF2-SHA256, 600 mil iterações), que só fica na
  memória enquanto o app está desbloqueado. Tela de desbloqueio, espera crescente após erros,
  troca de senha e bloqueio automático por inatividade (5, 15, 30 ou 60 minutos).
- **Central de segurança** (ícone de escudo na barra lateral): situação com alertas (cofre,
  bloqueio automático, certificado ignorado, CRM sem https, código de acesso, leitura segura),
  quanto está guardado, **apagar análises antigas** (90 dias) e **apagar tudo deste navegador**.
- Documentação de segurança em `docs/seguranca/`: auditoria, modelo de ameaças (STRIDE), matriz de
  controles ISO/IEC 27001:2022, 27701:2025, OWASP ASVS 5.0 e Top 10:2025 e LGPD, guia de LGPD com
  modelo de RIPD, resposta a incidentes (prazos da ANPD) e desenvolvimento seguro. ADR-0010.
- CI de segurança (`.github/workflows/security.yml`): `npm audit`, revisão de dependências, gitleaks,
  CodeQL, Semgrep, testes de ataque e Trivy; SBOM CycloneDX; Dependabot para npm, Actions e Docker.
- `npm run test:security` (85 testes de ataque) e `npm run audit:security`.

### Segurança

- **SSRF:** endereços IPv4 escritos dentro de IPv6 (`[::ffff:127.0.0.1]`), NAT64 e 6to4 passavam pelo
  bloqueio de rede interna das integrações; agora a tabela completa de faixas especiais da IANA é
  aplicada a e-mail e CRM.
- **Leitor:** links dentro de SVG e MathML ficavam clicáveis; nenhum elemento mantém mais `href`, e
  `use`, `animate`, `foreignObject` e `template` são removidos. Imagens liberadas só por https.
- **Força bruta:** 10 códigos de acesso errados em 15 minutos bloqueiam o IP por 15 minutos
  (`429` com `Retry-After`) e geram evento na trilha de segurança (`tipo: "seguranca"`).
- **CSRF:** a API só aceita `application/json` e recusa pedidos de outro site (`Sec-Fetch-Site`,
  `Origin`).
- IP do cliente lido do último item de `X-Forwarded-For` (o do proxy confiável).
- Dependências: nodemailer 10.1 (13 falhas públicas na 7.0) e fast-xml-parser 5.11; `npm audit`
  sem nenhum aviso.
- TLS 1.2 mínimo com IMAP, POP3 e SMTP; nodemailer sem acesso a arquivos e URLs locais; limite de
  memória na resposta do POP3 e de partes no MIME; operações da API só por lista própria (sem
  protótipo); Vista só aceita http no próprio domínio.
- Cabeçalhos: COOP, CORP, `Origin-Agent-Cluster`, `Permissions-Policy` ampliada, CSP sem `http:`;
  mapas de código (`.map`) não são publicados.
- Exportação CSV protegida contra fórmulas também com `|`, tab e espaços iniciais; links do CRM só
  http/https.
- Docker com `npm ci --ignore-scripts`; Caddy só TLS 1.2/1.3 e sem `X-Powered-By`; compose com
  `cap_drop: ALL` e `no-new-privileges`. Ações da CI fixadas por commit.

### Mudado

- README deixa de afirmar que a chave do navegador protege contra cópia do perfil (não protegia); o
  texto explica o que o cofre protege.
- Textos de exemplo genéricos ("Nome da empresa", "contato@suaempresa.com.br"), para qualquer segmento.
- Removidas `@vercel/node` e `@types/nodemailer`; vitest 4.

## [0.6.0] · 2026-10-17

### Adicionado

- **Integrações com CRM:** janela "Integrações com CRM" (ícone de tomada na barra lateral) com catálogo,
  passo a passo, teste de conexão e chaves cifradas no navegador. Conectores: ImobiBrasil (imóveis pelo
  XML e cadastro de lead), Kenlo Imob (XML), Vista (imóveis e clientes), Jetimob (imóveis), qualquer outro
  CRM imobiliário pelo XML dos portais (VRSync/ZAP e Carga ZAP), HubSpot, Pipedrive, RD Station CRM e
  Bitrix24 (clientes) e **API personalizada** para qualquer CRM com API JSON. Imobzi, Superlógica,
  Agendor, Ploomes, Salesforce e Zoho aparecem como "em breve".
- Cartão **No CRM** no e-mail: mostra o remetente encontrado (empresa, telefones, link para o cadastro),
  atalho **Responder com imóvel** e **Cadastrar lead no ImobiBrasil** quando não encontra.
- Painel **Buscar imóvel** (código, bairro, cidade, finalidade, dormitórios e preço) e botão **Inserir
  imóvel** na janela de escrita: o imóvel entra como texto pronto para o cliente (título, preço,
  características, local, código e link), antes do texto citado.
- API `/api/crm/{test,contacts,properties,lead}` no servidor próprio, na Vercel e no `npm run dev`.
- Guia `docs/integracoes-crm.md` (inclui como criar um conector), ADR-0009 e tabela `integracoes_crm`
  no rascunho do banco (23 tabelas).

### Segurança

- Cliente HTTP das integrações só aceita https, bloqueia rede interna na conexão e a cada
  redirecionamento, limita tempo e tamanho e nunca registra chaves. Nova variável opcional
  `CRM_ALLOWED_HOSTS`.

## [0.5.0] · 2026-10-17

### Adicionado

- **Temas e marca da empresa:** janela "Aparência" com galeria de temas (Padrão, Oceano, Floresta,
  Terracota, Grafite, Alto contraste e Praia, da comunidade), editor com nome e logo da empresa (e logo
  para o modo escuro), cores dos dois modos, cantos e fonte, prévia ao vivo e avisos de contraste.
- Logo e nome da empresa no topo da barra lateral, na aba do navegador (título e ícone) e no celular.
- Exportar e importar temas em arquivo `.inspetor-tema.json` (formato aberto versão 1, com esquema JSON).
- Galeria da comunidade em `src/themes/community/`, com testes de formato, licença e contraste AA.
- Guia `docs/temas.md` e ADR-0008. Tabela `temas` no rascunho do banco.

### Segurança

- Temas são só dados: sem CSS nem script; cores de alerta de golpe nunca mudam; logo limitada a imagens
  de até 256 KB.

## [0.4.0] · 2026-10-17

### Adicionado

- **Recebimento por POP3** (TLS na porta 995 ou STLS na 110), escolhido em "Como receber os e-mails" ao
  conectar a conta. POP3 só tem a caixa de entrada: "lida" fica neste navegador, Spam e Lixeira não
  existem no servidor e "excluir do servidor" pede confirmação. Exclusões só valem quando a sessão termina
  bem (QUIT).
- Cliente POP3 próprio, sem dependências, com testes contra um servidor POP3 de teste (TLS direto, STLS,
  senha errada, servidor sem UIDL, escape de pontos, exclusão).
- Guia `docs/banco-de-dados.md` e esquema inicial do PostgreSQL em `server/db/schema.sql` (21 tabelas,
  testado no PostgreSQL 16), ainda não usado pelo app.
- ADR-0007: e-mail marketing com custo por disparo.

### Alterado

- A sincronização usa a ordem da lista do servidor (e não o número do UID) para saber o que é novo,
  necessário para o POP3; o comportamento no IMAP continua o mesmo.

## [0.3.0] · 2026-10-16

### Adicionado

- **Servidor próprio**: `server/standalone.ts` serve o site, a API de e-mail e `/api/health`, sem
  framework, com desligamento gracioso.
- Imagem Docker multi-stage (usuário sem privilégios, só 3 dependências diretas de produção), `docker-compose.yml`
  com Caddy e HTTPS automático, e serviços da R1 já previstos (comentados).
- Limite de pedidos por minuto e por IP na API de e-mail (`RATE_LIMIT_PER_MINUTE`).
- Guia `docs/servidor-proprio.md`, ADRs em `docs/adr/`, roadmap, guia de contribuição, código de
  conduta e política de segurança.
- Link "Código aberto (AGPL-3.0)" no app quando `SOURCE_URL` é definido.
- CI: teste de fumaça do servidor próprio e build da imagem Docker.

### Alterado

- Em produção (`NODE_ENV=production`), o código de acesso passa a ser obrigatório também fora da
  Vercel; o servidor não sobe sem ele, com código curto ou com `MAIL_ALLOW_PRIVATE_HOSTS=true`.
- `npm run dev` usa o mesmo código HTTP do servidor próprio.
- Dependências só do navegador passaram para `devDependencies` (imagem final com 15 MB de pacotes).
- Licença definida: AGPL-3.0.

## [0.2.0]

### Adicionado

- Contas IMAP/SMTP: sincronização incremental, ações no servidor, escrever, responder e encaminhar.
- Funções da Vercel e testes de integração com servidores IMAP/SMTP locais.

## [0.1.0]

### Adicionado

- Leitura de arquivos `.eml` e Maildir, detector de golpes com explicações, pastas salvas no navegador
  e painel com gráficos.
