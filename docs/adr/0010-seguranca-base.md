# 0010 · Linha de base de segurança: ASVS nível 2, cofre local e segurança contínua na CI

- Status: aceita
- Data: 2026-10-18

## Contexto

O produto trata o conteúdo de e-mails corporativos (dados pessoais de terceiros) e será vendido a
empresas que pedem aderência à ISO/IEC 27001 e à LGPD. A auditoria de outubro de 2026
(`docs/seguranca/auditoria-2026-10.md`) encontrou, entre outros, um SSRF por IPv4 escrito dentro
de IPv6, links clicáveis em SVG no leitor, ausência de bloqueio por força bruta e uma afirmação
falsa sobre proteção dos dados no disco.

## Decisão

1. **Alvo de verificação:** OWASP ASVS 5.0 nível 2 para todo o produto; matriz de controles
   ISO/IEC 27001:2022 Anexo A e 27701:2025 mantida em `docs/seguranca/controles.md`.
2. **Dados locais:** cofre opcional com senha (cifra de envelope: PBKDF2-SHA256 600 mil
   iterações embrulhando uma chave AES-GCM 256), cobrindo conteúdo dos e-mails, senhas e chaves
   de CRM; tela de bloqueio antes de qualquer leitura; bloqueio automático por inatividade.
3. **Servidor:** portão de entrada único para a API (só JSON do próprio site, bloqueio por
   tentativas, IP pelo proxy confiável) e bloqueio de rede interna por `net.BlockList` com a
   tabela da IANA.
4. **Toda falha corrigida ganha um teste de ataque** (`npm run test:security`), obrigatório na CI.
5. **Segurança contínua:** workflow com `npm audit`, revisão de dependências e licenças, gitleaks,
   CodeQL, Semgrep, Trivy e SBOM; ações fixadas por commit; Dependabot.

## Consequências

- Esquecer a senha do cofre apaga os dados do navegador (e-mails das contas voltam pela
  sincronização). A tela deixa isso claro antes de ativar.
- Ativar o cofre leva ~1 s (derivação da chave) e recifra o que já está guardado.
- Pedidos à API que não sejam `application/json` do próprio site passam a ser recusados (clientes
  de terceiros precisam enviar o cabeçalho correto).
- Login individual, MFA, sessão com cookie `HttpOnly` e contador de tentativas no Redis ficam
  para a R1 (riscos aceitos e documentados).
