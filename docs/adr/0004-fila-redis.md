# 0004 · Fila em Redis para segundo plano e tempo real

- Status: proposta (entra na R1, histórias PLT-09 e PLT-10)
- Data: 2026-10-16

## Decisão

Redis com BullMQ para: análise em segundo plano, inspeção de anexos, conexões IMAP IDLE e
agendamento de relatórios. O worker roda no mesmo código, com outro ponto de entrada.

## Consequências

- O limite de pedidos por minuto passa da memória para o Redis quando houver mais de uma réplica.
- Sem Redis, o app continua funcionando no modo atual (dados no navegador).
