# 14 — Infrastructure, Load Balancing & Scaling

## 1. Capacity reality check

A district of ~2 million people at a good launch might reach 20,000 buyers, 300 shops,
100 riders and 1,000 orders/day, with an evening peak ≈ 3× average:

| Load                         | Estimate at peak               |
| ---------------------------- | ------------------------------ |
| Orders placed                | ~0.1 / s                       |
| API reads (browsing, search) | ~50 req/s                      |
| Rider location writes        | 100 riders × 1 / 10 s = 10 / s |
| Concurrent sockets           | ~3,000                         |

That fits easily on the smallest production setup. So in R1, load balancing is mainly
for **reliability** (no single point of failure, zero-downtime deploys) — the design below
is stateless so it can scale horizontally when more districts go live without rewrites.

## 2. Hosting choice

Default: **AWS, Middle East (UAE) region `me-central-1`** — low latency from Pakistan, all managed
services available. Before committing, measure latency from the launch district (on Jazz/Zong 4G)
to UAE, Bahrain and Mumbai regions and pick the lowest (decisions log D-012).
Budget alternative for a pilot: 2 VPS nodes running Docker Compose behind a managed load balancer

- managed Postgres and Redis from the same provider. The application is identical either way
  (12-factor, containers, env config).

Cloudflare sits in front of everything (DNS, TLS, WAF, DDoS, CDN, rate limits). Cloudflare R2 for files.

## 3. Production topology (Stage 1)

```mermaid
flowchart TB
    U[Apps & browsers] --> CF[Cloudflare<br/>WAF · rate limit · CDN · TLS]
    CF -->|api.domain| ALB[Application Load Balancer<br/>HTTPS + WebSocket<br/>health: /health/ready]
    CF -->|admin.domain| ADM[Admin Next.js<br/>container ×2]
    CF -->|domain| WEB[Web Next.js<br/>container or static]
    CF -->|img.domain| R2[(R2 public bucket)]
    ALB --> A1[API task] & A2[API task] & A3[API task …autoscale 2–6]
    subgraph Private subnets
        A1 & A2 & A3 --> PX[RDS Proxy / PgBouncer]
        PX --> PGP[(Postgres primary<br/>Multi-AZ)]
        PGP -.replication.-> PGR[(Read replica)]
        A1 & A2 & A3 --> RDS[(Redis primary + replica)]
        W1[Worker tasks ×2+<br/>autoscale on queue depth] --> PX & RDS
        OR[Outbox relay<br/>inside worker, leader-locked] --> PGP
    end
    A1 & W1 --> R2P[(R2 private bucket)]
    W1 --> EXT[FCM · SMS · LLM]
```

### Load balancing rules

| Layer      | Configuration                                                                                                                                                                                                                                                                    |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cloudflare | Proxy on; WAF managed rules; rate-limit rules for `/v1/auth/*` (per IP) and `/v1/search/*`; cache `GET /v1/categories` & images; origin locked to Cloudflare IPs (security group)                                                                                                |
| ALB        | Algorithm: least outstanding requests. Health check `/health/ready` every 10 s, 2 failures = unhealthy. Idle timeout 120 s (websockets). Deregistration delay 30 s. **No sticky sessions** (Socket.IO websocket-only transport + Redis adapter)                                  |
| API tasks  | Stateless; `TRUST_PROXY_HOPS=2` (Cloudflare + ALB) so the per-IP rate limits see the real client address (D-042); min 2 in different AZs; autoscale on CPU > 60 % or p95 latency; graceful shutdown: stop accepting → finish in-flight (≤ 25 s) → close sockets with `reconnect` |
| Workers    | Separate service; autoscale on BullMQ waiting jobs; queues with own concurrency (`notifications` 20, `sms` 5, `dispatch` 10, `images` 2, `ledger` 1 per account key)                                                                                                             |
| Database   | Connection pooling via RDS Proxy/PgBouncer (transaction mode); read-heavy endpoints (home, categories, product lists, reports) use the replica via Prisma read-replica extension; writes & anything right after a write use primary                                              |
| Redis      | Cache, rate limits, OTP, BullMQ, socket adapter, rider GEO. Use separate logical DBs or key prefixes; `maxmemory-policy noeviction` for the queue instance (separate instance at Stage 2)                                                                                        |

## 4. Caching strategy

| Data                   | Where                          | TTL / invalidation                       |
| ---------------------- | ------------------------------ | ---------------------------------------- |
| Category tree          | Redis + HTTP ETag + Cloudflare | Invalidate on admin change (version key) |
| Home feed per district | Redis                          | 60 s                                     |
| Product detail         | Redis                          | 30 s; purge on product update            |
| Search suggest         | Redis                          | 60 s per (q, district)                   |
| Images                 | Cloudflare CDN                 | immutable keys (content hash) → 1 year   |
| Mobile                 | TanStack Query persisted       | stale-while-revalidate                   |

## 5. Durability of timers & events

Redis is **not** a source of truth. If Redis is lost:

- Outbox rows not yet published are re-published by the relay.
- A `timers.reconcile` job (on worker start and every 5 min) scans orders/deliveries in timed states and re-creates missing delayed jobs (shop timeout, dispatch waves, completion).
- Rider GEO index repopulates from the next location pings (≤ 30 s).
- All BullMQ jobs are idempotent (dedupe by job id = `event:entity:version`).

## 6. Scaling stages

| Stage            | Trigger                              | Changes                                                                                                                                                                                                               |
| ---------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 Pilot          | first shops & riders                 | 2 API + 1 worker, single-AZ DB with PITR, single Redis, no replica                                                                                                                                                    |
| 1 District live  | > 200 orders/day or paying customers | Multi-AZ DB, read replica, Redis replica, autoscaling, RDS Proxy, on-call alerts                                                                                                                                      |
| 2 Multi-district | > 5 districts or > 10k orders/day    | Split **realtime + dispatch** into its own service; Meilisearch for search; self-hosted OSRM; partition `orders`/`order_events` by month; separate Redis for queues; consider Kubernetes (EKS) if service count grows |
| 3 Province scale | > 100k orders/day                    | Shard by district group or move to Postgres-compatible distributed DB (Citus/Aurora Limitless) — revisit with real data                                                                                               |

## 7. Environments & delivery pipeline

**Local:** `infra/docker/docker-compose.dev.yml` → PostGIS, Redis, RustFS (S3 API), Mailpit — see `infra/README.md`. `pnpm dev` runs api (watch), worker, admin, web, and Expo dev server.

**CI (GitHub Actions) on every PR:** install (pnpm cache) → lint → typecheck → unit tests →
integration tests (Testcontainers) → build → OpenAPI diff check (breaking change = fail unless `/v2`) →
`pnpm audit --prod` → Docker build + image scan.

**CD:**

- `main` → staging automatically: build image → push registry → run `prisma migrate deploy` as one-off task → rolling deploy (min healthy 100 %, max 200 %) → smoke tests → auto-rollback on failed health checks.
- Production: manual approval of the same image digest (promote, don't rebuild).
- Mobile: EAS Build (`production` profile) → Play Console **internal testing** → closed testing (shop & rider pilot group) → production **staged rollout** 10 % → 50 % → 100 %. JS-only fixes via **EAS Update** to channel `production` with a runtime-version policy; native changes require a new build. API keeps supporting the previous app version for ≥ 30 days; `minVersion` forces update only for breaking/security fixes.

## 8. Observability

| Signal   | Tool                                            | Alerts                                                                                                                                             |
| -------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Errors   | Sentry (api, worker, mobile, admin)             | new issue spike                                                                                                                                    |
| Logs     | pino JSON → Loki/Better Stack, 30-day retention | —                                                                                                                                                  |
| Metrics  | OpenTelemetry → Prometheus/Grafana              | API 5xx > 1 %, p95 > 800 ms, queue waiting > 500 or oldest job > 2 min, outbox lag > 30 s, DB CPU > 70 %, connections > 80 %                       |
| Business | Grafana / admin dashboard                       | orders auto-cancelled > 10 %/h, median time-to-rider > 10 min, 0 riders online during service hours, OTP SMS failure > 5 %, reconciliation failure |
| Uptime   | external checker on `/health/live` and web      | down 2 min                                                                                                                                         |

## 9. Backup & disaster recovery

- RPO ≤ 5 min (PITR), RTO ≤ 2 h (Stage 1).
- Daily snapshots 14 days, weekly logical dump to a **different provider** (encrypted), R2 bucket versioning for KYC/proofs.
- Runbook `docs/runbooks/restore-db.md` (written in roadmap task 6.x) and a quarterly restore drill to staging.

## 10. Rough monthly cost (estimate only — get real quotes)

| Item                                                         |                                                                      Stage 0 |            Stage 1 |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------: | -----------------: |
| Compute (API, worker, admin)                                 |                                                                          low |             medium |
| Managed Postgres                                             |                                                               small instance | Multi-AZ + replica |
| Managed Redis                                                |                                                                        small |    small + replica |
| Load balancer                                                |                                                                            1 |                  1 |
| Cloudflare                                                   |                                                                free/pro plan |                pro |
| R2 storage                                                   |                                                                     a few GB |         tens of GB |
| SMS                                                          | **often the largest variable cost** — OTPs + fallbacks; negotiate bulk rates |                    |
| Maps                                                         |                      display SDK + deep links (check current Google pricing) |                    |
| LLM                                                          |                                 small (cached; fallback only) with daily cap |                    |
| Prefer the pilot setup until order volume justifies Stage 1. |
