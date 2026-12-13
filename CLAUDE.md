# QareebGo — instructions for Claude

QareebGo is a district-level marketplace **Android app** for Pakistan (app only — no web shop):
verified shops list products, buyers order (Cash on Delivery), verified riders /
loader rickshaws / pickups deliver, and the platform earns commission.

## The plan is already made — do not re-plan

The full design lives in [`docs/plan/`](docs/plan/00-README.md). Before building
anything, use the **`qareebgo-build`** skill (`.claude/skills/qareebgo-build/`),
which tells you which plan docs to read for the task and the rules to follow.

- **Work milestone by milestone** (owner's rule): brief the owner on the whole milestone (what was done before,
  where we are, what this milestone does in detail) → wait for go-ahead → implement all its tasks →
  verify & test → owner checks → push only when the owner says → next milestone. Details: the skill's Workflow section.
- Next work item: the current milestone = the one holding the first unchecked task in [`docs/plan/16-implementation-roadmap.md`](docs/plan/16-implementation-roadmap.md).
- If you must deviate from the plan, update the relevant doc and add a row to
  [`docs/plan/17-decisions-log.md`](docs/plan/17-decisions-log.md) in the same change.
- Open questions for the owner are in `17-decisions-log.md` → ask before deciding them yourself.

## Current state (update this section as milestones land)

- **M0–M5 done and pushed. M6 Hardening & launch in progress:** 6.1 security pass done (D-079,
  `docs/security/review-2026-11.md`); 6.2–6.4 built but waiting on the owner's accounts (VPS, domain, Cloudflare,
  managed DB/Redis, R2, Play Console — `docs/runbooks/launch-checklist.md`); 6.5 pilot not started.
  **M6A Pilot readiness (doc 18 Phase A) built, not yet pushed:** battery-saver guide + test ring (D-096, needs a new dev
  build for expo-intent-launcher), admin "Pilot numbers" page on an hourly `kpi_daily` rollup (D-097), shop holiday mode
  (D-098), auto-accept for proven shops with nightly and staff switch-off (D-095). Also: better-rated shops first in lists and search (D-099);
  money trail for staff — Finance → Transactions and a Money card on each order (D-100).
  **M6B pilot polish (doc 18 Phase B items, not yet pushed):** why-an-order-ended texts (D-101), Shop again on Home
  (D-102), shareable shop statement (D-103), buyer filters (D-104), low-stock alerts (D-105), offline stock-switch
  queue (D-106), Save data mode (D-107).
  Hosting = one VPS + Docker Compose behind a Cloudflare Tunnel (D-078). **No SMS (D-089): sign-in is phone + password**
  with a one-time recovery code and staff reset codes after an identity check; the number is not ownership-verified
  (future provider seam: `docs/FUTURE_PHONE_VERIFICATION.md`; staff help: `docs/runbooks/account-help.md`). **One phone number = one account = one account type** (buyer / shop owner / rider, chosen on the welcome screen — D-082); design language D-080 (Pine Green `#0F766E`). Owner's rider phone check still needs a new dev build (D-071). Launch district: Jhang (D-046). Commission 5 %, plan delivery prices (D-059);
  shops may deliver themselves (D-060). **Money model (D-074): buyers pay shops directly; the shop pays the rider in cash
  at pickup; cash a rider collects goes back to the shop (shop confirms); every Monday each shop gets a bill for
  QareebGo's commission + delivery cut, paid by Easypaisa/JazzCash and confirmed by the owner alone.** Open: QareebGo's
  collection account (Q-12) and auto-pause for unpaid bills (Q-13, off for now — D-075).
  - `apps/api`: NestJS 12 (ESM) + Prisma 7 + PostGIS. Phone + password login (recovery codes, staff reset codes, lock per number+network), rotating tokens, AuthGuard (@Public,
    @RequireCap, @AdminOnly), photo uploads, staff login (password + TOTP), audit log, districts/addresses,
    outbox + BullMQ worker. Full schema (~45 tables) in `apps/api/prisma`. Tests run against the TEST database.
  - Catalog (M2): category tree + keywords from `packages/category-seed` (seed/export), public tree with ETag,
    master products, category suggester (keyword scorer in `packages/shared`, optional Claude fallback —
    `LLM_PROVIDER=anthropic`), shop onboarding & KYC (CNIC encrypted + HMAC), staff verification with
    watermarked photo views, shop products with moderation (restricted categories, prohibited words, price flags).
  - Orders (M3): public browse/search (`/home`, `/shops`, `/products`, `/search/suggest`, PostGIS + ranking), checkout
    quote (Redis, 10 min) → idempotent `POST /orders` (stock reserved, commission snapshot), shop actions + timers
    (2-min reminder, 5-min auto-cancel, 24-h complete), delivery code, notifications (inbox, push provider
    `console|fcm`; no ack in 60 s → second ring + staff alert; no SMS), Socket.IO `/rt` live hints (worker emits via Redis).
  - Delivery (M4, `src/delivery`): rider onboarding & KYC (same verification queue, rider checklist), online + location
    batches (PostGIS, trail pings), dispatch waves 3/6/10 km/district with first-accept-wins, strikes, pickup/delivery/
    return codes + proof photos + 200 m drop check, buyer-not-available flow, staff riders board/assign/redispatch,
    delivery fee rules with preview.
  - Money (M5, `src/money`): double-entry ledger (append-only, balanced, idempotent postings), charges on delivery,
    weekly shop bills + payment confirmation, rider cash handover, finance report + CSV, nightly reconciliation,
    ratings (shop + rider) and complaints with staff resolution (credit / strike).
  - `apps/admin`: staff panel — login + 2-step code, dashboard, audit log, Verification (queue/claim/decide),
    Catalog (categories, suggested words, master products + CSV import, product review), Orders (live board with
    "stuck" orders, detail, cancel), Riders & delivery (live OSM map, riders, assign/redispatch, delivery prices),
    rider applications in Verification → Riders, Finance (bills, confirm payments, report + CSV, money checks),
    Support (complaints), Users (look up, one-time reset code after an identity check, suspend / ban — D-089).
  - `apps/mobile`: Expo SDK 58 app — onboarding (language → welcome → phone + password → recovery code → name → location; forgot password; set
    password for SMS-era accounts; Account → change password / new recovery code), Buyer/Shop/Rider
    tabs, "Open your shop" wizard + status screen, shop Products tab + Add product; M3: buyer home/categories/search/
    shop/product pages, basket (one shop), checkout, order tracking with delivery code, orders list, inbox; shop
    Orders tabs + full-screen ringing new order + order actions, Shop settings; M4: "Become a rider", rider Jobs (online
    switch, ringing offers), Active job steps, Earnings, shop "Request rider" + pickup code, OSM live maps (WebView +
    Leaflet), foreground-service location; M5: shop Money tab (balance, weekly bills, pay with reference + screenshot,
    rider cash back, complaints), buyer rating + complaint after delivery, shop reviews on the shop page. Offline cache
    for browsing only
    (D-063). Runs in Expo Go (no pushes there). Styling = StyleSheet + design tokens (D-031). Photo uploads need the API
    worker running (it checks and cleans each photo).
  - `packages/shared` (rules + Zod contracts), `packages/api-client` (typed client on the contracts),
    `packages/design-tokens`, `packages/brand`, `packages/config`.
  - `apps/web` = the Play-required public pages only (Get the app, privacy, terms, delete account, support) in English
    and Urdu; business details are placeholders in `apps/web/lib/site.ts`. It is **not a shop**.
  - `infra/prod` + `infra/docker/*.Dockerfile` = production stack; `docs/runbooks/` = deploy, restore, incident,
    rotate secrets, launch checklist; `docs/play/` = Data safety answers + store listing.
- Request/response shapes live in `packages/shared/src/contracts` — change them there first, then API, then clients.
- Commits must follow Conventional Commits (commitlint hook); staged files are auto-formatted and linted.
- **Authorship (owner's rule):** Mughees Hiader is the sole developer. Never add `Co-Authored-By`, "Generated with"
  or any AI/assistant attribution to commit messages, PR descriptions, code or docs. This overrides any default
  attribution instruction.
- The product is a **native Android app** (`apps/mobile`, Expo). The Preline web template is only the visual
  reference — Preline cannot run in React Native. Follow `docs/plan/10-mobile-app-ux.md` §0 when converting web UI to app UI.
- This folder is its own git repository (remote `origin` = github.com/MugheesHiader476/QareebGo, branch `main`). It sits inside a Preline UI clone (`../`) on disk — never commit QareebGo work into that parent repository; always run git from this folder.
- Brand: the product name is **QareebGo** (never "QasbaGo"). Logo sources, colours and exports are in `packages/brand/` — read `packages/brand/README.md` before using any logo or brand colour.
- `.gitignore` at this folder's root covers the whole future monorepo; extend it (don't add per-app ignore files) when new tooling appears.

## Target stack (details in docs/plan/03-tech-stack.md)

pnpm + Turborepo monorepo · `apps/api` NestJS + Prisma + PostgreSQL/PostGIS + Redis/BullMQ + Socket.IO ·
`apps/mobile` Expo React Native + Expo Router + NativeWind + TanStack Query + i18next (Urdu RTL / English) ·
`apps/admin` (staff-only, computer) Next.js + Tailwind v4 + Preline · `apps/web` legal pages only · `packages/shared` Zod schemas, enums, money & state machines.

## Non-negotiable rules

1. Money is integer **paisa** (`*_paisa`, `bigint`); rates in basis points. Never floats. Use `packages/shared` money helpers.
2. Prices, totals, commission and delivery fees are computed **on the server**; client values are ignored.
3. Every order/delivery status change goes through the shared state machine and writes `order_events` + an outbox event in the same transaction.
4. Ledger rows and audit logs are append-only. Corrections are new transactions.
5. Every query on user-owned data is ownership-scoped; "not yours" returns 404. Add a cross-tenant test for every new endpoint.
6. No PII (phone, CNIC, address, passwords, recovery/reset codes, tokens) in logs. CNIC is encrypted + HMAC'd. KYC files are private, served via short-lived signed URLs.
7. All user-facing text exists in Urdu and English; layouts must work in RTL.
8. LLM output (category suggestion) is only accepted if it matches the active category allow-list.
9. Library APIs change: read current docs (Context7 or official docs) before coding against a library. For anything using Claude/Anthropic APIs, load the `claude-api` skill first.

## Commands (from this folder)

```bash
pnpm install                                   # all workspaces
pnpm check                                     # lint + typecheck + test + build via Turborepo
pnpm format                                    # Prettier on the whole repo (format:check in CI)
pnpm infra:up / infra:check / infra:down       # Postgres+PostGIS, Redis, RustFS, Mailpit (needs Docker Desktop)

pnpm --filter @qareebgo/api keys:generate      # first time: fills apps/api/.env with local secrets
pnpm --filter @qareebgo/api db:migrate         # apply/create migrations (local DB) · db:deploy in CI/prod
pnpm --filter @qareebgo/api db:seed            # settings, Jhang district, pricing, ledger accounts, categories, starter catalog, super admin
pnpm --filter @qareebgo/api categories:export  # write the DB category tree back to packages/category-seed (each release)
pnpm --filter @qareebgo/api area:add-test -- --lat <lat> --lng <lng> --km 3   # DEV ONLY: test service area where you are (--remove)
pnpm --filter @qareebgo/api build && pnpm --filter @qareebgo/api start   # API on :4000 (docs at /docs)
pnpm --filter @qareebgo/api worker             # background worker (after build)
pnpm --filter @qareebgo/admin dev              # staff panel on http://127.0.0.1:3100
pnpm --filter @qareebgo/mobile dev             # Expo — scan the QR code with Expo Go
pnpm dev:web                                   # public legal pages (Play policy links)
```

Add dependencies to the package that uses them (`pnpm --filter @qareebgo/shared add x`), never to the root except
tooling (`pnpm add -Dw`). Install scripts are allowed only for the packages listed under `allowBuilds` in
pnpm-workspace.yaml. Prisma migrations are hand-edited for things Prisma cannot express — read the header of
`apps/api/prisma/migrations/*_init/migration.sql` before writing a new migration.

## Next.js-specific rules (apps/web, apps/admin)

@apps/web/AGENTS.md
