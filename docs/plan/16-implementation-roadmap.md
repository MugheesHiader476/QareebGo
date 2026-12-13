# 16 — Implementation Roadmap

Build in **vertical milestones**: each milestone ships backend + mobile + admin for a
slice that can be demoed end to end. Do tasks in order unless marked _(parallel)_.
Tick `[x]` when the task meets its acceptance criteria and the Definition of Done ([15](15-testing-and-quality.md) §2).

**Working rhythm (owner's rule):** one whole milestone at a time —
briefing → owner go-ahead → build all tasks → verify & test → owner checks → push → next milestone.

Legend: **Docs** = what to read first. **AC** = acceptance criteria.

---

## M0 — Foundation

- [x] **0.1 Own repository.** `qareebgo/` currently sits untracked inside a Preline UI clone. Make `qareebgo/` its own git repo (`git init`, first commit of the existing site + docs), create the remote (GitHub, private). Do not modify the parent Preline repo.
      AC: `git -C qareebgo log` shows history; parent repo untouched.
- [x] **0.2 Monorepo skeleton.** pnpm workspaces + Turborepo. Move the existing Next.js site to `apps/web` (keep it working). Create `apps/api`, `apps/admin`, `apps/mobile`, `packages/shared`, `packages/config`, `packages/api-client`, `packages/category-seed`. Move `brand/` to `packages/brand/` (add `@resvg/resvg-js` as a dev dependency for `export_png.mjs`).
      Docs: 02 §3, 03 §6. AC: `pnpm install && pnpm turbo build` succeeds; `apps/web` runs as before.
- [x] **0.3 Shared tooling.** ESLint flat config, Prettier (tabs, single quotes), tsconfig bases, Husky + lint-staged, commitlint.
- [x] **0.4 Local infra.** `infra/docker/docker-compose.dev.yml` with PostGIS, Redis, RustFS (S3, + bucket init — MinIO no longer ships images), Mailpit; `.env.example` per app.
      AC: `docker compose up` healthy; README "Run locally" section.
- [x] **0.5 `packages/shared` base.** Enums (04), money utils (`toPaisa`, `formatPKR`, commission & fee calculators with tests), text normaliser (07 §2.1), state-machine tables (08 §1–2) with tests, Zod schema conventions, i18n key structure.
      AC: 90 % coverage; used by api and mobile builds.
- [x] **0.6 CI pipeline.** GitHub Actions per 14 §7 (without deploy yet).
- [x] **0.7 Design tokens (template → app).** Extract colours, fonts, radii, spacing, shadows from the chosen template (`apps/web/app/globals.css`) into `packages/design-tokens` (TypeScript source of truth + NativeWind theme for the app + Tailwind v4 `@theme` CSS for the staff admin panel).
      Docs: 10 §0. AC: one colour change in tokens updates the app and admin theme.

## M1 — Backend core & accounts

- [x] **1.1 NestJS app scaffold.** Config validation (Zod), pino logging with redaction, request id, Helmet, global validation pipe, error filter (06 §1 error shape), `/health/*`, OpenAPI generation, graceful shutdown, `worker` entrypoint with BullMQ.
- [x] **1.2 Prisma schema v1 + migrations.** All tables in 04 §3 (including raw SQL for PostGIS, tsvector, triggers for ledger balance check, append-only grants). Seed script (districts, settings, super admin).
      AC: `prisma migrate deploy` on empty DB; seed idempotent; ER matches 04.
- [x] **1.3 Outbox + event bus.** Outbox table writer helper, relay with `SKIP LOCKED`, BullMQ publisher, idempotent consumers. Timer reconcile job skeleton (14 §5).
- [x] **1.4 Auth: OTP + JWT + refresh rotation.** 05 §1. `SmsProvider` (console + real adapter interface), rate limits, SMS budget breaker, sessions & devices, `/me`.
      AC: integration tests for rate limits, OTP expiry/attempts, refresh reuse detection revokes family.
- [x] **1.5 Authorization framework.** JwtAuthGuard, `@RequireCap`, ownership helpers, cross-tenant test utilities.
- [x] **1.6 Files module.** Presigned upload/download, magic-byte validation, EXIF strip + GPS extraction, image variants worker (sharp).
- [x] **1.7 Admin auth & audit.** admin_users, argon2id, TOTP, admin JWT, permission matrix (05 §3), audit interceptor.
- [x] **1.8 Geo module.** Districts, service areas, `/geo/resolve`, addresses CRUD.
- [x] **1.9 Admin panel scaffold** _(parallel after 1.7)_. Next.js + Preline layout, login + TOTP, session cookie via route handlers, role-based sidebar, audit log page.
- [x] **1.10 Mobile app scaffold** _(parallel)_. Expo + Expo Router + NativeWind (themed from `packages/design-tokens`) + i18next (ur/en, RTL) + TanStack Query + SecureStore token storage + api-client + Sentry; native base components converted from the web template per 10 §0 (Button, Card, ProductCard, BottomSheet, Stepper, Chip, Header, Tabs); onboarding screens: language → phone → OTP → name → location. Mode switcher shell with empty Buyer/Shop/Rider tabs.
      App name "QareebGo"; icon, adaptive icon (foreground + monochrome) and splash from `packages/brand/png/` (see `brand/README.md`).
      AC: login works against local API on a physical low-end Android device; RTL correct.

## M2 — Catalog & shop onboarding

- [x] **2.1 Category tree & keyword dictionary.** Produce `packages/category-seed/categories.json` (~150 leaves, EN/UR/Roman, size class, vehicle, restricted) and keywords/synonyms (≥ 10 per leaf). Seed + admin export script.
      Docs: 07 §1. AC: reviewed by owner (Urdu names checked by a native reader). _Built: 154 leaves, 2,255 words; **owner's Urdu review pending**._
- [x] **2.2 Catalog API.** categories (cached, ETag), master products, admin CRUD for both, keyword suggestions queue.
- [x] **2.3 Category suggester.** Barcode → master → keyword scorer → LLM fallback with allow-list validation, cache, rate limit, cost cap (07 §2). Load the `claude-api` skill before writing the LLM adapter.
      AC: ≥ 80 % top-3 accuracy on a 300-item labelled test set (create it), < 50 ms p95 without LLM, injection test strings never produce a non-allow-listed id. _Measured: 99.3 % top-3 (428 items), p95 1.4 ms (D-051)._
- [x] **2.4 Shop onboarding & KYC API.** Draft/submit/needs-info flow, encryption of CNIC, HMAC uniqueness & ban list (05 §4).
- [x] **2.5 Admin verification UI.** Queue, claim, detail view with checklist, decisions, audited document views, watermark (11).
- [x] **2.6 Mobile: Open-your-shop wizard + status screen** (10 §3.3). _Built; **owner's real-phone check pending** (needs the worker running for photo checks)._
- [x] **2.7 Products API.** Shop product CRUD, stock modes, moderation statuses, prohibited keyword filter, price outlier flag.
- [x] **2.8 Mobile: shop Products tab + Add product (< 60 s flow).** _Built; **owner's real-phone check pending**._
- [x] **2.9 Admin: category editor, master products (CSV import), moderation queue.**
- [ ] **2.10 Master catalog content** _(ops task, parallel)_: 1,500 common items with photos. _Import format + 129-item starter set done (D-053); the 1,500 items with photos and barcodes are ops work._

## M3 — Browsing & ordering

- [x] **3.1 Browse & search API.** `/home`, `/shops`, `/products`, `/search/suggest` with PostGIS distance & ranking (07 §4), Redis caching.
- [x] **3.2 Mobile buyer browsing.** Home, categories, product list/detail, shop page, search, offline cache.
- [x] **3.3 Checkout quote + order placement.** Quote, idempotent order creation, stock locking, commission snapshot, outbox events (02 §4.1).
      AC: concurrency tests (double submit, stock race) pass.
- [x] **3.4 Shop order handling API + timers.** Accept/reject/ready, shop timeout auto-cancel, reminders (08 §1).
- [x] **3.5 Notifications module.** FCM provider, templates ur/en, inbox, ack + SMS fallback, Android channels (12).
- [x] **3.6 Mobile: basket, checkout, order tracking (status only), shop Orders tab with ringing new-order screen.** _Built (plus Shop settings: pause + working hours, D-056); **owner's real-phone check pending**. Pushes when the app is closed need Firebase + the development build (D-062)._
- [x] **3.7 Socket.IO gateway** with Redis adapter, rooms & auth (06 §3).
- [x] **3.8 Admin: live orders board + order detail + cancel.**

## M4 — Delivery

- [x] **4.1 Rider onboarding & KYC** (API + mobile wizard + admin queue reuse).
- [x] **4.2 Rider availability & location ingest** (Redis GEO, pings partition table, cash-limit gate).
- [x] **4.3 Dispatch engine.** Request rider, waves, offers, atomic accept, revoke, NO_RIDER_FOUND & retry/bump, self-delivery (08 §3).
      AC: 20-parallel-accept test → exactly one winner; wave expansion tested with fake clock.
- [x] **4.4 Delivery fee calculator** wired into quote & dispatch (08 §4), admin fee rules UI with preview.
- [x] **4.5 Pickup/drop proofs.** Pickup code, delivery OTP (hash, attempts, lock), photos, GPS-distance check, fail/return flow.
- [x] **4.6 Mobile rider mode.** Online toggle, job offer full-screen, active job steps, navigation deep links, foreground-service location, buyer-not-available flow.
- [x] **4.7 Live tracking.** Buyer map after pickup, shop view, throttled socket events.
- [x] **4.8 Admin: manual assign/redispatch, rider live map, job GPS trail, offers log.**

## M5 — Money

- [x] **5.1 Ledger core.** Accounts, transactions, balanced-entry constraint, balances table, posting service with idempotency (09 §3).
      AC: property tests for invariants.
- [x] **5.2 Postings** on delivered (platform & shop delivery), refunds/adjustments.
- [x] **5.3 Rider cash** — custody display, limits, deposits (API + mobile + admin verification).
- [x] **5.4 Payouts** — weekly generation, approval (two-person), mark paid, statements (PDF), mobile earnings screens for shop & rider.
- [x] **5.5 Reconciliation job + finance reports** (09 §3 invariants, 09 §7).
- [x] **5.6 Reviews & tickets** (API, mobile, admin resolution with ledger adjustments).

## M6 — Hardening & launch

- [x] **6.1 Security pass** — work through every checkbox in 13 §2; ZAP scan; IDOR review. _(Done: `docs/security/review-2026-11.md`, D-079.)_
- [ ] **6.2 Performance pass** — k6 targets (15 §1), mobile perf budget on a low-end device (10 §6). _(k6 browse passes locally: p95 38 ms at 100 req/s; JS bundle 4.5 MB < 6 MB. Waiting on: staging run + timing on a real low-end phone.)_
- [ ] **6.3 Infrastructure as code & staging/prod** (14 §3, §7), backups, alerts, runbooks (`docs/runbooks/`). _(Built: images + Trivy + GHCR in CI, `infra/prod` compose + tunnel + encrypted off-site backup, 5 runbooks — D-078. Waiting on: the owner's accounts in `docs/runbooks/launch-checklist.md`, then a staging server and alerts.)_
- [ ] **6.4 Play Store readiness** — signing; replace the old demo in `apps/web` with the Play-required pages only (privacy, terms, delete account, support, Get-it-on-Google-Play) and delete the demo code; Data safety form, location disclosure, store listing in Urdu & English, internal → closed testing. _(Built: web pages, in-app deletion, disclosure, `docs/play/`. Waiting on: Play Console account, signing, real business details in `apps/web/lib/site.ts`, testing tracks.)_
- [x] **6.1a Sign-in without SMS (D-089)** — phone + password, recovery codes, staff reset codes after an identity check, account bans, push-only notifications, password-hardening, one-type-per-account trigger, future phone-verification seam (`docs/FUTURE_PHONE_VERIFICATION.md`). Replaces the SMS parts of 1.4 and 3.5.
- [ ] **6.5 Pilot** — 2-week field test (15 §3), fix list, then staged production rollout. _(Prepared: `docs/runbooks/pilot.md` — recruiting, usability scripts in Urdu & English, daily queries, fix list, exit criteria. Waiting on: 6.3/6.4 accounts and closed testing.)_

## M6A — Pilot readiness (doc 18 Phase A, D-094)

- [x] **A1 Battery-saver guide + test ring** (18 §2.5, D-096) — `POST /notifications/test-ring`; mobile guide screen per phone maker, opens the battery settings page; shown once after shop/rider approval and from Account. AC: test ring reaches only the caller's own devices, rate-limited; screen works in Urdu and English.
- [x] **A2 Admin KPI dashboard** (18 §2.6, D-097) — `kpi_daily` rollup + hourly worker job, `GET /admin/kpi`, admin page `/kpi` with day/week cards and the missed-orders-by-shop list. AC: numbers match hand-made test orders.
- [x] **A3 Shop holiday mode** (18 §2.1, D-098) — dates + note in Shop settings; shop hidden from browse and closed at checkout during the holiday; banner on the shop page; admin shows it. AC: window edges in Pakistan time; no order during a holiday.
- [x] **A4 Auto-accept** (18 §2.1, D-095) — switch for eligible shops only; order accepted through the state machine; nightly switch-off below 90 %; staff switch-off (audited). AC: ineligible shops are refused; out-of-stock still never accepted.

## M6B — Pilot polish (doc 18 Phase B items, built early at the owner's request)

- [x] **B1 Why an order ended** (18 §2.7, D-101) — one sentence per reject/cancel/failure reason on the order screen and in the buyer's push.
- [x] **B2 Shop again** (18 §2.7, D-102) — `GET /orders/shop-again`, card on Buyer Home, one tap refills the basket.
- [x] **B3 Shop statement** (18 §2.7, D-103) — sale value per order line; share the bill as text.
- [x] **B4 Buyer filters** (18 §2.2, D-104) — in stock only + price bands on product lists.
- [x] **B5 Low-stock alert** (18 §2.7, D-105) — push when tracked stock reaches 3 or sells out.
- [x] **B6 Offline stock switches** (18 §2.3, D-106) — phone-side queue, resent when the signal returns.
- [x] **B7 Save data** (18 §2.4, D-107) — small photos, one photo per product, map on demand.
- [ ] **B8 Pilot fix list** — from the 2-week pilot (6.5).

## M7 — Release 2 (after launch)

- [ ] Online payments (JazzCash, Easypaisa) — 09 §6
- [ ] Multi-shop basket
- [ ] Voice search & voice product entry (ur-PK)
- [ ] Photo-to-product (vision LLM, same allow-list validation)
- [ ] Play Integrity, certificate pinning, number masking
- [ ] OSRM routing, Meilisearch, order batching for riders
- [ ] Shop staff accounts, promotions/coupons, featured listings
- [ ] Field-agent verification app, NADRA/KYC vendor integration
