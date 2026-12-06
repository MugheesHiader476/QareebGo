# Next.js apps (task 6.3): the staff panel (APP=admin, port 3100) and the public legal pages
# (APP=web, port 3000). Uses Next's standalone output — no node_modules install at runtime.
#   docker build -f infra/docker/next.Dockerfile --build-arg APP=admin -t qareebgo-admin .
# syntax=docker/dockerfile:1.7

FROM node:24-bookworm-slim AS build
ARG APP=admin
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter "@qareebgo/${APP}..."
RUN pnpm turbo run build --filter=@qareebgo/${APP}...
RUN mkdir -p /out && cp -r apps/${APP}/.next/standalone/. /out/ \
	&& mkdir -p /out/apps/${APP}/.next && cp -r apps/${APP}/.next/static /out/apps/${APP}/.next/static \
	&& if [ -d apps/${APP}/public ]; then cp -r apps/${APP}/public /out/apps/${APP}/public; fi

FROM node:24-bookworm-slim AS runtime
ARG APP=admin
ARG PORT=3100
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=${PORT} APP_DIR=apps/${APP}
# Only `node` is needed at runtime: drop npm/corepack and their bundled packages.
# Apply Debian security updates at build time: the base image can lag behind fixed CVEs.
RUN apt-get update && apt-get -y upgrade && rm -rf /var/lib/apt/lists/* \
	&& rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE ${PORT}
CMD ["sh", "-c", "exec node ${APP_DIR}/server.js"]
