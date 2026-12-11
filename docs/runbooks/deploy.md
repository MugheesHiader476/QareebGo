# Deploy a release (VPS + Cloudflare Tunnel)

Images are built and scanned by CI on every push to `main` and pushed to GitHub Container Registry
as `ghcr.io/mugheeshiader476/qareebgo-{api,admin,web,backup}:<git sha>` and `:main` (D-078). Each image is
Trivy-scanned first; a fixable HIGH/CRITICAL vulnerability stops the push. Migrations run from the API image
(the `migrate` service in the compose file).

## First time on a new server

1. `ssh` in (key only). Install Docker and the compose plugin.
2. `mkdir -p /opt/qareebgo && cd /opt/qareebgo` and copy from the repo `infra/prod/`:
   `docker-compose.prod.yml`, `Caddyfile`, `tunnel.yml.example` → `tunnel.yml`, `*.env.example` → `*.env`.
3. Fill `api.env`, `admin.env`, `backup.env`, `tunnel.yml`; put the tunnel credentials in
   `tunnel-credentials.json`. `chmod 600 *.env tunnel-credentials.json`.
4. Log in to the registry: `docker login ghcr.io` (a read-only package token).
5. Create the tables once: `RELEASE=<sha> docker compose -f docker-compose.prod.yml --profile release run --rm migrate`,
   then the seed (`pnpm --filter @qareebgo/api db:seed` from a trusted machine with `DATABASE_URL`).

## Every release

```sh
cd /opt/qareebgo
export RELEASE=<git sha from CI>          # the same image digest that passed CI/staging
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml --profile release run --rm migrate   # expand-only migrations
docker compose -f docker-compose.prod.yml up -d --remove-orphans
curl -fsS https://api.<domain>/health/ready     # {"status":"ok",...}
```

**Zero-downtime:** migrations are backward compatible (expand → deploy → contract later), so old
and new containers can run side by side. `api-lb` (Caddy, `infra/prod/Caddyfile`) sends traffic only to
a container whose `/health/ready` answers, so update one at a time:
`docker compose -f docker-compose.prod.yml up -d --no-deps api-1`, wait until `docker compose ps` shows it healthy, then the same
for `api-2`. Check: `docker compose -f docker-compose.prod.yml logs --tail=50 api-lb` shows no "no upstreams available".
After changing the Caddyfile: `docker compose -f docker-compose.prod.yml restart api-lb`.

## Roll back

`export RELEASE=<previous sha>` and run the `up -d` line again. Never roll back a migration that
already ran — fix forward with a new migration.

## Mobile app

`eas build --profile production` (API URL must be `https://` and `EXPO_PUBLIC_MAP_TILE_URL` a real tile service — the build refuses otherwise). The app version is `version` in `apps/mobile/app.json` (1.0.0); the Android build number is kept by EAS and goes up by itself on every preview/production build →
Play Console internal testing → closed testing → staged rollout 10 % → 50 % → 100 %.
JS-only fixes: `eas update --channel production`. Keep the API compatible with the previous app
version for 30 days; raise `app.minVersion` only for breaking or security fixes.
