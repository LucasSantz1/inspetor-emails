# Desenvolvimento seguro

Como o projeto mantém o código seguro a cada mudança (ISO/IEC 27002:2022 8.25 a 8.29; OWASP
ASVS 5.0 V15). Vale para mantenedores e para quem contribui.

## Em cada história

1. **Requisito de segurança** escrito nos critérios de aceite quando a história toca senha,
   chave, conteúdo de e-mail, rede ou armazenamento.
2. **Modelo de ameaças** atualizado se mudar uma fronteira (nova rota, novo protocolo, nova
   integração): uma linha nova em [modelo-de-ameacas.md](modelo-de-ameacas.md).
3. **Teste de ataque** junto com a correção de qualquer falha: o teste reproduz o ataque e falha
   se a correção for desfeita (`server/security/__tests__`, `*.security.test.tsx`).

## Checklist do pull request

- [ ] Entrada externa validada (zod no servidor; nada de confiar no navegador).
- [ ] Nenhum segredo em log, erro, URL de exemplo ou teste (use valores falsos).
- [ ] Rede só pelo `ctx.http` (integrações) ou `resolveEndpoint` (e-mail): nunca `fetch` direto
      para endereço vindo do usuário.
- [ ] HTML de terceiros só pelo `sanitizeEmailHtml` e dentro do quadro isolado.
- [ ] Links externos com `safeExternalUrl` e `rel="noreferrer noopener"`.
- [ ] Sem `innerHTML`, `dangerouslySetInnerHTML`, `eval` ou `new Function`.
- [ ] Dependência nova justificada (tamanho, manutenção, licença compatível com AGPL).
- [ ] `npm run check` e `npm run test:security` passando.

## Ferramentas automáticas (CI)

| Quando                  | O quê                                                                         | Falha a CI se                                             |
| ----------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------- |
| Todo PR e push          | `npm run check` (tipos, lint, 270+ testes)                                    | qualquer erro                                             |
| Todo PR e push          | Qualidade do detector em 500 e-mails rotulados (relatório no resumo)          | métrica principal piora mais de 0,5 ponto                 |
| Todo PR, push e semanal | `npm audit`                                                                   | produção com falha moderada+, desenvolvimento com alta+   |
| Todo PR (repo público)  | Revisão de dependências novas                                                 | falha moderada+ ou licença proibida                       |
| Todo PR, push e semanal | gitleaks (histórico completo)                                                 | segredo encontrado                                        |
| Todo PR, push e semanal | CodeQL `security-extended` e Semgrep (OWASP, Node, React, segredos)           | achado de severidade ERRO (CodeQL: erro; avisos anotados) |
| Todo PR, push e semanal | Testes de ataque (`npm run test:security`)                                    | qualquer falha                                            |
| Todo PR, push e semanal | Trivy na imagem e no Dockerfile/compose                                       | falha alta ou crítica com correção                        |
| Cada build              | SBOM CycloneDX (artefato)                                                     | —                                                         |
| Semanal                 | Dependabot agrupado: 1 PR de atualizações pequenas, 1 de Actions, 1 de Docker | —                                                         |

Ações da CI são fixadas por commit (não por tag), e o Docker instala dependências com
`--ignore-scripts`.

Os achados de CodeQL, Semgrep, gitleaks e Trivy aparecem como **anotações no pull request**, na linha
do arquivo (`scripts/ci-achados.mjs`), e os relatórios completos ficam como artefato do teste. Assim a
verificação funciona também em repositório privado, sem a tela de alertas do GitHub (Code Scanning).
O gitleaks e o Semgrep não varrem os arquivos de teste nem o certificado de teste
(`.gitleaks.toml`, `.semgrepignore`): os testes usam só valores inventados. A imagem final do Docker
não leva npm, npx, corepack nem yarn: o app roda só com o `node`.

## Segredos

- Nunca no repositório: `.env` está no `.gitignore`; o gitleaks confere o histórico.
- Exemplo de configuração só com valores vazios (`.env.example`).
- Vazou? Trocar primeiro, limpar o histórico depois ([resposta-a-incidentes.md](resposta-a-incidentes.md)).

## Criptografia — regras do projeto

- Usar só a Web Crypto (navegador) e `node:crypto` (servidor). Nada de algoritmo próprio.
- AES-GCM 256 com IV aleatório de 12 bytes por cifra; nunca reutilizar IV.
- Derivação de senha: PBKDF2-HMAC-SHA256 com 600 mil iterações (rever a cada 2 anos ou migrar
  para Argon2id quando houver suporte nativo nos navegadores).
- Comparar segredos com `sameSecret` (resumos SHA-256 + `timingSafeEqual`).
- TLS 1.2 ou superior em toda conexão; certificado inválido só com escolha explícita e alerta.

## Divulgação responsável

Falhas são relatadas em particular ([SECURITY.md](../../SECURITY.md)). Correções saem com aviso
no CHANGELOG e, quando grave, aviso de segurança no GitHub (GHSA) com CVE.

## Revisões periódicas

- A cada versão maior: auditoria como [auditoria-2026-10.md](auditoria-2026-10.md).
- Antes da 1.0: teste de invasão externo (OPS-04).
- Trimestral: revisar riscos aceitos e o modelo de ameaças.
