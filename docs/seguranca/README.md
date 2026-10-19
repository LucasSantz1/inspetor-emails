# Segurança e privacidade

O Inspetor lida com o dado mais sensível de uma empresa: os e-mails. A regra do projeto é que
**segurança faz parte da definição de pronto**, não é uma etapa no fim. Esta pasta reúne como isso
é feito e verificado.

| Documento                                              | Para quê                                                                                 |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| [auditoria-2026-10.md](auditoria-2026-10.md)           | Última auditoria: 23 achados, correções, riscos aceitos                                  |
| [modelo-de-ameacas.md](modelo-de-ameacas.md)           | Fronteiras de confiança e ameaças por componente (STRIDE)                                |
| [controles.md](controles.md)                           | ISO/IEC 27001:2022, 27701:2025, OWASP ASVS 5.0 e Top 10:2025, LGPD — controle a controle |
| [lgpd.md](lgpd.md)                                     | Papéis, inventário de dados, direitos do titular e modelo de RIPD                        |
| [resposta-a-incidentes.md](resposta-a-incidentes.md)   | O que fazer em um vazamento (prazos da ANPD)                                             |
| [desenvolvimento-seguro.md](desenvolvimento-seguro.md) | Checklist de PR, ferramentas da CI, regras de criptografia                               |

## Resumo da proteção (versão 0.7.0)

- **Leitura segura:** HTML do e-mail num quadro sem scripts, sem links clicáveis, sem recursos
  externos; anexos nunca abertos; detector de golpes explicável.
- **Dados no navegador:** cofre opcional com senha (AES-GCM 256, PBKDF2 600 mil iterações),
  bloqueio automático, “apagar tudo”.
- **Servidor sem estado:** não guarda e-mails nem senhas; recusa subir em produção sem código de
  acesso; bloqueio de força bruta; só JSON do próprio site; sem acesso à rede interna (SSRF).
- **Transporte:** HTTPS com HSTS, TLS 1.2+ com servidores de e-mail e CRMs.
- **Cadeia de suprimentos:** `npm audit`, CodeQL, Semgrep, gitleaks, Trivy, Dependabot, SBOM.

## Responsabilidade compartilhada

| O projeto (software)                               | A empresa que instala                                        |
| -------------------------------------------------- | ------------------------------------------------------------ |
| Código seguro, testes de ataque, correções rápidas | Manter atualizado (`docker compose pull`)                    |
| Padrões seguros (TLS, CSP, cofre disponível)       | Ativar o cofre, código de acesso forte, listas de servidores |
| Documentação e evidências técnicas                 | Política, treinamento, RIPD, contratos, incidentes           |
| Servidor que não guarda dados                      | Firewall, backup do `.env`, monitorar registros              |

Encontrou uma falha? Siga o [SECURITY.md](../../SECURITY.md) — nunca em issue pública.
