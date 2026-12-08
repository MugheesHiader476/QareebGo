# 02 — System Architecture

## 1. Big picture

```mermaid
flowchart LR
    subgraph Clients
        M[Android app<br/>Expo React Native<br/>Buyer / Shop / Rider modes]
        A[Admin panel<br/>Next.js]
        W[Legal pages site<br/>privacy · terms · delete account<br/>required by Google Play]
    end

    CF[Cloudflare<br/>DNS · CDN · WAF · rate limits]

    subgraph Backend [Backend - stateless containers]
        LB[Load balancer]
        API1[API instance 1<br/>NestJS REST + Socket.IO]
        API2[API instance N]
        WK[Worker instances<br/>BullMQ jobs]
    end

    PG[(PostgreSQL + PostGIS<br/>primary + read replica)]
    RD[(Redis<br/>cache · queues · rate limits · geo · socket adapter)]
    S3[(Object storage R2/S3<br/>public: product images<br/>private: KYC docs)]

    FCM[Firebase Cloud Messaging]
    MAPS[Maps: Google Maps app deep links<br/>+ map SDK]
    LLM[LLM API<br/>category suggestion]

    M & A & W --> CF --> LB --> API1 & API2
    API1 & API2 --> PG & RD & S3
    WK --> PG & RD & S3
    WK --> FCM & LLM
    M -. direct signed upload .-> S3
```

### Components

| Component                                     | Responsibility                                                                                                                                                                                                                                                                                           |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Mobile app** (`apps/mobile`)                | One Play Store app. After login the user enters a _mode_: Buyer (default), My Shop, Rider. Each mode is a separate navigation stack.                                                                                                                                                                     |
| **Admin panel** (`apps/admin`)                | Staff-only tool used on a computer (never seen by customers): KYC review, orders, disputes, finance. Separate subdomain, separate auth, behind Cloudflare Access.                                                                                                                                        |
| **Legal pages site** (`apps/web`)             | **Not a product.** Only the public pages Google Play requires: privacy policy, terms, account deletion, and a "Get it on Google Play" page. Until the app's buyer screens exist (task 3.2) it still holds the old demo pages as the app's design reference; task 6.4 replaces them with the legal pages. |
| **API** (`apps/api`)                          | NestJS modular monolith. REST for commands/queries, Socket.IO for live updates. Stateless — any instance can serve any request.                                                                                                                                                                          |
| **Workers** (`apps/api`, `worker` entrypoint) | Same codebase, separate process. Runs queues: notifications, dispatch waves, timeouts, image processing, ledger posting, reports.                                                                                                                                                                        |
| **PostgreSQL + PostGIS**                      | System of record. Geo queries for nearby shops/riders.                                                                                                                                                                                                                                                   |
| **Redis**                                     | Rate limiting (login tries), caching, BullMQ queues, rider live location (GEO), Socket.IO adapter. Nothing in Redis is the only copy of money/order data.                                                                                                                                                |
| **Object storage**                            | Product images (public via CDN), KYC documents and proof photos (private, short-lived signed URLs).                                                                                                                                                                                                      |

## 2. Why a modular monolith (not microservices)

One district, a small team, and strong consistency needs (orders + money)
favour one deployable API with strict internal module boundaries. Modules talk
through service interfaces and domain events, never through each other's tables.
Any module can later be extracted (dispatch and notifications are the likely first).

### API modules (`apps/api/src/modules/*`)

| Module          | Owns tables                                                                       | Notes                            |
| --------------- | --------------------------------------------------------------------------------- | -------------------------------- |
| `auth`          | users, sessions, devices, admin_users                                             | Passwords, JWT, refresh rotation |
| `identity`      | verification_requests, verification_documents                                     | KYC for shops and riders         |
| `geo`           | districts, service_areas, addresses                                               | PostGIS helpers                  |
| `catalog`       | categories, category_keywords, master_products                                    | Category tree, suggestion        |
| `shops`         | shops, shop_hours, payout_accounts                                                |                                  |
| `products`      | products, product_images                                                          | Moderation status                |
| `search`        | (reads products/categories)                                                       | FTS + trigram                    |
| `orders`        | orders, order_items, order_events                                                 | Order state machine              |
| `delivery`      | deliveries, delivery_offers, rider_profiles, location_pings, proof_photos         | Dispatch & tracking              |
| `payments`      | payments, cash_deposits, payouts                                                  | COD now, wallets later           |
| `ledger`        | ledger_accounts, ledger_transactions, ledger_entries, commission_rules, fee_rules | Double-entry                     |
| `notifications` | notifications, push_tokens (devices)                                              | Push/in-app (no SMS, D-089)      |
| `reviews`       | reviews                                                                           |                                  |
| `support`       | tickets, ticket_messages                                                          | Disputes                         |
| `admin`         | audit_logs, app_settings                                                          | Admin-only endpoints             |
| `files`         | files                                                                             | Signed upload/download URLs      |

Cross-module rule: module A may call module B's **exported service** or listen to
B's **events** (`order.confirmed`, `delivery.delivered`, ...). Never import
another module's repository or query its tables directly.

## 3. Monorepo layout

```
qareebgo/                      ← its own git repository (see roadmap task 0.1)
├── apps/
│   ├── mobile/                Expo app (Android first)
│   ├── admin/                 Next.js admin panel (Preline UI)
│   ├── web/                   Existing Next.js site, moved here
│   └── api/                   NestJS API + worker entrypoint
├── packages/
│   ├── shared/                Zod schemas, enums, state machines, money utils, i18n keys
│   ├── api-client/            Generated typed client + TanStack Query hooks (from OpenAPI)
│   ├── config/                eslint, tsconfig, prettier presets
│   ├── category-seed/         Category tree + keyword dictionary (JSON) + seed script
│   ├── design-tokens/         Colours, fonts, radii, spacing → NativeWind (mobile) + Tailwind v4 (admin)
│   └── brand/                 Logo SVGs, app/store icons, export scripts
├── infra/
│   ├── docker/                Dockerfiles, docker-compose.dev.yml
│   ├── terraform/             (stage 2) cloud resources
│   └── k6/                    load tests
├── docs/plan/                 THIS PLAN
├── CLAUDE.md
├── .claude/skills/qareebgo-build/
├── pnpm-workspace.yaml
└── turbo.json
```

## 4. Key runtime flows

### 4.1 Order placement (consistency)

1. App calls `POST /checkout/quote` → server re-prices basket from DB, computes delivery fee and size class. Returns a `quoteId` (stored in Redis 10 min).
2. App calls `POST /orders` with `quoteId` and header `Idempotency-Key`.
3. API in **one DB transaction**: lock product rows (`SELECT ... FOR UPDATE` on tracked stock), create `orders`, `order_items` (with commission snapshot), `order_events`, decrement stock, insert an **outbox** row `order.placed`.
4. Outbox relay (worker) publishes the event to BullMQ → notification jobs, shop-timeout job.

The **transactional outbox** guarantees "order saved ⇔ event published" without
distributed transactions.

### 4.2 Dispatch (rider matching)

Shop requests rider → `delivery` module creates `deliveries` row (`SEARCHING`) →
dispatch worker runs **waves**: find eligible riders with PostGIS/Redis GEO, send
offers, wait TTL, expand radius. First `POST /deliveries/:id/accept` wins using a
conditional UPDATE. Full algorithm in [08](08-orders-and-delivery.md).

### 4.3 Live tracking

Rider app → `POST /rider/location` (batched every 10–15 s during an active job,
or via socket) → Redis GEO (latest) + sampled insert to `location_pings` →
Socket.IO room `order:{id}` → buyer & shop apps.

### 4.4 Real-time channel

Socket.IO, websocket transport only (no long-polling ⇒ no sticky sessions needed).
Redis adapter fans out events across API instances. Mobile apps must also work
**without** the socket: every screen refreshes via REST on focus/pull, and push
notifications carry the critical signals.

## 5. Environments

| Env          | Purpose                                                                            | Data                      |
| ------------ | ---------------------------------------------------------------------------------- | ------------------------- |
| `local`      | docker-compose: Postgres+PostGIS, Redis, RustFS (S3), Mailpit; push = console stub | Seed data                 |
| `staging`    | Mirrors prod at small size; Play **internal testing** track points here            | Synthetic + test accounts |
| `production` | Live                                                                               | Real                      |

Config only via environment variables validated at boot with Zod (`apps/api/src/config`).
Secrets never in git; `.env.example` documents every variable.
