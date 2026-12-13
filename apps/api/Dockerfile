# syntax=docker/dockerfile:1
# Build context MUST be the monorepo root (see docker-compose.yml) since this
# image needs packages/shared and the root pnpm workspace files.

ARG NODE_VERSION=24-alpine

FROM node:${NODE_VERSION} AS base
RUN corepack enable
WORKDIR /repo

# ---- deps: install the full workspace (dev+prod) once, cached by lockfile ----
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/api/package.json apps/api/package.json
RUN pnpm install --frozen-lockfile

# ---- build: compile packages/shared then apps/api, generate Prisma client ----
FROM deps AS build
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @arcatv/shared build
RUN pnpm --filter @arcatv/api exec prisma generate
RUN pnpm --filter @arcatv/api build

# ---- prod-deps: production-only node_modules, no devDependencies ----
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/api/package.json apps/api/package.json
RUN pnpm install --frozen-lockfile --prod
# The Prisma client is generated into node_modules/.pnpm — regenerate it here
# too so the production install has the query engine matching this schema.
COPY apps/api/prisma apps/api/prisma
RUN pnpm --filter @arcatv/api exec prisma generate

# ---- runtime: minimal, non-root image ----
FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production
# Prisma's query engine binary is linked against OpenSSL; Alpine doesn't ship
# it by default.
RUN apk add --no-cache openssl && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack
WORKDIR /repo

# `node` (uid 1000 / gid 1000) is built into the official Node image. Own the
# files as that user so `prisma migrate deploy` can write its runtime cache at
# container start (it does not run as root here).
COPY --from=prod-deps --chown=node:node /repo/node_modules /repo/node_modules
COPY --from=prod-deps --chown=node:node /repo/packages/shared/node_modules /repo/packages/shared/node_modules
COPY --from=prod-deps --chown=node:node /repo/apps/api/node_modules /repo/apps/api/node_modules
COPY --from=build --chown=node:node /repo/packages/shared/dist /repo/packages/shared/dist
COPY --from=build --chown=node:node /repo/packages/shared/package.json /repo/packages/shared/package.json
COPY --from=build --chown=node:node /repo/apps/api/dist /repo/apps/api/dist
COPY --from=build --chown=node:node /repo/apps/api/prisma /repo/apps/api/prisma
COPY --from=build --chown=node:node /repo/apps/api/package.json /repo/apps/api/package.json
COPY --chown=node:node apps/api/docker-entrypoint.sh /repo/apps/api/docker-entrypoint.sh
RUN chmod +x /repo/apps/api/docker-entrypoint.sh

WORKDIR /repo/apps/api
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- --no-check-certificate http://127.0.0.1:3000/api/v1/health || exit 1

ENTRYPOINT ["./docker-entrypoint.sh"]
