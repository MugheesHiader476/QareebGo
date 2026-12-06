# QareebGo API + worker image (task 6.3). One image, two commands:
#   API:     node dist/src/main.js       Worker: node dist/src/worker.js
#   Release migrations (same image): node_modules/.bin/prisma migrate deploy
# Build from the monorepo root:  docker build -f infra/docker/api.Dockerfile -t qareebgo-api .
# syntax=docker/dockerfile:1.7

FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
# npm is never used (pnpm comes from corepack); removing it also removes its bundled, often-outdated packages.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
	&& corepack enable && apt-get update && apt-get install -y --no-install-recommends ca-certificates \
	&& rm -rf /var/lib/apt/lists/*
WORKDIR /repo

# ── build: whole workspace install, build shared → api ──
FROM base AS build
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter "@qareebgo/api..."
# prisma.config needs a DATABASE_URL to generate the client; nothing connects at build time.
RUN pnpm --filter @qareebgo/shared build \
	&& DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build pnpm --filter @qareebgo/api build \
	&& pnpm deploy --filter @qareebgo/api --prod --legacy /out \
	&& cp -r apps/api/dist /out/dist \
	&& cp -r apps/api/prisma /out/prisma \
	&& cp apps/api/prisma.config.ts /out/prisma.config.ts

# ── runtime: production dependencies only, non-root ──
FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
# Apply Debian security updates at build time: the base image can lag behind fixed CVEs.
RUN apt-get update && apt-get -y upgrade && apt-get install -y --no-install-recommends ca-certificates tini \
	&& rm -rf /var/lib/apt/lists/* \
	&& rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --retries=3 \
	CMD node -e "fetch('http://127.0.0.1:4000/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/src/main.js"]
