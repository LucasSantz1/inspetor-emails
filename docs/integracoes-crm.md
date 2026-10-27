# Integrações com CRM

Ligue o Inspetor ao CRM da empresa para, **dentro do e-mail**:

- ver quem é o remetente no CRM (nome, empresa, telefones e link para abrir o cadastro);
- buscar imóveis por código, bairro, cidade, finalidade, dormitórios e preço, e **responder com o imóvel**
  num clique (título, preço, características, local, código e link vão para a mensagem);
- inserir mais imóveis na janela de escrita ("Inserir imóvel");
- cadastrar o remetente como **lead** no ImobiBrasil.

A ideia é poupar a ida ao CRM para procurar o imóvel e copiar os dados — cerca de dois minutos por
resposta, pela experiência da equipe.

## Como conectar

1. No rodapé da barra lateral, clique no ícone de tomada (**Integrações com CRM**).
2. Escolha o CRM na lista, siga o passo a passo da tela e preencha os campos.
3. Clique em **Testar conexão** e depois em **Salvar**.
4. Abra um e-mail: o cartão **No CRM** aparece abaixo dos dados da mensagem.

Pode conectar mais de um CRM ao mesmo tempo (por exemplo, o XML de imóveis do site e o HubSpot de
clientes). A busca consulta todos e mostra de onde veio cada resultado.

## CRMs disponíveis

| CRM                                   | Clientes | Imóveis | Lead | Como conecta                                                          | Situação   |
| ------------------------------------- | :------: | :-----: | :--: | --------------------------------------------------------------------- | ---------- |
| **ImobiBrasil**                       |    —     |    ✓    |  ✓   | Token da API (login do CRM) + XML dos portais + API de Leads          | Beta       |
| **Kenlo Imob**                        |    —     |    ✓    |  —   | XML dos portais                                                       | Beta       |
| **Vista CRM**                         |    ✓     |    ✓    |  —   | API REST (endereço + chave)                                           | Beta       |
| **Jetimob**                           |    —     |    ✓    |  —   | Webservice de imóveis (chave)                                         | Beta       |
| **Outro CRM imobiliário**             |    —     |    ✓    |  —   | XML dos portais (Imobzi, Superlógica, Arbo, Tecimob, Union, Imoview…) | Disponível |
| **HubSpot**                           |    ✓     |    —    |  —   | Token de aplicativo privado                                           | Beta       |
| **Pipedrive**                         |    ✓     |    —    |  —   | Token da API + subdomínio                                             | Beta       |
| **RD Station CRM**                    |    ✓     |    —    |  —   | Token de instância                                                    | Beta       |
| **Bitrix24**                          |    ✓     |    —    |  —   | Webhook de entrada                                                    | Beta       |
| **API personalizada**                 |    ✓     |    ✓    |  —   | Qualquer API JSON: endereço com `{q}`, cabeçalho e mapa de campos     | Disponível |
| Imobzi, Superlógica, Agendor, Ploomes |          |         |      | Conector dedicado planejado                                           | Em breve   |
| Salesforce, Zoho CRM                  |          |         |      | Exigem login OAuth (chega com o login de equipe)                      | Em breve   |

**Beta** quer dizer: feito pela documentação pública do fornecedor e testado com um servidor que imita a
API, mas ainda sem teste com uma conta real. Se algo não bater, o botão "Testar conexão" mostra o que o
CRM respondeu — mande essa mensagem numa issue para corrigirmos.

### Por que o XML dos portais?

Quase todo sistema imobiliário gera um XML com os imóveis ativos para publicar no ZAP, Viva Real e OLX.
Esse link serve para o Inspetor também, **sem custo extra e sem API**. Aceitamos os dois formatos mais
usados: **VRSync** (Viva Real/ZAP/Grupo OLX) e **Carga ZAP** (formato antigo). O XML traz só imóveis
publicados e é atualizado pelo seu sistema (em geral a cada poucas horas); o Inspetor guarda a lista 15
minutos em memória para as buscas seguintes serem instantâneas.

### ImobiBrasil em detalhe

- **API completa (token):** em **Configurações → Integrações → ImobiBrasil → Token da API**, digite o
  login e a senha do **acesso administrador** do CRM e clique em **Gerar token**. O app faz o login
  documentado pelo ImobiBrasil:

  ```http
  POST https://api1.imobibrasil.app/v1/app/account/login
  Content-Type: application/json

  {"login": "…", "password": "…", "manterLogin": true, "origin": "API"}
  ```

  O token devolvido aparece na tela (com **mostrar**, **copiar**, **gerar novo** e **remover**) e é
  **salvo na hora**, cifrado (neste navegador ou, no CRM da empresa, no servidor). Logo depois o app
  testa a conexão; se o teste não passar (ImobiBrasil lento, servidor da conta trocado), o token fica
  salvo do mesmo jeito e o resultado aparece como **aviso**, não como erro: o login acabou de devolver
  o token, então gerar deu certo. Os pedidos seguintes vão para o **servidor da conta**, que a pessoa
  escolhe na mesma tela: **Servidor 1** (`https://api1.imobibrasil.app/v1/app/`) ou **Servidor 2**
  (`https://api2.imobibrasil.app/v1/app/`, o padrão), sempre com o cabeçalho
  `X-Authorization: Bearer <token>`. Se o token for aceito só no outro servidor, o teste diz qual é.
  Quando o token é um JWT, a tela mostra a validade e avisa quando venceu.

- **Renovar sozinho quando vencer (opcional):** por padrão a **senha não é guardada** (nem no navegador
  nem no servidor) e serve só para gerar o token. Marcando **Renovar sozinho quando vencer** antes de
  gerar, a senha do CRM fica guardada **cifrada** junto com o token. Quando o ImobiBrasil recusar o token
  (401/403, normalmente porque venceu), o servidor do app faz o login de novo, troca o token e repete o
  pedido uma vez, sem a pessoa perceber. No CRM da empresa, o token novo fica no servidor (cifra de
  envelope) e a troca entra na trilha como **Token do CRM renovado sozinho**; integrado só neste
  navegador, o token novo volta para a tela e é guardado cifrado aqui. No máximo uma renovação a cada
  5 minutos por conta. Desmarcar apaga a senha guardada.

- **Quedas momentâneas:** consultas (GET) que falham por rede, tempo esgotado ou 502/503/504 são
  repetidas uma vez depois de 1 s. Cadastros (POST) nunca são repetidos, para não duplicar cliente.
  Quando a cota do minuto está no fim, o app espera até 10 s por uma vaga antes de desistir.
  `account/status` fora do ar não reprova o token: o teste confere com `imovel/lista`.

- **Rotas usadas** (conferidas no `api.json` da documentação, `seu-dominio/api/v1/doc/`). Toda resposta
  vem como `{"status": true|false, "resultSet": …}`; em erro, o texto do ImobiBrasil aparece na tela.

  | Para quê                 | Rota                                                                                                 |
  | ------------------------ | ---------------------------------------------------------------------------------------------------- |
  | Testar conexão           | `GET /account/status` (`resultSet.statusConta`)                                                      |
  | Buscar imóveis           | `GET /imovel/lista` (`status=ativo`, `referencia`, `bairro`, `cidade`, `valorMaxImovel`, `per_page`) |
  | Detalhes de cada imóvel  | `GET /imovel/dados/{codigoImovel}`                                                                   |
  | Cadastrar cliente (lead) | `POST /pessoa/inserir`                                                                               |

  **Imóveis:** a busca usa o **XML dos portais** quando o link está preenchido (sem gastar a cota).
  Sem o XML, usa a API: 1 pedido da lista e 1 por imóvel (até 8), com os detalhes guardados 15 minutos.
  O cartão do imóvel sai igual ao do XML: título, preço, **foto** (a de destaque primeiro), bairro,
  cidade e estado, **endereço**, quartos, suítes, banheiros, vagas, **área** (privativa, depois
  construída, total ou terreno) e o **link** do imóvel no site (`seoURL`, completado com o endereço do
  "Link do imóvel no seu site" quando vem sem domínio). Os campos seguem o `api.json`: `endereco`,
  `area` e `imagens` vêm como listas.

  **Cadastrar cliente:** quando o remetente não está no CRM, o cartão do e-mail mostra **Cadastrar
  remetente como cliente no ImobiBrasil**. A janela já vem com o **nome** (o nome do "De" do e-mail) e o
  **e-mail** do remetente; dá para escolher **pessoa física ou jurídica** e informar o **telefone**.
  O app envia para `POST /pessoa/inserir`:

  ```json
  {
    "tipoCadastro": "cliente",
    "nomeResponsavel": "Maria Souza",
    "tipoPessoa": "F",
    "status": "Ativo",
    "email": "maria@cliente.com",
    "telefone1": "(12) 99999-0000",
    "clienteDesde": "23/10/2026",
    "origemCaptacao": "E-mail",
    "maisInfo": "Assunto: … (começo da mensagem)"
  }
  ```

  Campos em branco não vão. Em pessoa jurídica, o nome também vai como `razaoSocial`. Se o ImobiBrasil
  recusar (ex.: "E-mail já cadastrado"), a mensagem dele aparece na tela. Sem o token, o cadastro usa a
  API de Integração de Leads (abaixo).

- **Cabeçalhos do token:** o app manda `X-Authorization: Bearer <token>` (orientação do ImobiBrasil) e
  também `token: <token>`, que é como o `api.json` descreve cada rota.
- **Cota:** 20 pedidos por minuto em janela deslizante de 60 s, **por cliente** (todos os tokens da conta
  dividem as mesmas vagas). Ao estourar, a API responde 429 com `Retry-After`; as respostas trazem
  `X-RateLimit-Limit` e `X-RateLimit-Remaining`. O Inspetor conta por conta (servidor + login), para em
  18 e respeita o `Retry-After` e o `X-RateLimit-Remaining: 0`.
- **Próximas versões:** buscar o remetente no CRM por `/pessoa/lista` (as rotas `/cliente/*` estão
  marcadas como _Deprecated_), negócios, mensagens e webhooks.
- **Imóveis pelo XML (opcional):** peça ao suporte o link do XML de portais e cole em "Link do XML de
  imóveis".
- **Leads sem o token:** a "API de Integração de Leads" do ImobiBrasil é liberada pelo suporte para parceiros. Com o
  token, o código de origem e o site cadastrado (opções avançadas), o cartão do e-mail mostra
  **Cadastrar lead no ImobiBrasil** quando o remetente não é encontrado. Envia nome, e-mail, a mensagem
  (assunto e começo do texto) e "E-mail" como captação.

### Kenlo

O Kenlo Imob oferece uma API aberta no plano K², com documentação entregue a clientes. Por enquanto o
Inspetor usa o XML dos portais; o conector com clientes e agenda entra quando tivermos acesso à
documentação (veja o roadmap).

## API personalizada (qualquer CRM)

Use quando o seu CRM tem uma API JSON de busca e ainda não tem conector dedicado.

| Campo                         | Exemplo                                                            | Para que serve                                                                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Endereço de busca de clientes | `https://api.seucrm.com/clientes?busca={q}`                        | `{q}` é trocado pelo e-mail do remetente ou pelo texto digitado                                                                                                |
| Endereço de busca de imóveis  | `https://api.seucrm.com/imoveis?q={q}`                             | Sem `{q}`, o Inspetor baixa a lista e filtra aqui                                                                                                              |
| Cabeçalho de autenticação     | `Authorization` = `Bearer seu-token`                               | Também serve `X-Api-Key`, `token`…                                                                                                                             |
| Caminho da lista              | `data.items`                                                       | Onde está a lista na resposta. Vazio = tenta `data`, `items`, `results`…                                                                                       |
| Campos do cliente             | `{"name":"nome","email":"contato.email","phone":"celulares.0"}`    | De onde vem cada campo. Aceita alternativas: `"nome\|name"`                                                                                                    |
| Campos do imóvel              | `{"code":"ref","salePrice":"valores.venda","photo":"fotos.0.url"}` | Campos: `id, code, title, type, salePrice, rentPrice, neighborhood, city, state, address, bedrooms, suites, bathrooms, parking, area, photo, url, description` |

Preços aceitam `450000`, `450000.00`, `450.000,00` ou `R$ 450.000`.

## CRM da empresa (com o login da equipe)

Com o [login da equipe](login-da-equipe.md) ligado, o CRM é **da empresa**: o **administrador**
(ou o **gestor**) conecta uma vez em **Configurações → Integrações** e todo mundo usa — corretores e
auditores veem o cliente e buscam imóveis sem nunca ver uma chave. Quem quiser também conecta um CRM só
para si (fica **Só aqui**, neste navegador, como sem o login). Na lista, cada integração mostra
**Empresa** (no servidor) ou **Só aqui** (deste navegador, de antes do login).

- As chaves ficam no servidor em **cifra de envelope** (chave própria por integração, cifrada pela
  `APP_MASTER_KEY`), amarradas à empresa, e entram na rotação (`npm run chaves:rotacionar`).
- Para usar, o navegador manda só o id da integração; o servidor monta a conexão. Quem não é
  administrador não consegue trocar o endereço para onde a chave vai (o servidor recusa).
- Só administrador e gestor adicionam, trocam chaves e veem o token guardado do CRM da empresa — e ver
  o token fica na [trilha de auditoria](login-da-equipe.md#trilha-de-auditoria).
- O que já estava conectado no navegador do administrador ou gestor sobe sozinho para a empresa (com as
  chaves) e sai do navegador; se uma não subir, continua funcionando aqui.

## Segurança e privacidade

- **Chaves cifradas** — com o login da equipe, no servidor (veja acima); sem ele, no navegador
  (AES-GCM 256, mesma chave não exportável das senhas de e-mail), indo ao servidor do app só na hora
  da busca. Nunca aparecem em registros ou mensagens de erro.
- **Só leitura sempre que possível:** crie tokens com permissão apenas de leitura de contatos/imóveis
  (HubSpot: `crm.objects.contacts.read`; Bitrix24: só "CRM").
- **Proteção contra SSRF:** endereços informados pelo usuário (XML, API personalizada, Vista, Bitrix24)
  só podem ser `https://` e nunca apontam para a rede interna — a checagem é feita na conexão e de novo a
  cada redirecionamento. Limites de tempo (20 a 45 s) e de tamanho (5 MB por resposta; 40 MB para XML).
- **`CRM_ALLOWED_HOSTS`** (opcional, recomendado para empresas): lista de endereços que as integrações
  podem acessar, com curinga — por exemplo `*.vistahost.com.br,admin01.imobibrasil.net,cdn.seucrm.com`.
  Os endereços fixos dos fornecedores (HubSpot, Pipedrive, RD Station, Jetimob, leads do ImobiBrasil)
  ficam sempre liberados.
- **Fotos dos imóveis** são carregadas direto do servidor de imagens do CRM, sem enviar de onde veio o
  clique (`referrer`).
- O texto inserido no e-mail traz só dados públicos do anúncio (nada de proprietário, chaves ou valores
  internos).

## Limitações de hoje

- Sem o login da equipe (modo código de acesso), as integrações ficam **no navegador de quem conectou**:
  cada pessoa conecta a sua. Com o login, o administrador configura uma vez para todos (veja acima).
- Busca de clientes por e-mail exato (o remetente) e por nome; ainda não cria nem edita contatos, exceto o
  lead do ImobiBrasil.
- Não registra a conversa no histórico do cliente no CRM (planejado: "registrar e-mail no CRM").

## Criar um conector (contribuição)

Todo conector segue o mesmo formato. Para um CRM novo:

1. **Catálogo** — descreva o CRM em `src/shared/crm-providers.ts`: id, nome, categoria, o que ele faz
   (`contacts`, `properties`, `leads`), passo a passo e campos (`kind: 'secret'` para chaves).
2. **Conector** — crie `server/crm/providers/<crm>.ts` implementando `CrmConnector`
   (`server/crm/types.ts`): `test`, e o que o CRM oferecer entre `searchContacts`, `searchProperties` e
   `sendLead`. Converta tudo para `CrmContact`/`CrmProperty` com os ajudantes de `server/crm/normalize.ts`
   (`toNumber`, `pickFirst`, `fallbackTitle`, `filterProperties`…).
3. **Rede** — use sempre `ctx.http` (nunca `fetch` direto): ele aplica a proteção de rede interna, o
   limite de tamanho e de tempo. Endereço fixo do fornecedor vai em `server/crm/endpoints.ts` com
   `fixedHost: true`. Erros viram `CrmError` em português e **nunca** incluem a chave ou a URL completa.
4. **Registro** — adicione o conector em `CONNECTORS` (`server/crm/handlers.ts`).
5. **Testes** — imite a API no `server/crm/__tests__/fake-crm-server.ts` com os formatos da
   documentação oficial e escreva os casos em `connectors.test.ts` (conectar, chave errada, busca por
   e-mail, busca de imóvel, resposta inesperada).
6. Marque como `beta` até alguém confirmar com uma conta real; depois, `disponivel`.

Veja também a [ADR-0009](adr/0009-integracoes-crm.md).
