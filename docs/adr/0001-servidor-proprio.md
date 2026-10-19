# 0001 · Servidor próprio em Docker como alvo principal

- Status: aceita
- Data: 2026-10-16

## Contexto

O app nasceu com funções da Vercel. As empresas que vão usá-lo (imobiliárias e, depois, empresas
maiores) querem os dados no próprio servidor, e a Vercel tem limites que atrapalham um cliente de
e-mail: 4,5 MB por pedido, 60 s por função, sem processo contínuo para tempo real e plano gratuito
só para uso não comercial.

## Decisão

- O alvo principal é uma imagem Docker que serve o site e a API (`server/standalone.ts`), com Caddy na
  frente para HTTPS.
- A lógica fica em `server/mail` e `server/http`, sem depender de framework. Vercel e Node puro são
  adaptadores finos do mesmo núcleo.
- Em produção o servidor não sobe sem código de acesso.

## Consequências

- O mesmo código roda no notebook (`npm run dev`), no servidor da empresa e na Vercel.
- Abre caminho para o worker de tempo real (IMAP IDLE), banco e fila na R1.
- Quem instala passa a cuidar de atualização e backup; o guia `docs/servidor-proprio.md` cobre isso.

## Alternativas consideradas

- Só Vercel: rejeitada pelos limites acima e pela exigência de dados no servidor da empresa.
- Framework HTTP (Express, Fastify): desnecessário hoje; `node:http` tem tudo o que é preciso e menos
  dependências. Pode ser revisto se as rotas crescerem.
