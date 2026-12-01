FROM node:20-alpine AS builder

WORKDIR /app

ARG VITE_API_URL=/api
ENV VITE_API_URL=${VITE_API_URL}

RUN apk add --no-cache openssl \
  && corepack enable \
  && corepack prepare pnpm@9.15.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY packages/tsconfig/package.json ./packages/tsconfig/package.json
COPY packages/shared-domain/package.json ./packages/shared-domain/package.json
COPY packages/database/package.json ./packages/database/package.json
COPY packages/database/prisma/schema.prisma ./packages/database/prisma/schema.prisma
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN pnpm install --frozen-lockfile

COPY packages/tsconfig ./packages/tsconfig
COPY packages/shared-domain ./packages/shared-domain
COPY packages/database ./packages/database
COPY apps/api ./apps/api
COPY apps/web ./apps/web

RUN pnpm --filter @aar/database db:generate \
  && pnpm --filter @aar/api... build \
  && pnpm --filter @aar-logistics/web build

FROM node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production

RUN apk add --no-cache openssl \
  && corepack enable \
  && corepack prepare pnpm@9.15.0 --activate

COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=builder --chown=node:node /app/node_modules ./node_modules

COPY --from=builder --chown=node:node /app/packages/shared-domain/package.json ./packages/shared-domain/package.json
COPY --from=builder --chown=node:node /app/packages/shared-domain/dist ./packages/shared-domain/dist
COPY --from=builder --chown=node:node /app/packages/shared-domain/node_modules ./packages/shared-domain/node_modules

COPY --from=builder --chown=node:node /app/packages/database/package.json ./packages/database/package.json
COPY --from=builder --chown=node:node /app/packages/database/dist ./packages/database/dist
COPY --from=builder --chown=node:node /app/packages/database/prisma ./packages/database/prisma
COPY --from=builder --chown=node:node /app/packages/database/node_modules ./packages/database/node_modules

COPY --from=builder --chown=node:node /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --from=builder --chown=node:node /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder --chown=node:node /app/apps/web/dist ./apps/web/dist

USER node

EXPOSE 3000

CMD ["sh", "-c", "pnpm --filter @aar/database db:deploy && node apps/api/dist/main.js"]
