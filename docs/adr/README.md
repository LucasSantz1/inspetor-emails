# Decisões de arquitetura (ADRs)

Cada decisão que muda a estrutura do projeto vira um registro curto aqui: contexto, decisão e
consequências. Decisões não são apagadas; quando mudam, um ADR novo substitui o antigo.

| ADR                                                       | Decisão                                                                                         | Status                                   |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------- |
| [0001](0001-servidor-proprio.md)                          | Servidor próprio em Docker como alvo principal; Vercel opcional                                 | Aceita                                   |
| [0002](0002-monolito-modular.md)                          | Monólito modular em TypeScript                                                                  | Aceita                                   |
| [0003](0003-postgres-rls.md)                              | PostgreSQL com Row-Level Security para isolar empresas                                          | Proposta (R1)                            |
| [0004](0004-fila-redis.md)                                | Fila em Redis (BullMQ) para análise em segundo plano e tempo real                               | Substituída em parte pela 0014           |
| [0005](0005-cofre-de-senhas.md)                           | Cofre de senhas com cifra de envelope                                                           | Proposta (R1)                            |
| [0006](0006-licenca-agpl-open-core.md)                    | AGPL-3.0 no núcleo e módulos comerciais em `ee/`                                                | Aceita, a validar com advogado           |
| [0007](0007-email-marketing.md)                           | E-mail marketing com custo por disparo, por provedores plugáveis                                | Proposta (R1 e R2)                       |
| [0008](0008-temas.md)                                     | Temas como dados, em formato aberto, distribuídos pela comunidade                               | Aceita                                   |
| [0009](0009-integracoes-crm.md)                           | Integrações com CRM por conectores abertos e XML dos portais                                    | Aceita                                   |
| [0010](0010-seguranca-base.md)                            | Linha de base de segurança: ASVS 2, cofre local e CI de segurança                               | Aceita                                   |
| [0011](0011-login-da-equipe.md)                           | Login da equipe no PostgreSQL, sem ORM e sem dependências nativas                               | Aceita (convites substituídos pela 0012) |
| [0012](0012-acesso-simples.md)                            | Acesso simples: usuário e senha, cadastro pelo administrador                                    | Aceita                                   |
| [0013](0013-cargos-e-cofre-no-servidor.md)                | Cargos com permissões no servidor e senhas de e-mail com cifra de envelope                      | Aceita                                   |
| [0014](0014-tempo-real-segundo-plano-e-crm-da-empresa.md) | Tempo real (IMAP IDLE + SSE), análise em Web Worker, CRM da empresa e tentativas entre réplicas | Aceita                                   |
| [0015](0015-caixa-da-equipe-tema-e-politica.md)           | Caixa da equipe (contato@) com notas, avisos por LISTEN/NOTIFY, tema e política do cofre        | Aceita                                   |

Para propor uma decisão nova, copie o modelo abaixo em `NNNN-titulo-curto.md` e abra um pull request.
Mudanças grandes passam antes por uma RFC pública de 14 dias (veja o CONTRIBUTING).

```markdown
# NNNN · Título

- Status: proposta | aceita | substituída por NNNN
- Data: AAAA-MM-DD

## Contexto

## Decisão

## Consequências

## Alternativas consideradas
```
