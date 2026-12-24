# syntax=docker/dockerfile:1
#
# Production image. Node major version is pinned here and in .nvmrc,
# .node-version and package.json "engines" — keep them in sync.

ARG NODE_VERSION=26

FROM node:${NODE_VERSION}-alpine AS base
RUN apk add --no-cache openssl libc6-compat
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# --- Install dependencies -----------------------------------------------------
FROM base AS deps
COPY package.json package-lock.json .npmrc ./
# Workspace manifests must be present so npm ci installs their dependencies too
COPY apps/license-api/package.json ./apps/license-api/package.json
COPY packages/desktop-sdk/package.json ./packages/desktop-sdk/package.json
COPY packages/license-tokens/package.json ./packages/license-tokens/package.json
COPY packages/server-sdk/package.json ./packages/server-sdk/package.json
COPY prisma ./prisma
# BuildKit cache keeps downloaded packages between builds, so unchanged lockfiles install fast
RUN --mount=type=cache,target=/root/.npm npm ci --prefer-offline --no-audit --no-fund

# --- Build --------------------------------------------------------------------
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV BUILD_STANDALONE=true
# NEXT_PUBLIC_* values are inlined into the client bundle at build time.
ARG NEXT_PUBLIC_APP_URL
ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}
# Persist Next's webpack cache across builds when the builder keeps its cache
RUN --mount=type=cache,target=/app/.next/cache npm run build \
  && node -p "require('prisma/package.json').version" > /tmp/prisma-version

# --- Runtime ------------------------------------------------------------------
FROM base AS runner
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    NODE_OPTIONS=--max-old-space-size=768

# Prisma CLI (same version as the app) for `prisma migrate deploy` at startup
COPY --from=builder /tmp/prisma-version /tmp/prisma-version
RUN --mount=type=cache,target=/root/.npm npm install -g --no-audit --no-fund "prisma@$(cat /tmp/prisma-version)"

RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/prisma ./prisma
COPY --chown=nextjs:nodejs docker/entrypoint.sh ./entrypoint.sh

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" > /dev/null || exit 1

ENTRYPOINT ["./entrypoint.sh"]
