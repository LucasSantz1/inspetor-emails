# 0002 · Monólito modular em TypeScript

- Status: aceita
- Data: 2026-10-16

## Contexto

Time pequeno (2 desenvolvedores), produto em descoberta e necessidade de instalação simples no
servidor do cliente.

## Decisão

Um único serviço em TypeScript, dividido em módulos com fronteiras claras: detector (`src/core`),
e-mail (`server/mail`), HTTP (`server/http`) e, nas próximas releases, equipe, leads e relatórios.
Um módulo só vira serviço separado quando uma métrica de carga pedir.

## Consequências

- Uma imagem, um deploy, um conjunto de testes.
- O worker da R1 é o mesmo código com outro ponto de entrada (`server/worker.ts`), não um projeto novo.
