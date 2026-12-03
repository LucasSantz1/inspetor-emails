# syntax=docker/dockerfile:1
# Imagem do Inspetor de E-mails para o servidor próprio.
# Build:  docker build -t inspetor-emails .
# Rodar:  docker compose up -d   (veja docs/servidor-proprio.md)

ARG NODE_VERSION=22
# Recomendado em produção: fixar as imagens pelo digest (node:22-alpine@sha256:…).
# O Dependabot (docker) abre pull requests quando sai uma imagem nova.

# 1) Dependências completas, para gerar o site e compilar o servidor
FROM node:${NODE_VERSION}-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: nenhum pacote roda código na instalação (cadeia de suprimentos).
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
# Endereço do código-fonte mostrado no app (AGPL-3.0, seção 13). Ex.: https://github.com/sua-org/inspetor-emails
ARG VITE_SOURCE_URL=""
ENV VITE_SOURCE_URL=${VITE_SOURCE_URL}
RUN npm run build && npm run build:server

# 2) Só as dependências de produção
FROM node:${NODE_VERSION}-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force

# 3) Imagem final: sem código-fonte, sem ferramentas de build, usuário sem privilégios
FROM node:${NODE_VERSION}-alpine
ARG APP_VERSION=dev
LABEL org.opencontainers.image.title="Inspetor de E-mails" \
      org.opencontainers.image.description="Cliente de e-mail web com detecção de golpes" \
      org.opencontainers.image.licenses="AGPL-3.0-only" \
      org.opencontainers.image.version="${APP_VERSION}"
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    STATIC_DIR=/app/dist \
    APP_VERSION=${APP_VERSION}
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/dist-server ./dist-server
COPY --chown=node:node package.json ./
# O app roda só com o `node`: npm, npx, corepack e yarn da imagem base saem (menos código e menos
# falhas conhecidas na imagem final, que é o que o Trivy confere). Os pacotes do Alpine (OpenSSL,
# BusyBox) recebem as correções publicadas depois da imagem base.
RUN apk upgrade --no-cache && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
      /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["node", "dist-server/server/standalone.js"]
