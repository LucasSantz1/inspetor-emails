# Política de segurança

O Inspetor de E-mails lida com contas e mensagens de empresas. Levamos falhas de segurança a sério e
agradecemos quem as relata com responsabilidade.

## Versões com correções de segurança

| Versão        | Suporte        |
| ------------- | -------------- |
| 0.7.x (atual) | Sim            |
| 0.6.x         | Até 31/03/2027 |
| 0.5.x         | Até 31/03/2027 |
| 0.4.x         | Até 31/03/2027 |
| 0.3.x         | Até 31/12/2026 |
| < 0.3         | Não: atualize  |

A partir da 1.0, versões de suporte longo recebem correções de segurança por 12 meses.

## Como relatar uma falha

- **Não abra issue pública.**
- Use o recurso "Report a vulnerability" (relato privado) do GitHub neste repositório, ou escreva para
  o e-mail de segurança dos mantenedores informado na página do projeto.
- Inclua: o que encontrou, como reproduzir, o impacto e, se tiver, uma sugestão de correção.
- Nunca envie e-mails reais, senhas ou dados de clientes. Use dados de exemplo.

## O que esperar

| Etapa                             | Prazo                                                                      |
| --------------------------------- | -------------------------------------------------------------------------- |
| Confirmação de recebimento        | até 3 dias úteis                                                           |
| Avaliação inicial e gravidade     | até 7 dias                                                                 |
| Correção de falha crítica ou alta | até 30 dias                                                                |
| Divulgação pública                | depois da correção, em até 90 dias, com crédito a quem relatou (se quiser) |

## Escopo

Dentro: o código deste repositório, a imagem Docker e a configuração padrão (Caddy, compose).
Fora: servidores de e-mail de terceiros, instalações com configuração alterada e ataques que exigem
acesso físico ou à conta do administrador.

## Como o projeto cuida da segurança

Auditoria por versão, modelo de ameaças, matriz ISO/IEC 27001 · 27701 · OWASP · LGPD, plano de
resposta a incidentes e regras de desenvolvimento seguro estão em
[docs/seguranca/](docs/seguranca/README.md). A CI roda `npm audit`, gitleaks, CodeQL, Semgrep,
Trivy e os testes de ataque (`npm run test:security`) em todo pull request.

## Boas práticas para quem instala

- Defina um `APP_ACCESS_CODE` longo e troque quando alguém sair da equipe.
- Liste os servidores de e-mail em `MAIL_ALLOWED_HOSTS` e os de CRM em `CRM_ALLOWED_HOSTS`.
- Ative o **cofre com senha** (central de segurança, ícone de escudo) em todos os computadores.
- Nunca use `MAIL_ALLOW_PRIVATE_HOSTS` em produção.
- Mantenha o servidor e a imagem atualizados (`git pull && docker compose up -d --build`).
