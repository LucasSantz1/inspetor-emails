# Como contribuir

Obrigado por ajudar o Inspetor de E-mails. O projeto é aberto e está sempre em evolução: toda
contribuição passa pelo mesmo caminho que o trabalho do time.

## Antes de começar

- Leia o [Código de conduta](CODE_OF_CONDUCT.md).
- Falha de segurança? **Não abra issue pública.** Siga o [SECURITY.md](SECURITY.md).
- Veja o [ROADMAP.md](ROADMAP.md) e as issues abertas para não repetir trabalho.

## Tamanho da mudança e caminho

| Mudança                               | Caminho                                                                       | Quem aprova                  |
| ------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------- |
| Correção ou nova verificação de golpe | Issue + pull request com teste                                                | 1 mantenedor                 |
| Funcionalidade nova                   | Issue com história ("Como … quero … para …") e critérios de aceite            | Product Owner + 1 mantenedor |
| Arquitetura, dados ou licença         | RFC pública (issue com o rótulo `rfc`) por 14 dias, depois ADR em `docs/adr/` | Mantenedores + Product Owner |

## Ambiente

```bash
npm install
npm run dev      # site + API em http://localhost:5173
npm run check    # tipos + lint + testes: precisa passar antes do pull request
```

Para testar o servidor de produção: `npm run build && npm run build:server && npm start`.

## Regras do código

- TypeScript estrito; ESLint e Prettier limpos (`npm run format`).
- Código do servidor importa com extensão `.js` (ESM puro).
- No navegador, importe `@/shared/mail-api` só com `import type`.
- Toda entrada externa é validada com zod no servidor.
- **Nunca** inclua e-mails reais, senhas ou dados pessoais em testes, issues ou commits. Use só e-mails
  sintéticos. O `.gitignore` bloqueia `*.eml`.
- Nada de senha ou conteúdo de e-mail em logs.
- Siga o [guia de desenvolvimento seguro](docs/seguranca/desenvolvimento-seguro.md): checklist do pull
  request, regras de criptografia e as ferramentas que rodam na CI. Corrigiu uma falha? Junte um
  teste que reproduza o ataque.

## Definição de Pronto (resumo)

Um pull request está pronto quando:

- [ ] tem testes (unidade para regras e serviços, integração para API e IMAP/SMTP);
- [ ] `npm run check`, `npm run test:security` e `npm run build` passam;
- [ ] a precisão do detector não cai (regras novas trazem casos de teste);
- [ ] variáveis novas estão no `.env.example` e na documentação;
- [ ] telas novas funcionam por teclado e têm contraste adequado;
- [ ] mudanças de estrutura têm ADR.

## Enviar um tema

Temas são arquivos JSON em `src/themes/community/`, sem logo nem nome de empresa e com licença aberta.
O passo a passo está em [docs/temas.md](docs/temas.md#enviar-um-tema-para-a-comunidade).

## Criar um conector de CRM

Cada CRM é um arquivo em `server/crm/providers/` mais a descrição no catálogo
(`src/shared/crm-providers.ts`) e testes com um servidor que imita a API. O passo a passo está em
[docs/integracoes-crm.md](docs/integracoes-crm.md#criar-um-conector-contribuição). Nunca use `fetch`
direto: o `ctx.http` aplica as proteções de rede.

## Commits e DCO

Use mensagens no presente, em português, explicando o porquê. Todo commit precisa da linha de
**Developer Certificate of Origin** ([developercertificate.org](https://developercertificate.org/)),
que declara que você tem o direito de enviar o código:

```bash
git commit -s -m "Detecta pedido de troca de chave Pix"
```

O `-s` adiciona `Signed-off-by: Seu Nome <seu@email>`. Não pedimos cessão de direitos autorais.

## Licença

Ao contribuir, você concorda que sua contribuição é distribuída sob a [AGPL-3.0](LICENSE).
Funcionalidades de proteção ficam sempre no núcleo aberto.
