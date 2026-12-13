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
COPY apps/web/package.json apps/web/package.json
RUN pnpm install --frozen-lockfile

# ---- build: compile packages/shared then the Vite production bundle ----
FROM deps AS build
COPY packages/shared packages/shared
COPY apps/web apps/web
ARG VITE_API_BASE_URL=http://localhost:3080/api/v1
ARG VITE_ARCATV_SOURCE_URL=
ARG VITE_ARCATV_CONTACT_URL=
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
ENV VITE_ARCATV_SOURCE_URL=${VITE_ARCATV_SOURCE_URL}
ENV VITE_ARCATV_CONTACT_URL=${VITE_ARCATV_CONTACT_URL}
RUN pnpm --filter @arcatv/shared build
RUN pnpm --filter @arcatv/web build

# ---- runtime: static file server, minimal, non-root image ----
FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN npm install --global serve@14 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack

COPY --from=build /repo/apps/web/dist ./dist

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/ || exit 1

CMD ["serve", "-s", "dist", "-l", "3000"]
