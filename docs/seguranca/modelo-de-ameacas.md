# Modelo de ameaças

O ativo mais sensível é o **conteúdo dos e-mails** (dados pessoais de clientes, documentos,
valores) e, logo depois, as **senhas das contas** e as **chaves de CRM**. O Inspetor reduz o risco
guardando tudo só no navegador de quem usa (cifrado, com o cofre) e mantendo o servidor **sem
estado**: ele recebe a senha a cada pedido, conversa com o servidor de e-mail e esquece.

Método: STRIDE por componente, revisado a cada história que muda uma fronteira (Definição de
Pronto). Última revisão: 18/10/2026, versão 0.7.0.

## Fluxo de dados e fronteiras de confiança

```mermaid
flowchart LR
  subgraph Navegador["Navegador da pessoa (confiável quando desbloqueado)"]
    UI[App React] --> IDB[(IndexedDB<br/>e-mails, contas, integrações<br/>cifrados pelo cofre)]
    UI --> Quadro[Quadro isolado<br/>HTML do e-mail sem scripts]
  end
  subgraph Servidor["Servidor do app (Docker ou Vercel) — sem estado"]
    Caddy[Caddy · HTTPS] --> API[API /api/mail e /api/crm<br/>código de acesso, limites]
  end
  UI -- "HTTPS + código de acesso<br/>senha da conta por pedido" --> Caddy
  API -- "IMAP/POP3/SMTP com TLS 1.2+" --> Mail[(Servidor de e-mail<br/>da empresa)]
  API -- "HTTPS, sem rede interna" --> CRM[(CRM / XML dos portais)]
  Remetente([Remetente externo<br/>possível golpista]) -. "e-mail hostil" .-> Mail
```

Fronteiras: (1) remetente → servidor de e-mail → app (conteúdo não confiável); (2) navegador →
servidor do app (pedido autenticado só pelo código da equipe); (3) servidor do app → servidores de
e-mail e CRMs (endereços escolhidos pelo usuário: risco de SSRF); (4) disco do computador
(perfil do navegador).

## Ameaças e controles

| #   | Componente                  | STRIDE                        | Ameaça                                                                                            | Controles                                                                                                                                                                                                                                            | Risco residual                                   |
| --- | --------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| T1  | Leitor                      | Elevação / Adulteração        | E-mail com script, formulário de senha, link disfarçado ou SVG ativo                              | Quadro `sandbox` sem `allow-scripts`; sanitizador remove elementos ativos, eventos e todo `href`; CSP do quadro `default-src 'none'`; destino real na aba Links; 31 cargas de teste                                                                  | Baixo                                            |
| T2  | Leitor                      | Divulgação                    | Pixel de rastreio revela que o e-mail foi aberto                                                  | Imagens externas bloqueadas por padrão; liberar é por e-mail e só por https; `referrerpolicy=no-referrer`                                                                                                                                            | Baixo                                            |
| T3  | Leitor                      | Negação de serviço            | E-mail com milhares de partes ou texto que trava regex                                            | Limites de profundidade (12), partes (500), tamanho (40 MB) e regex com teto                                                                                                                                                                         | Baixo                                            |
| T4  | API                         | Falsificação                  | Uso do servidor por quem não é da equipe (tentar senhas em contas, relay)                         | Código de acesso obrigatório em produção (o servidor não sobe sem ele); comparação em tempo constante; bloqueio após 10 erros; limite por IP                                                                                                         | Médio até haver login individual (R1)            |
| T5  | API                         | Falsificação (CSRF)           | Página maliciosa usa o servidor pelo navegador da pessoa                                          | Só JSON (força preflight), recusa `cross-site` e `Origin` diferente; sem cookies de sessão                                                                                                                                                           | Baixo                                            |
| T6  | API → rede                  | Elevação (SSRF)               | Usuário aponta “servidor de e-mail” ou “XML/API do CRM” para a rede interna ou metadados da nuvem | Bloqueio por faixas IANA (inclui IPv4 dentro de IPv6), checagem no momento da conexão (sem troca de DNS), a cada redirecionamento, portas de e-mail fixas, listas `MAIL_ALLOWED_HOSTS`/`CRM_ALLOWED_HOSTS`                                           | Baixo                                            |
| T7  | API → servidores            | Divulgação                    | Senha interceptada no caminho                                                                     | TLS obrigatório (STARTTLS exigido), certificado válido por padrão, TLS 1.2+; aviso na central quando a conta aceita certificado inválido                                                                                                             | Baixo                                            |
| T8  | API                         | Divulgação                    | Senha ou chave em registro de log ou mensagem de erro                                             | Logs só com método, rota, status e tempo; erros traduzidos sem segredos nem URL completa; trilha de segurança sem o código digitado                                                                                                                  | Baixo                                            |
| T9  | API                         | Negação de serviço            | Corpos enormes, conexões lentas, servidor de e-mail malicioso                                     | Limite de corpo, tempos de conexão/cabeçalho, teto de memória no POP3, limites de resposta do CRM (5 a 40 MB)                                                                                                                                        | Médio (um só processo)                           |
| T10 | Navegador                   | Divulgação                    | Computador perdido, compartilhado ou perfil copiado                                               | **Cofre com senha** (PBKDF2 600 mil + AES-GCM 256), bloqueio automático, “apagar tudo”                                                                                                                                                               | Médio sem cofre; baixo com cofre                 |
| T11 | Navegador                   | Elevação (XSS no app)         | Script injetado lê dados e o código de acesso                                                     | CSP `script-src 'self'` sem `unsafe-eval`; React escapa textos; nenhum `innerHTML`; links externos validados                                                                                                                                         | Baixo                                            |
| T12 | Temas                       | Adulteração                   | Tema da comunidade injeta CSS/script ou esconde alertas                                           | Tema é só dados validados; cores de alerta fixas; sem CSS livre                                                                                                                                                                                      | Baixo                                            |
| T13 | Integrações                 | Adulteração                   | CRM comprometido devolve link `javascript:` ou HTML                                               | Servidor só aceita http(s); navegador confere de novo; textos sempre como texto                                                                                                                                                                      | Baixo                                            |
| T14 | Cadeia de suprimentos       | Adulteração                   | Pacote npm ou ação da CI maliciosa                                                                | Lockfile, `npm ci --ignore-scripts` no Docker, `npm audit` na CI, Dependabot, ações fixadas por commit, SBOM a cada build                                                                                                                            | Médio (inerente ao ecossistema)                  |
| T15 | Repositório                 | Divulgação                    | Segredo enviado ao git                                                                            | gitleaks na CI; `.env` no `.gitignore`; e-mails reais bloqueados (`*.eml`)                                                                                                                                                                           | Baixo                                            |
| T16 | Operação                    | Repúdio                       | Não saber quem tentou acessar                                                                     | Trilha de segurança (JSON) com evento, IP e rota                                                                                                                                                                                                     | Médio até a trilha de auditoria por usuário (R1) |
| T17 | Consulta RDAP (SEG-03)      | Divulgação / SSRF             | Vazar o que a empresa recebe ou usar a consulta para alcançar a rede interna                      | Só nomes de domínio validados (máx. 30 por pedido), nunca endereços; cliente HTTP das integrações (só https, sem rede interna, limites de tempo e tamanho); servidores RDAP da tabela oficial da IANA; cache; `DOMAIN_AGE_LOOKUP=off`                | Baixo                                            |
| T18 | Leitura de QR Code (SEG-08) | Negação de serviço / Elevação | Imagem maliciosa travar ou explorar o navegador                                                   | Só PNG, JPEG, GIF, WebP e BMP de até 5 MB e 25 milhões de pixels (lidos do cabeçalho antes de decodificar); decodificação pelo próprio navegador num canvas fora da tela; jsQR sem rede; nada é exibido                                              | Baixo                                            |
| T19 | Login da equipe (0.13)      | Falsificação / Elevação       | Adivinhar senha, roubar sessão, usar convite de outro, ver dados de outra empresa                 | Senha forte com scrypt; TOTP; bloqueio por e-mail e IP; cookie `__Host-` HttpOnly/Strict; token só por resumo no banco; convite de uso único com validade no `#` do link; RLS com papel restrito; desativação derruba sessões; trilha só de inclusão | Baixo                                            |

## Quando revisar

- Nova integração, novo protocolo ou nova rota de API.
- Login, banco de dados e multiempresa (R1): entram T17 (acesso entre empresas — RLS), T18
  (sessão), T19 (cofre de senhas no servidor, ADR-0005).
- Antes de cada versão maior e depois de qualquer incidente.
