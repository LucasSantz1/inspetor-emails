# Instalar no servidor próprio

Guia para colocar o Inspetor de E-mails no servidor da empresa, com Docker e HTTPS automático.
É o caminho principal do projeto ([ADR-001](adr/0001-servidor-proprio.md)); a Vercel é opcional.

## O que vai rodar

```
Internet ──443──▶ Caddy (HTTPS, certificado automático) ──▶ app Node :3000 ──▶ IMAP/SMTP do provedor
                                                            ├─ site (dist/)
                                                            ├─ /api/mail/*  (mesmo núcleo da Vercel)
                                                            └─ /api/health
```

Sem banco, o servidor não guarda dados: mensagens, análises e contas ficam no navegador de cada
pessoa. Com o login da equipe (perfil `equipe`, PostgreSQL), o servidor guarda as pessoas, as contas
de e-mail e o CRM da empresa (senhas e chaves cifradas), a trilha de auditoria e as tentativas de
senha, e avisa e-mail novo na hora (IMAP IDLE). As mensagens e as análises continuam no navegador.

### Várias réplicas (opcional)

Para rodar mais de uma réplica do app atrás de um balanceador, suba o Redis
(`docker compose --profile equipe --profile replicas up -d`) e defina `REDIS_URL=redis://redis:6379`
no `.env`. O bloqueio por tentativas erradas e os pedidos por minuto passam a valer para todas as
réplicas. As migrações do banco têm bloqueio: as réplicas podem subir juntas. `/api/health` informa
onde ficam as tentativas (`"tentativas": "redis" | "postgres" | "memoria"`).

O canal de eventos (`/api/eventos`) é uma conexão longa: o proxy não pode comprimir nem segurar em
buffer. O `deploy/Caddyfile` do projeto já faz isso; em outro proxy (nginx), use
`proxy_buffering off` nessa rota.

## Requisitos

| Item      | Mínimo                                                                 | Recomendado para 20+ pessoas |
| --------- | ---------------------------------------------------------------------- | ---------------------------- |
| CPU e RAM | 2 vCPU, 4 GB                                                           | 4 vCPU, 8 GB                 |
| Disco     | 40 GB SSD                                                              | 80 GB SSD                    |
| Sistema   | Ubuntu 24.04 LTS (ou outro Linux com Docker)                           | igual                        |
| Rede      | Portas 80 e 443 abertas; domínio apontado (registro A/AAAA)            | igual                        |
| Saída     | Acesso às portas IMAP (993) ou POP3 (995) e SMTP (465/587) do provedor | igual                        |

Para testar na sua máquina, use `DOMAIN=localhost`: o Caddy cria um certificado local.

## Instalação passo a passo

1. **Instale o Docker** (com o plugin compose):

   ```bash
   curl -fsSL https://get.docker.com | sh
   sudo usermod -aG docker $USER   # saia e entre de novo na sessão
   ```

2. **Libere só o necessário no firewall:**

   ```bash
   sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp
   sudo ufw enable
   ```

3. **Baixe o projeto e configure:**

   ```bash
   git clone <endereço-do-repositório> inspetor-emails && cd inspetor-emails
   cp .env.example .env
   nano .env
   ```

   Preencha pelo menos `DOMAIN`, `APP_ACCESS_CODE` (frase longa e aleatória, por exemplo
   `openssl rand -base64 24`) e `MAIL_ALLOWED_HOSTS`. Proteja o arquivo: `chmod 600 .env`.

4. **Suba.** Há dois caminhos; o resultado é o mesmo.

   **Com a imagem publicada (recomendado):** a CI gera a imagem de cada versão para amd64 e arm64,
   com lista de componentes (SBOM) e origem (proveniência) anexadas. No `.env`, informe
   `INSPETOR_IMAGE=ghcr.io/sua-org/inspetor-emails` e `APP_VERSION=0.8.0` (a versão desejada) e rode:

   ```bash
   docker compose pull
   docker compose up -d
   docker compose ps          # app deve aparecer como "healthy"
   curl https://SEU_DOMINIO/api/health
   ```

   **Gerando a imagem aqui:** sem `INSPETOR_IMAGE`, rode `docker compose up -d --build`.

5. **Passe para a equipe** o endereço do site e o código de acesso. Cada pessoa conecta a própria conta
   de e-mail no app (IMAP 993 e SMTP 465 na maioria das hospedagens cPanel).

## Operação do dia a dia

| Tarefa                     | Comando                                                                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Ver registros do app       | `docker compose logs -f app`                                                                                                         |
| Ver registros do HTTPS     | `docker compose logs -f caddy`                                                                                                       |
| Reiniciar                  | `docker compose restart app`                                                                                                         |
| Atualizar para nova versão | troque `APP_VERSION` no `.env`, depois `docker compose pull && docker compose up -d` (ou `git pull && docker compose up -d --build`) |
| Voltar uma versão          | volte `APP_VERSION` no `.env` e rode `docker compose up -d` (ou `git checkout v0.7.0 && docker compose up -d --build`)               |
| Trocar o código de acesso  | edite `APP_ACCESS_CODE` no `.env` e rode `docker compose up -d`                                                                      |
| Parar tudo                 | `docker compose down`                                                                                                                |

Os registros são uma linha JSON por pedido, com método, rota, status e tempo. Nunca contêm senha,
conteúdo de e-mail, query string ou cabeçalhos.

**Erros com código.** Quando algo dá errado (erro inesperado ou falha de conexão com o servidor de
e-mail ou CRM), a pessoa vê uma mensagem com um código, por exemplo `E-7F3A2C9B`, e o registro ganha
uma linha `"tipo":"erro"` com o mesmo código, a rota, a classe do erro e uma mensagem sem e-mails,
endereços, números de documento ou senhas. Para achar:

```bash
docker compose logs app | grep E-7F3A2C9B
```

Erros da tela (navegador) têm código `C-…`; o botão "Copiar detalhes para o suporte" junta código,
versão, onde quebrou e o navegador, também sem dados pessoais.

**Troque o código de acesso** sempre que alguém sair da equipe.

## Conferir a imagem publicada

Cada versão sai pela CI a partir da tag `vX.Y.Z` (`.github/workflows/release.yml`), depois de
passar por todos os testes, pelos testes de ataque e pelo `npm audit`. O release no GitHub traz as
notas do CHANGELOG, o digest da imagem e dois SBOMs em CycloneDX (dependências e imagem completa).

```bash
# Lista de componentes e origem anexadas à imagem
docker buildx imagetools inspect ghcr.io/sua-org/inspetor-emails:0.8.0 --format '{{ json .SBOM }}'
docker buildx imagetools inspect ghcr.io/sua-org/inspetor-emails:0.8.0 --format '{{ json .Provenance }}'

# Confira se a imagem baixada é a mesma testada pela CI (compare com o digest do release)
docker image inspect ghcr.io/sua-org/inspetor-emails:0.8.0 --format '{{index .RepoDigests 0}}'
```

Etiquetas: `0.8.0` (exata), `0.8` (última correção da 0.8) e `latest` (última versão estável).
Em produção, use a etiqueta exata em `APP_VERSION`.

## Backup

Enquanto os dados ficam no navegador, o servidor tem só dois itens a guardar:

- o arquivo `.env` (guarde fora do servidor, num cofre de senhas);
- o volume `caddy_data` (certificados; se perder, o Caddy emite de novo).

A partir da R1, o backup diário cifrado do PostgreSQL entra neste guia (história OPS-02).

## Sem Docker

```bash
npm ci
npm run build && npm run build:server
NODE_ENV=production APP_ACCESS_CODE="..." MAIL_ALLOWED_HOSTS="..." TRUST_PROXY=true npm start
```

Use um gerenciador de processos (systemd, por exemplo) e um proxy com HTTPS na frente. Exemplo de
serviço systemd:

```ini
[Unit]
Description=Inspetor de E-mails
After=network.target

[Service]
WorkingDirectory=/opt/inspetor-emails
EnvironmentFile=/opt/inspetor-emails/.env
Environment=NODE_ENV=production TRUST_PROXY=true
ExecStart=/usr/bin/node dist-server/server/standalone.js
User=inspetor
Restart=on-failure
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true

[Install]
WantedBy=multi-user.target
```

## Proteções que já vêm ligadas

- O app **não sobe em produção** sem `APP_ACCESS_CODE` (mínimo de 12 caracteres), com
  `REQUIRE_ACCESS_CODE=false` ou com `MAIL_ALLOW_PRIVATE_HOSTS=true`.
- Limite de pedidos por minuto e por IP na API de e-mail (`RATE_LIMIT_PER_MINUTE`, padrão 120).
- Bloqueio de endereços internos (SSRF), só portas de e-mail e TLS obrigatório.
- Cabeçalhos de segurança iguais aos da Vercel (CSP, X-Frame-Options, Referrer-Policy…) e HSTS no Caddy.
- Container somente leitura, sem privilégios extras, usuário `node`, porta 3000 exposta só para a própria
  máquina.

## Solução de problemas

| Sintoma                                                  | O que verificar                                                                       |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `app` reinicia sem parar                                 | `docker compose logs app`: em geral falta `APP_ACCESS_CODE` ou ele é curto demais     |
| Certificado não sai                                      | O domínio aponta para o servidor? As portas 80 e 443 estão abertas?                   |
| "Servidor de e-mail não permitido"                       | Inclua o servidor em `MAIL_ALLOWED_HOSTS` e rode `docker compose up -d`               |
| "Muitos pedidos"                                         | Aumente `RATE_LIMIT_PER_MINUTE` se a equipe for grande e estiver atrás de um único IP |
| O app abre, mas diz que as funções não estão disponíveis | O navegador está falando com o servidor certo? Teste `/api/health`                    |

## Próximas peças (já previstas)

| Release | O que entra no servidor                                                        |
| ------- | ------------------------------------------------------------------------------ |
| R1      | PostgreSQL, IMAP IDLE e Redis opcional (feitos na 0.20); GlitchTip             |
| R2      | Backup diário testado, atualização com volta, relatórios agendados             |
| R3      | 2 réplicas do app, métricas e alertas, logs para SIEM, instalação sem internet |
| R4      | SSO e SCIM, várias empresas por servidor, Kubernetes com Helm                  |

Detalhes no [ROADMAP.md](../ROADMAP.md).
