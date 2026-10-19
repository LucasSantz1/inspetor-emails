# 0009 · Integrações com CRM por conectores abertos e XML dos portais

- Status: aceita
- Data: 2026-10-17

## Contexto

A maioria das empresas clientes usa um CRM — no mercado imobiliário, ImobiBrasil, Kenlo, Vista, Jetimob,
Imobzi e outros; fora dele, HubSpot, Pipedrive, RD Station, Bitrix24. Ao responder um e-mail, a pessoa
abre o CRM, procura o imóvel ou o cliente e copia os dados: cerca de dois minutos por resposta.

Restrições encontradas na pesquisa (out/2026):

- Poucos CRMs imobiliários têm API pública. ImobiBrasil cobra a API completa à parte e só a documenta para
  clientes (limite de 20 pedidos/minuto); Kenlo libera a API aberta no plano K² e avalia parceiros caso a
  caso; Vista e Jetimob documentam APIs de imóveis.
- **Quase todos geram o XML de portais** (padrão VRSync do Viva Real/ZAP ou o antigo "Carga ZAP").
- CRMs de vendas têm APIs boas com token simples; Salesforce e Zoho exigem OAuth.
- O app ainda não tem banco nem login (R0): chaves só podem ficar no navegador, como as senhas de e-mail.

## Decisão

1. **Um contrato comum** (`CrmContact`, `CrmProperty`, `LeadInput`) e um **catálogo só de dados**
   (`src/shared/crm-providers.ts`) que alimenta a tela e a validação no servidor.
2. **Conectores no servidor** (`server/crm/providers/`), um por CRM, atrás de `/api/crm/*` (testar, clientes, imóveis e lead), com o mesmo código de acesso e o mesmo limite de pedidos da API de e-mail. O
   servidor continua **sem estado**: as chaves chegam a cada pedido e não são gravadas.
3. **XML dos portais como caminho universal para imóveis**, com cache de 15 minutos em memória.
4. **API personalizada** (endereço com `{q}`, cabeçalho, caminho da lista e mapa de campos) para qualquer
   CRM com API JSON, sem escrever código.
5. **Cliente HTTP único e defensivo** (`server/crm/http.ts`): só https, bloqueio de rede interna na
   conexão (DNS validado no `lookup`) e a cada redirecionamento, limites de tempo e tamanho, lista
   opcional `CRM_ALLOWED_HOSTS`. Endereços fixos dos fornecedores ficam em `server/crm/endpoints.ts`.
6. Conectores feitos só pela documentação entram como **beta**, com mensagens que repetem o que o CRM
   respondeu, até alguém confirmar com uma conta real.

## Consequências

- Funciona hoje com praticamente qualquer CRM imobiliário (pelo XML) e com os CRMs de vendas mais usados
  no Brasil; novos conectores são contribuições pequenas e isoladas (um arquivo + testes).
- O XML só tem imóveis publicados e atualiza no ritmo do CRM; dados de clientes dependem de API.
- Chaves ficam por navegador até a R1. Na R1, a tabela `integracoes_crm` guarda as chaves no cofre
  (ADR-0005) e o administrador configura uma vez para a empresa; o contrato `/api/crm/*` não muda.
- Escrever no CRM (registrar o e-mail no histórico do cliente, criar contato, agendar visita) fica para
  depois, com consentimento explícito e permissões por cargo.
- Salesforce e Zoho esperam o login de equipe (OAuth com redirecionamento).
