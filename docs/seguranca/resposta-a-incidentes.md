# Resposta a incidentes

Um incidente é qualquer evento que comprometa a confidencialidade, a integridade ou a
disponibilidade dos e-mails, das senhas ou do servidor. Este roteiro segue ISO/IEC 27002:2022
(5.24 a 5.28) e a LGPD (art. 48; Resolução CD/ANPD nº 15/2024). Adapte nomes e contatos à empresa.

## Prazos que não podem passar

| O quê                                                           | Prazo                                 |
| --------------------------------------------------------------- | ------------------------------------- |
| Conter (trocar código, apagar dados, isolar servidor)           | Imediatamente                         |
| Decidir se há risco ou dano relevante aos titulares             | Assim que possível, com o encarregado |
| Comunicar a ANPD e os titulares (quando houver risco relevante) | **3 dias úteis** do conhecimento      |
| Guardar o registro do incidente                                 | **5 anos**, mesmo sem comunicação     |

## Passo a passo

1. **Registrar** (hora, quem percebeu, o que se viu). Abrir a ficha do incidente.
2. **Conter** — pelo tipo de incidente (tabela abaixo).
3. **Avaliar**: quais dados, quantos titulares, se havia cofre ativo, se há dado sensível,
   financeiro ou de autenticação (estes tornam a comunicação mais provável).
4. **Erradicar e recuperar**: corrigir a causa, atualizar o servidor, trocar segredos.
5. **Comunicar** quando aplicável: ANPD (formulário oficial) e titulares, em linguagem simples.
6. **Aprender**: revisão sem culpados em até 10 dias; atualizar o
   [modelo de ameaças](modelo-de-ameacas.md) e acrescentar um teste que reproduza o caso.

## Cenários comuns

| Cenário                                | Contenção imediata                                                                                       | Observações                                                                                                   |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Código de acesso da equipe vazou       | Trocar `APP_ACCESS_CODE` no `.env` e `docker compose up -d`; avisar a equipe                             | O código sozinho não dá acesso a e-mails (é preciso a senha de cada conta), mas permite usar o servidor       |
| Computador perdido ou roubado          | Trocar as senhas das contas de e-mail usadas nele; revogar tokens de CRM                                 | Com cofre ativo e bloqueado, os dados estão cifrados; sem cofre, tratar como vazamento do que estava guardado |
| Alguém clicou em golpe e digitou senha | Trocar a senha da conta; conferir regras de encaminhamento e respostas automáticas no servidor de e-mail | Usar “Mover golpes para Spam” e avisar a equipe                                                               |
| Servidor do app comprometido           | Desligar o container; trocar `APP_ACCESS_CODE` e as senhas das contas usadas no período                  | O servidor não guarda e-mails, mas um atacante poderia ver senhas em trânsito enquanto controla o processo    |
| Chave de CRM exposta                   | Revogar e criar outra no CRM; atualizar a integração                                                     | Preferir tokens só de leitura                                                                                 |
| Falha de segurança no Inspetor         | Seguir o [SECURITY.md](../../SECURITY.md); aplicar a versão corrigida                                    | Mantenedores publicam aviso e correção                                                                        |

## Evidências úteis

- Registros JSON do container (`docker compose logs app`), com eventos `tipo: "seguranca"`
  (códigos errados, bloqueios, pedidos de outro site).
- Registros do Caddy (acessos HTTPS).
- Histórico do servidor de e-mail (logins IMAP/SMTP), pedido ao provedor.

Preserve os registros antes de reiniciar serviços.
