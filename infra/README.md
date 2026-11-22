# infra

## Local development services (`infra/docker`)

Needs Docker Desktop running. From the monorepo root:

```bash
pnpm infra:up       # start everything and create storage buckets
pnpm infra:check    # prove each service works (PASS/FAIL list)
pnpm infra:down     # stop (data kept)
pnpm infra:reset    # stop and DELETE all local data
pnpm infra:logs     # follow logs
```

| Service                     | What it is for                                                                | Address on your computer                            | Login (dev only)                   |
| --------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------- |
| PostgreSQL 17 + PostGIS 3.7 | Main database (`qareebgo`) and test database (`qareebgo_test`)                | `127.0.0.1:54320`                                   | `qareebgo` / `qareebgo_dev`        |
| Redis 7.4                   | Login codes, cache, job queues, live rider locations                          | `127.0.0.1:63790`                                   | —                                  |
| RustFS (S3 API)             | Product images (`qareebgo-public`) and CNIC/proof photos (`qareebgo-private`) | API `127.0.0.1:9000`, console http://127.0.0.1:9001 | `qareebgo` / `qareebgo_dev_secret` |
| Mailpit                     | Catches emails sent during development                                        | http://127.0.0.1:8025                               | —                                  |

Port 54320 (not 5432) is used so it never clashes with a Postgres already installed on the machine.
Change any port by copying `docker/.env.example` to `docker/.env`.

Production does **not** use these containers: it uses managed PostgreSQL, managed Redis and
Cloudflare R2 (see `docs/plan/14-infrastructure-and-scaling.md`). RustFS replaces MinIO locally
because MinIO stopped publishing Docker images; both speak the same S3 API as R2.

Each app's settings are listed in its `.env.example` (`apps/api`, `apps/admin`, `apps/mobile`).

## Production (`infra/prod`) and images (D-078)

- `infra/docker/api.Dockerfile` — API + worker (+ migrations: `node_modules/.bin/prisma migrate deploy`).
- `infra/docker/next.Dockerfile` — `--build-arg APP=admin` (port 3100) or `APP=web --build-arg PORT=3000`.
- `infra/docker/backup.Dockerfile` — nightly `pg_dump` → age → rclone (`infra/prod/backup.sh`).
- `infra/prod/docker-compose.prod.yml` — the VPS stack behind a Cloudflare Tunnel. How to deploy:
  `docs/runbooks/deploy.md`; everything to buy/set up first: `docs/runbooks/launch-checklist.md`.
- Images contain no npm/corepack and run as non-root; CI scans them with Trivy before pushing to GHCR.

## Load tests (`infra/k6`)

```sh
docker run --rm -i -e API=http://<LAN-IP>:4000/v1 grafana/k6:0.57.0 run - < infra/k6/browse.js
```

Target (15 §1): browse p95 < 800 ms at 100 req/s, errors < 1 %. Measured locally (2026-11): p95 38 ms, 0 %.
Run it against staging before launch — never against production.
