# 0004 · Fila em Redis para segundo plano e tempo real

- Status: substituída em parte pela [0014](0014-tempo-real-segundo-plano-e-crm-da-empresa.md) (0.20):
  sem BullMQ nem processo "worker" por enquanto; Redis opcional, só para várias réplicas.
- Data: 2026-10-16

## Decisão

Redis com BullMQ para: análise em segundo plano, inspeção de anexos, conexões IMAP IDLE e
agendamento de relatórios. O worker roda no mesmo código, com outro ponto de entrada.

## Consequências

- O limite de pedidos por minuto passa da memória para o Redis quando houver mais de uma réplica.
- Sem Redis, o app continua funcionando no modo atual (dados no navegador).
