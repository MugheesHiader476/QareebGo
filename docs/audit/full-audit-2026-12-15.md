# QareebGo — full development audit (2026-12-15)

Scope: the four panels (Buyer, Shop owner and Rider in `apps/mobile`; staff in `apps/admin`) and the layers under
them (`apps/api`, Prisma schema and migrations, `packages/*`, `apps/web` content). The yardstick is `docs/plan/01–18`,
the decisions log (doc 17) and the non-negotiable rules in `CLAUDE.md`. Deployment work (accounts, VPS, Cloudflare,
Play Console, backups to a second provider and so on) is out of scope and is listed only under "Deployment-phase items".

Labels: **VERIFIED** = code read or command run in this session · **INFERRED** = reasoned from code, not run ·
**NOT CHECKED** = could not be checked here (reason given).

Nothing in the code was changed by this audit. The only new file is this report.

---

## 1. Baseline results

| Step                  | Command                                                                                                                           | Result                                                                                                                                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Docker                | `systemctl --user start docker-desktop`                                                                                           | Docker was stopped at session start; started, server 29.8.0                                                                                                                                                    |
| Install               | `pnpm install`                                                                                                                    | `Already up to date` (11 workspace projects)                                                                                                                                                                   |
| Infra                 | `pnpm infra:up && pnpm infra:check`                                                                                               | `All local services OK.` (PostGIS + extensions in `qareebgo` and `qareebgo_test`, Redis, both buckets with correct public/private policy, Mailpit)                                                             |
| Migrations (dev DB)   | `pnpm --filter @qareebgo/api db:deploy`                                                                                           | `12 migrations found … No pending migrations to apply.`                                                                                                                                                        |
| Clean-DB migrate      | `prisma migrate deploy` on a **new throwaway database `qareebgo_audit`**                                                          | `All migrations have been successfully applied.`                                                                                                                                                               |
| Seed ×2 (idempotent)  | `tsx prisma/seed.ts` twice on `qareebgo_audit`                                                                                    | run 1: `categories: 233 nodes, 2255 new keywords · master catalog: 129 starter items added · super admin: created`; run 2: `0 new keywords · 0 starter items added · super admin: already exists`              |
| Schema drift          | `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script --exit-code` (on the freshly migrated DB) | exit 0, `-- This is an empty migration.` → **no drift**                                                                                                                                                        |
| Full check (cached)   | `pnpm check`                                                                                                                      | `Tasks: 29 successful, 29 total · Cached: 29 cached · FULL TURBO` — replayed from cache, so **not counted** as a run                                                                                           |
| Full check (uncached) | `pnpm turbo run lint typecheck test build --force --continue`                                                                     | _see §1.1_                                                                                                                                                                                                     |
| Format                | `pnpm format:check`                                                                                                               | **FAIL**: `[warn] app.json — Code style issues found`. The only file flagged is the **untracked stray root `app.json`** (`{"expo":{}}`), which is on the Phase G delete list (X-002). Tracked files are clean. |
| API boot              | `node dist/src/main.js` (`PUSH_PROVIDER=console`)                                                                                 | `Nest application successfully started`; `GET /health/live` → 200 `{"status":"ok"}`; `GET /health/ready` → 200 `{"database":true,"redis":true}`; 0 error lines                                                 |
| Worker boot           | `node dist/src/worker.js` (`PUSH_PROVIDER=console`)                                                                               | `Worker started`; weekly-bill job ran (`created: 0`); 0 error lines                                                                                                                                            |
| Admin boot            | `pnpm --filter @qareebgo/admin start`                                                                                             | `✓ Ready`; `/login` → 200; `/` → 307 to `/login`. Warning printed: `"next start" does not work with "output: standalone"` (ADM-007)                                                                            |

Notes on method:

- `infra:reset` wipes the owner's dev database, so it was **not** run. The "migrate from zero" check used a separate
  throwaway database `qareebgo_audit` in the same Postgres container. It also served the runtime checks in §3.
  The dev database `qareebgo` was not written to: the test accounts' `updated_at` there is still 2026-12-10.
  `qareebgo_audit` and its Redis db 14 were dropped at the end of the audit.
- API and worker ran with `PUSH_PROVIDER=console`, because the dev `.env` uses real FCM and would otherwise push to the
  owner's phones.

### 1.1 Uncached `pnpm check` (lint + typecheck + test + build)

`pnpm turbo run lint typecheck test build --force --continue` → `Tasks: 29 successful, 29 total · Cached: 0 cached, 29 total`.
**Status: NOT VERIFIED** (owner's rule, 2026-12-15).

The exit code of this run was printed by a wrapper that was later found to print exit 0 even when a task failed, so the
"exit 0" here cannot be trusted. It is **replaced** by the uncached runs in §9, whose exit code was captured directly
(`EXIT=0`, `Tasks: 29 successful, 29 total`, `Cached: 0 cached, 29 total` — Group 1 and Group 2). The package counts
below are kept only as the starting point the later counts grew from.

| Package               | Result                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------- |
| api                   | `Test Files 43 passed (43) · Tests 337 passed (337)`; build `TSC Found 0 issues`       |
| shared                | `Test Files 21 passed (21) · Tests 242 passed (242)`; coverage all files 96.49 % lines |
| api-client            | `Tests 106 passed (106)`                                                               |
| mobile                | `Test Files 9 passed (9) · Tests 30 passed (30)`                                       |
| category-seed         | `Tests 13 passed (13)`                                                                 |
| design-tokens         | `Tests 27 passed (27)`                                                                 |
| lint (all 8 packages) | `eslint . --max-warnings=0` clean                                                      |
| admin, web            | `next build` compiled; admin 23 static pages, web 9                                    |

No skipped tests. (The earlier report said "336" API tests; the run here counted 337.)

---

## 2. Summary

| Panel / layer        | BLOCKER | HIGH  | MEDIUM | LOW   |
| -------------------- | ------- | ----- | ------ | ----- |
| Buyer (mobile)       | 0       | 0     | 1      | 0     |
| Shop owner (mobile)  | 0       | 0     | 0      | 0     |
| Rider (mobile)       | 0       | 0     | 0      | 0     |
| Mobile, shared parts | 0       | 0     | 2      | 1     |
| Admin / staff        | 0       | 2     | 3      | 2     |
| API                  | 1       | 2     | 1      | 1     |
| Database             | 0       | 0     | 0      | 2     |
| Cross-cutting / docs | 0       | 0     | 0      | 2     |
| **Total**            | **1**   | **4** | **7**  | **8** |

The three app panels are in good shape against the plan. The serious gaps are on the **staff side**: staff cannot
stop a bad shop, cannot see shop alerts in time, and cannot change settings or add staff without database access.
The other serious gap is delivery history that is deleted after 7 days.

---

## 3. Findings

### API-001 BLOCKER — A banned or suspended shop owner's shop keeps selling, and staff cannot pause a shop

Panel / Layer: Admin + API
Status: **VERIFIED** (code + runtime)
Fix: **FIXED** in `b75f549`, `9c24912`, `f224982`, `ece89cc` (D-113, D-114) — the owner's shop and rider profile stop with the account; open orders the owner can no longer finish are cancelled as `SHOP_UNAVAILABLE`, orders already out get a staff alert; staff can pause / restore a shop. Tests: `apps/api/test/shop-suspension.test.ts`.
Evidence:

- Runtime on `qareebgo_audit` (API on :4001): test shop owner `03000000002` banned through the real staff endpoint
  `POST /v1/admin/users/:id/status {"status":"BANNED"}` → 200 `"status":"BANNED"`. Then, as buyer `03000000001`:
  `GET /v1/shops` still lists "Test Kiryana Store", `POST /v1/checkout/quote` returns a quote with `"isOpenNow":true`, and
  `POST /v1/orders` returns 201 `"orderNo":"QG-000001","status":"PLACED"`. The owner cannot log in (sessions revoked),
  so this order can only time out after 5 minutes.
- `apps/api/src/auth/users-admin.service.ts:106-129`: `setStatus` changes `users.status` and revokes sessions only. The
  shop and the rider profile are untouched.
- `apps/api/src/browse/browse.service.ts:88,148,169` and `apps/api/src/orders/pricing.service.ts:86` check only
  `shop.status`, never the owner's `users.status`.
- No code ever sets `shops.status = 'SUSPENDED'`: the only `shop.update*` calls are in onboarding, verification,
  reliability (auto-accept) and account deletion (`grep -rnE "shop\.(update|updateMany)\(" src`).
- The only admin shop route is `POST /admin/shops/:id/auto-accept/off` (`apps/api/src/shops/shops.module.ts:274-275`).

Expected (plan ref): 01 §4 Admin "Ban/suspend users, shops, riders"; 11 §2 Shops "… suspend"; D-075 "staff … can pause
a shop by hand"; owner decision DEC-M02-03 (recorded only in `.qa/`): "shop pause and user ban are required before
launch".
Actual: staff have no shop pause or suspend, and banning or suspending the owner leaves the shop open to buyers.
Fix:

1. `packages/shared`: `adminShopStatusBody` (`ACTIVE | SUSPENDED`, reason 5–500).
2. API: `POST /admin/shops/:id/status` (`users.suspend`, district-scoped, `@Audit('shop.status')`).
3. In the same transaction as a user ban or suspend: set the owner's shop to `SUSPENDED` and the rider profile to
   `SUSPENDED` + `OFFLINE`. On restore, return only what the ban changed.
4. Defence in depth: browse and pricing also require the owner's `users.status = 'ACTIVE'`.
5. Admin UI on the new Shops page (ADM-002).

Tests: ban → shop not listed, quote has `SHOP_UNAVAILABLE`, order refused; staff suspend and restore; district-limited
staff get 404; cross-district; audit row written.
Effort: M

### API-002 HIGH — Delivery history is not permanent; delivery status changes write no `order_events` row

Panel / Layer: API + DB
Status: **VERIFIED** (code)
Evidence:

- `apps/api/src/delivery/delivery-state.ts:36-77`: `moveDelivery` checks the machine, updates the row and writes an
  **outbox** row only. It writes no `order_events` row.
- `apps/api/src/worker/maintenance.service.ts:44-46`: outbox rows are deleted 7 days after publishing.
- Rider decline, drop before pickup, the re-dispatch and the rider who was replaced change no order status. The
  `deliveries` row keeps only the current `rider_id`. Who dropped or failed a job is therefore gone after 7 days.
  Strikes keep some of it (`rider_strikes`), but not every step.

Expected: CLAUDE.md rule 3 ("every order/delivery status change … writes `order_events` + an outbox event in the same
transaction"); 01 §7 Auditability ("every order status change … append-only and attributable"); owner decision
DEC-M02-04 ("delivery history must be permanent", in `.qa/` only).
Actual: delivery status history lives in the outbox and disappears after a week.
Fix: **FIXED** in `d1de00f`, `76fb199`, `aa66b11` (D-116, option b — owner chose a new table) — append-only `delivery_events`, one row per delivery status change in the same transaction (rider before and after, actor, reason), never purged; the migration backfills what the outbox still holds; staff see it as “Rider job history” on the order page. Tests: `apps/api/test/delivery-history.test.ts`.
Fix: in `moveDelivery` and in the accept path, write an append-only row for each delivery transition. Two options
(owner question OQ-2): (a) an `order_events` row with `meta.delivery = {deliveryId, from, to, riderId}`; or (b) a new
`delivery_events` table with the same append-only trigger as `order_events`. Add a D-xxx row and update 04.
Tests: every delivery transition (accept, arrive, pickup, drop, fail, return, redispatch, staff assign) adds exactly
one row; rows cannot be updated or deleted.
Effort: M

### API-003 HIGH — Staff alerts never reach a person in time

Panel / Layer: API + Admin
Status: **VERIFIED** (code)
Evidence:

- `apps/api/src/notifications/notifications.service.ts:166-170`: when the shop's phone does not acknowledge a new order
  within 60 s, the "staff alert" is only `realtime.emit([rooms.adminOrders], 'order.alert', …)`. The admin panel holds
  no socket (D-058: it refreshes every 10 s), and the alert is not stored, so nobody receives it.
- `apps/api/src/orders/admin-orders.service.ts:17`: the board marks a `PLACED` order "stuck" only after **7** minutes,
  but the shop timeout auto-cancels it at **5** minutes (08 §1 table, line 36). An unanswered new order is never shown
  as stuck before it is cancelled.
- No admin alert exists for `delivery.no_rider_found` (2nd time), `delivery.failed`, `order.stuck` or a failed
  reconciliation, and the panel has no bell. Plan 12 §2's Admin column is unbuilt (QA gap GAP-M01-001).

Expected: 12 §1 ("second ring + staff alert if not seen in 60 s"), 12 §2 Admin column, 11 §1 notifications bell; owner
decision DEC-M02-01 ("alerts … go to the owner by push or SMS", `.qa/` only; SMS was later removed by D-089).
Fix: **FIXED** in `@@SHARED@@`, `@@API@@`, `@@ADMIN@@` (D-117, replaces D-109) — alerts for missed ack, stuck (a silent shop from the 2-minute reminder, before the 5-minute auto-cancel), no rider twice, delivery failed and a failed money check; header bell + Alerts page + resolve; one email per order per alert kind through `MAIL_PROVIDER` (Mailpit only outside production), at most `maxPerHour` an hour, order number and link only. Tests: `apps/api/test/staff-alerts.test.ts`.
Fix: store staff alerts (a small `staff_alerts` table, or admin rows in `notifications`) written by the existing
handlers. Show a bell and count in the admin header, with a dismiss action. Mark unacknowledged `PLACED` orders as
stuck from the first missed acknowledgement, not after 7 minutes. Off-panel delivery to the owner depends on OQ-3.
Tests: missed ack → one alert row; reconciliation failure → alert; bell counts per staff district.
Effort: M

### ADM-001 HIGH — Settings section is a placeholder: no staff accounts, app settings, commission rules or service areas

Panel / Layer: Admin + API
Status: **VERIFIED** (code)
Evidence:

- `apps/admin/lib/nav.ts:67-72`: Settings has `milestone: 'M6'` and renders `app/(panel)/[section]/page.tsx`, which
  shows the staff "This section is built in milestone M6 of the roadmap."
- `admins.manage` has **no route** (`.qa/ROLE_MATRIX.md`, re-checked: `grep -rn "admins.manage" apps/api/src` matches
  only `permissions.ts`). Staff accounts can only be created by the seed (one super admin) or SQL.
- No API writes `app_settings` (the `SettingsService` only reads). The QareebGo collection account
  (`finance.collection`, Q-12), the minimum app version for forced update, timers, cash limits and the LLM budget can only
  be changed in the database. There are no routes for commission rules or for districts and service areas. Only
  delivery fee rules have staff routes (`/admin/fee-rules`).

Expected: 11 §2 Settings (Districts & service areas, Pricing, App settings, Admin users).
Actual: one super admin and SQL only. For the pilot, the owner cannot add an OPS helper or enter the collection account
without database access.
Fix: depends on OQ-4 (the QA question DEC-M02-06 is still unanswered). Minimum proposal: (1) Admin users: invite,
role, district scope, reset 2-step, deactivate (`admins.manage`, audited); (2) App settings: edit a short allow-list of
keys (`finance.collection`, `app.minVersion.android`, cash limits, timers) with Zod validation per key and an audited
before/after record. Commission rules and service-area polygons could stay seed-only for R1 if the owner agrees.
Effort: L

### ADM-002 HIGH — No Shops list or shop detail page for staff

Panel / Layer: Admin + API
Status: **VERIFIED** (code)
Fix: **FIXED** in `b75f549`, `9c24912`, `f224982` (D-115) — `GET /admin/shops`, `GET /admin/shops/:id`, `POST /admin/shops/:id/status` and the Shops list and detail pages.
Evidence: no `app/(panel)/shops` route (`find apps/admin/app -name page.tsx`); no `GET /admin/shops` route in the API
route table (`openapi.json`). Staff can reach a shop only through a verification, an order or the KPI missed-orders
list.
Expected: 11 §2 Shops "List & detail: status, KYC, products, orders, ratings, acceptance rate, commission override,
payout account verification, suspend".
Fix: `GET /admin/shops` (search, status, district), `GET /admin/shops/:id` (status, holiday, auto-accept, acceptance
rate from `ReliabilityService`, open bills, recent orders, ratings), and the page, hosting the API-001 suspend button
and the ADM-003 adjustment form. Commission override and payout-account verification: OQ-6 (D-074 makes payouts moot).
Effort: M

### ADM-003 MEDIUM — Three staff actions exist in the API but have no button

Panel / Layer: Admin
Status: **VERIFIED** (code)
Fix: **FIXED** in `f224982` (D-115) — review hide / show and credit / charge on the shop page, "Cash given to shop" on the order page (the API endpoints and their tests already existed).
Evidence (no caller anywhere in `apps/admin`):

- `POST /admin/reviews/:id/hide` (`apps/api/src/money/money.module.ts:593-598`). D-076 says "staff can hide a review".
- `POST /admin/shops/:id/adjustments` (`money.module.ts:441-446`, "Credit or charge a shop with a reason"). 11 §2
  Ledger explorer "manual adjustment".
- `POST /admin/deliveries/:id/cash-handover` (`money.module.ts:528-533`, "Confirm a rider gave the collected cash to the
  shop (dispute help)").

Fix: a hide or show toggle on the shop's reviews (shop detail page), an adjustment form with mandatory reason and
confirmation (11 §3), and a "cash handed over" action on the order Money card. Playwright smoke for each.
Effort: S–M

### ADM-004 MEDIUM — Dashboard and header are much thinner than plan 11

Panel / Layer: Admin
Status: **VERIFIED** (code)
Evidence: `apps/admin/app/(panel)/page.tsx` shows a greeting, the system status and section links only.
`app/(panel)/layout.tsx:37-47`: the header has the email and Log out only.
Expected: 11 §1 (district switcher, global search by order no., phone, shop name or CNIC last 4, notifications bell) and
11 §2 Dashboard (today's orders, GMV, commission, live orders by status, average accept and dispatch times, verification
backlog, riders online).
Actual: the "Pilot numbers" page (`/kpi`, D-097) covers some daily figures. The live counts, backlog, global search,
bell and district switcher are missing.
Fix: dashboard cards from `/admin/orders/counts`, `/admin/kpi` and the verification queue counts; a global search
endpoint; a bell from API-003.
Effort: M

### ADM-005 MEDIUM — Users page has look-up and actions only, no profile

Panel / Layer: Admin
Status: **VERIFIED** (code)
Evidence: `apps/admin/app/(panel)/users/page.tsx` (phone look-up, reset code, status). The API has only
`GET /admin/users/lookup`, `POST …/reset-code` and `POST …/status`.
Expected: 11 §2 Users "Search & profile: roles, orders, tickets, sessions (revoke), suspend/ban".
Fix: list the user's orders and tickets (links), active sessions with "revoke all", and a link to the shop or rider page.
Effort: M

### API-004 MEDIUM — Banning a user does not ban their CNIC

Panel / Layer: API
Status: **VERIFIED** (runtime) for the gap; **INFERRED** for the mitigation
Fix: **FIXED** in `9c24912` (D-113) — a ban also copies the CNIC HMACs from the account's KYC into `banned_identities`. Test: "a ban blocks the CNIC …" in `shop-suspension.test.ts`.
Evidence: after the ban in API-001, `banned_identities` held one row with `phone_e164` set and `cnic_hmac` NULL
(`select phone_e164 is not null, cnic_hmac is not null from banned_identities` → `t|f`). Code:
`users-admin.service.ts:120-125` writes only `phoneE164`. Nothing else writes `banned_identities`.
Expected: 11 §2 Users "suspend/ban (with reason, also bans CNIC hash)"; 05 §4 ban list.
Actual: the KYC CNIC-ban check (`onboarding.service.ts:383`) can never fire. Partial mitigation (INFERRED): the banned
person's old verification stays `APPROVED`, so `CNIC_IN_USE` (`onboarding.service.ts:390-402`) still blocks the same CNIC
on a new number. It would not block it if their application had been `REJECTED`.
Fix: on `BANNED`, copy the `cnic_hmac` of the user's shop and rider verifications into `banned_identities`.
Test: ban → new number with the same CNIC gets `CNIC_BLOCKED`.
Effort: S

### BUY-001 MEDIUM — Buyers cannot see, edit or delete saved addresses

Panel / Layer: Buyer (mobile)
Status: **VERIFIED** (code)
Evidence: `apps/mobile/src/components/mode.tsx:330-331` (Account → Addresses) and `apps/mobile/app/checkout.tsx:91`
("Change") both open `/onboarding/location`, which always **creates** a new default address
(`app/onboarding/location.tsx:63-68`) and then `router.replace('/')`. From checkout the buyer lands on Home, not back on
checkout. `api.addresses.update` and `api.addresses.remove` exist in `packages/api-client` but no screen calls them.
Expected: 10 §3.1 Account "addresses (buyers)"; 10 §3.2 Checkout "Address card (change)".
Fix: an addresses screen (list, pick default, edit landmark, delete) using the existing endpoints; the location screen
returns to where it came from. Urdu and English strings.
Effort: M

### MOB-001 MEDIUM — No forced-update screen when the API answers 426

Panel / Layer: Mobile (all panels)
Status: **VERIFIED** (code)
Evidence: the API sends 426 `UPGRADE_REQUIRED` (`apps/api/src/auth/app-version.middleware.ts:30`). In the app the only
handling is the error text (`src/i18n/en.ts:108`, `ur.ts:112`), shown wherever a request fails. There is no blocking
screen and no Play Store button (`grep -rn "UPGRADE" apps/mobile/app apps/mobile/src` finds only i18n).
Expected: 10 §3.1 "Forced update — When API returns 426".
Fix: in `src/api.ts`, an `onUpgradeRequired` hook → a full-screen route with a Play Store link (`market://details?id=…`).
Effort: S

### MOB-002 MEDIUM — Some screen-reader labels are English only

Panel / Layer: Mobile (all panels)
Status: **VERIFIED** (code)
Evidence: `apps/mobile/src/components/ui.tsx:523` (`"close"`), `:549` (`"back"`), `:889` (`"loading"`);
`app/browse/search.tsx:46` (`"back"`), `:69` (`"clear"`); `app/chat/[orderId].tsx:99` (`"back"`). TalkBack reads these in
English in Urdu mode.
Expected: 10 §7 "Screen reader labels on all controls (TalkBack), Urdu labels"; CLAUDE.md rule 7.
Note: all `t('…')` keys used in code exist (a script over all 1,078 English keys found no missing key; the one hit,
`riderOnboarding.statuses.` + status, is built at runtime and exists). Urdu and English key parity is enforced by
`src/i18n/i18n.test.ts`.
Fix: `common.a11y.{back,close,clear,loading}` in both languages.
Effort: S

### API-005 LOW — Rider "accept" changes the delivery status outside the state machine helper

Panel / Layer: API
Status: **VERIFIED** (code)
Evidence: `apps/api/src/delivery/dispatch.service.ts:635-637`: raw `UPDATE deliveries SET status = 'ASSIGNED' … WHERE status = 'SEARCHING'`
without `deliveryMachine.can`. The behaviour is the same (the conditional UPDATE decides the race) and an outbox row is
written. This is the one exception to the "ONLY way" comment in `delivery-state.ts:1-4`. Fixing API-002 should route this
through the same event write. DEC-M02-05 (re-using a CANCELLED delivery row, `dispatch.service.ts:230`) is still an
owner question (OQ-5).
Fix: **FIXED** in `76fb199` (D-116) — accept now goes through `moveDelivery` (`deliveryMachine.can(SEARCHING, ASSIGNED, RIDER)`, event row, outbox); the conditional update still decides the race (test: “two riders accepting at once”). The re-used cancelled row (DEC-M02-05 / OQ-5) is a real `CANCELLED → SEARCHING` move for the shop in `deliveryMachine`.
Effort: S

### ADM-006 LOW — Audit log cannot be filtered by staff member or date

Panel / Layer: Admin + shared contract
Status: **VERIFIED** (code)
Evidence: `apps/admin/app/(panel)/audit/page.tsx` has `action` and `entityType` fields only.
`packages/shared/src/contracts/admin.ts:65-72`: `auditLogQuery` has `actorId` but no date.
Expected: 11 §2 Audit "Filter by actor, entity, action, date".
Effort: S

### ADM-007 LOW — The documented admin start command prints a standalone warning

Panel / Layer: Admin
Status: **VERIFIED** (run)
Evidence: `pnpm --filter @qareebgo/admin start` → `⚠ "next start" does not work with "output: standalone" configuration.`
The page still served. Production uses the Docker image, so this affects local runs only.
Fix: make `start` run the standalone server, or note it in CLAUDE.md and the admin README.
Effort: S

### MOB-003 LOW — Chat button badge is not mirrored in Urdu

Panel / Layer: Mobile
Status: **VERIFIED** (code)
Evidence: `apps/mobile/src/components/chat-button.tsx:79` `right: -4`. Every other style uses start/end. (The `marginRight`
at `ui.tsx:1026` is inside a row forced to LTR for phone numbers, which is intended.)
Fix: `end: -4`.
Effort: S

### DB-001 LOW — Unused tables and columns (mostly left over from earlier money and code decisions)

Panel / Layer: Database
Status: **VERIFIED** (grep of every model and field against `apps/api/src`, seed and scripts; relations and
generated `search_tsv` columns used in raw SQL were excluded)
Unused: tables `cash_deposits`, `payouts` (replaced by weekly shop bills, D-074), `payments` (online payments, R2),
`search_synonyms` (search expands through category keywords instead, `browse.service.ts:248`; no D-row records this
change from 07 §4); columns `shops.commission_override_bps`, `shops.logo_file_id`, `shops.cover_file_id`,
`payout_accounts.is_verified`, `orders.discount_paisa` (coupons, R2), `deliveries.pickup_code_hash`,
`deliveries.delivery_otp_hash`, `deliveries.code_salt` (D-068 says unused).
This is not a functional gap. Whether to drop them is OQ-6. If kept, add a D-row for the search change.
Effort: S (doc) / M (migration)

### DB-002 LOW — Plan 04 does not document seven tables that exist

Panel / Layer: Database (docs)
Status: **VERIFIED**
Evidence: in the schema but not in `docs/plan/04-database.md`: `admin_sessions`, `kpi_daily`, `order_messages`,
`order_chat_reads`, `order_message_reports`, `reconciliation_runs`, `shop_bills` (`account_balances` is mentioned).
All 50 tables named in plan 04 exist in the schema.
Fix: add them to 04 §3.
Effort: S

### X-001 LOW (docs, must be done before the cleanup) — Owner decisions exist only in the git-ignored `.qa/` folder

Panel / Layer: Docs
Status: **VERIFIED**
Fix: **FIXED** in `4d1922c` — DEC-M02-01..04 recorded as D-109..D-112 in `docs/plan/17-decisions-log.md`.
Evidence: `grep -c "DEC-M02" docs/plan/17-decisions-log.md` → 0. DEC-M02-01..04 (owner alerts, RPO ≤ 5 min, shop pause +
user ban before launch, permanent delivery history) are written only in `.qa/BLOCKERS.md` and `.qa/reports`, which git
does not track. D-108 covers the ban routes but not the other decisions. Plan 12 §2 and 14 §9 were not amended
(`.qa/BLOCKERS.md` B-11).
Risk: Phase G may delete `.qa/`, and with it the only record of these decisions.
Fix: with the owner's OK, add D-109…D-112 to doc 17 and amend 12 §2 and 14 §9.
Effort: S

### X-002 LOW — `pnpm format:check` fails on the stray root `app.json`

Status: **VERIFIED** (run, §1). The file is untracked (`?? app.json`) and contains only `{"expo":{}}`. Phase G
deletes it.

---

## 4. What works (with evidence)

- **Build, types, lint, tests:** §1.1.
- **Migrations and seed:** migrate from zero, seed idempotent, no schema drift (§1). All 50 tables of plan 04 exist.
- **State machine (rule 3), orders:** every order status change goes through `OrdersService.move`
  (`apps/api/src/orders/orders.service.ts:520-565`): `orderMachine.can`, conditional update, `order_events` row,
  outbox row, stock restore, all in one transaction. The other `order.update*` calls change non-status fields only
  (`fulfilment` at `dispatch.service.ts:220`, code tries at `orders.service.ts:962`, chat lock at `chat.service.ts:342,357`).
- **Cross-tenant 404 (rule 5):** a route-wide sweep (`apps/api/test/role-isolation.test.ts`) calls every signed-in route as
  every wrong account, checking for leaks, refusals and no database change. Valid-body `expectNotYours` tests cover every
  order and shop action (`test/orders.test.ts:365-400`), rider job and dispatch routes (`test/delivery.test.ts:965-998`),
  products (`test/products.test.ts:174`), plus tickets, chat, files, addresses, bills and notifications (26 distinct
  routes with `expectNotYours`).
- **API client completeness:** every non-admin API route has an `api-client` method except `/auth/logout-all` (no plan
  screen asks for it). Every client path exists in the API.
- **Mobile → client wiring:** every client method is called from the app, except `browse.shops`, `products.get` and
  `rider.job` (the screens use list or detail variants) and `addresses.update/remove` (BUY-001).
- **i18n:** Urdu/English parity test, no missing keys (MOB-002 note).
- **Code sweep** (whole repo, excluding `node_modules`, `dist`, `.next`, generated): no `TODO`/`FIXME`/`XXX`/"not
  implemented"; no `console.log` in app code; no `any` in non-test code; no `.skip(`/`.only(` in tests;
  `eslint-disable` used 12 times, each with a written reason. Hard-coded secrets: none found in source (`.env` files are
  git-ignored).
- **Category AI fallback (rule 8 and LLM security):** `apps/api/src/catalog/llm/category-llm.ts` and
  `catalog/suggest.service.ts:128-176`. Product text has contact details stripped and is capped (120 / 200 chars), the
  prompt says the product text is data, there are no tools, the output is a Zod schema, every code is mapped through the
  **active** allow-list and re-checked on the cache path, there are a 3 s timeout, no retries, a per-shop hourly limit
  and a daily budget, and errors are logged without the text. Off in dev (`LLM_PROVIDER=none`).
- **Ban at sign-in:** `auth.service.ts:99` refuses a banned phone. Staff ban/reset are all-district only (D-108).
- **Forced-update server side:** `app-version.middleware.ts` answers 426 (MOB-001 is the missing app screen).
- **Admin order detail:** timeline, money card, offers log, GPS trail, proof photos, calls, assign, redispatch and cancel
  are all present (`app/(panel)/orders/[id]/page.tsx`).
- **Shop panel:** products (search, status filter, price edit, hide/show, remove, offline stock queue D-106),
  settings (pause, hours, holiday D-098, auto-accept D-095, delivery mode, minimum order, range), Money tab and bills
  with share (D-103). Payout-account editing is not offered; under D-074 QareebGo never pays shops, so this is not
  counted as a gap.
- **Buyer panel:** rating and complaint with photo (`src/buyer/after-sales.tsx`), reorder (`app/order/[id].tsx:296`),
  Shop again, Save data, filters. Loading and error states are handled on every data screen checked.
- **Rider panel:** call buttons log the call (`app/rider/active.tsx:128-135`), earnings show cash separately (D-074).

## 5. Cannot verify here

| Item                                                                             | Why                                                       |
| -------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Push delivery, full-screen ringing with the screen off, Android channels         | needs a real phone and the dev build (B-05)               |
| Rider foreground location service (D-071)                                        | needs a new dev build on a phone                          |
| Battery-saver guide opening the settings page (D-096, `expo-intent-launcher`)    | needs a new dev build on a phone                          |
| Camera, EXIF and GPS on real photos; Urdu screens on real devices; RTL rendering | needs a phone or emulator (B-05)                          |
| 6.2 performance on a low-end phone                                               | needs a 2 GB Android device                               |
| Urdu review of category names (2.1)                                              | needs a native reader (owner)                             |
| Admin pages in a browser                                                         | done in Phase F (Playwright), not in this read-only phase |

## 6. Suggestions (optional, not gaps)

- S-01: Make the AI daily budget check atomic (reserve, then settle). Today it reads, calls, then increments, so parallel
  calls can go slightly over. The per-shop hourly limit bounds this.
- S-02: The AI suggestion cache is shared by all shops for the same text. That is fine because the shopkeeper confirms
  the category, but staff could get a "clear cached AI suggestions" button.
- S-03: PromptGuard (or a similar scanner) on the AI fallback is not in the plan. The existing defences (allow-list,
  structured output, no tools, stripped contact details) already stop the realistic attacks, so this is optional.

## 7. Owner questions

- **OQ-1 (API-001):** when a shop owner is **suspended** (not banned), should the shop also be suspended at once? And when
  staff restore the owner, should the shop come back on automatically?
- **OQ-2 (API-002):** keep delivery history inside `order_events` (no new table) or in a new `delivery_events` table? **Answered 2026-12-15: new table — done (D-116).**
- **OQ-3 (API-003):** besides a bell in the admin panel, how should the owner be told about stuck orders and failed
  money checks when the panel is closed? SMS is gone (D-089). Options: email through the existing mail settings, or a
  push to a phone that has the QareebGo app. **Answered 2026-12-15: email now through the mail settings, push later, bell in the panel — done (D-117).**
- **OQ-4 (ADM-001, DEC-M02-06):** for the pilot, which settings must staff change in the panel? Proposed minimum: staff
  accounts and app settings (collection account, minimum app version, cash limits, timers). Can commission rules and
  service-area maps stay seed-only for R1?
- **OQ-5 (DEC-M02-05):** a re-requested rider re-uses the cancelled delivery row outside the state machine. Accept it as
  is (record a D-row), or model it in `deliveryMachine`? **Answered 2026-12-15: model it in the machine — done (D-116).**
- **OQ-6 (DB-001, ADM-002):** drop the unused legacy tables and columns (`cash_deposits`, `payouts`, the old delivery code
  hashes) or keep them for R2? And are commission override and payout-account verification wanted on the shop page?
- **OQ-7 (X-001):** may I record DEC-M02-01..04 as D-rows in doc 17 now?
- Still open from doc 17: **Q-08** (hosting budget), **Q-12** (collection account), **Q-13** (auto-pause unpaid shops).

## 8. Deployment-phase items (not worked on)

- RPO ≤ 5 min / RTO ≤ 2 h backups (DEC-M02-02, GAP-M02-004): managed PITR or WAL archiving.
- Separate migrate and app database roles on the managed DB (T-06).
- DB roles/grants script (with T-06): the app role cannot UPDATE/DELETE (or TRUNCATE) `order_events`, `delivery_events`,
  `ledger_transactions`, `ledger_entries`, `audit_logs`. No grants script exists in the repo yet (no `GRANT`/`REVOKE`
  in `infra/`, `apps/api/prisma/`, scripts or runbooks). Today append-only is enforced only by row triggers
  (function `qg_forbid_update_delete`, `apps/api/prisma/migrations/20261115052023_init/migration.sql:1483-1497` for
  `audit_logs`, `order_events`, `ledger_transactions`, `ledger_entries`;
  `20261215110000_delivery_events/migration.sql:44-45` for `delivery_events`). Those block UPDATE and DELETE for every
  role, but not `TRUNCATE` (row triggers do not fire on it — the test reset relies on that) nor a table owner dropping
  or disabling the trigger; the grants close both gaps. Tests that the triggers refuse changes:
  `admin-auth.test.ts:269-272`, `integrity-races.test.ts:63-65`, `money.test.ts:203`, `delivery-history.test.ts`.
- k6 runs against staging (6.2), staging server, production alerts (6.3).
- Play Console, signing, testing tracks, real business details in `apps/web/lib/site.ts` (6.4).
- Map tile service for production (D-086). Owner accounts per `docs/runbooks/launch-checklist.md`.

## 9. Fix log

Every check below was run with the exit code captured directly (`pnpm check --force --continue > log 2>&1; echo "EXIT=$?"`).

### Group 1 — API-001, API-004, ADM-002, ADM-003 (+ X-001 earlier)

Commits: `b75f549` feat(shared), `9c24912` feat(api) (migrations `20261215090000_suspension_source`,
`20261215100000_staff_alerts`), `f224982` feat(admin), `ece89cc` feat(mobile); decisions D-113, D-114, D-115.

- Uncached check before the commits: `EXIT=0` · `Tasks: 29 successful, 29 total` · `Cached: 0 cached, 29 total`;
  api `Test Files 44 passed (44)` / `Tests 354 passed (354)`, shared `Tests 244 passed (244)`, api-client 106,
  mobile 30, category-seed 13, design-tokens 27; no skipped tests.
- `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script --exit-code` → `DIFF_EXIT=0`
  (`-- This is an empty migration.`).
- `pnpm format:check` → only `app.json` (X-002, untracked, waits for the Phase G approval).
- Fail-first proof: with the order-cancel call disabled, the two cancel tests fail (`Tests 2 failed | 1 passed`).
- Uncached check again on the committed code (after the commit hooks formatted it): `EXIT=0` ·
  `Tasks: 29 successful, 29 total` · `Cached: 0 cached, 29 total`; api `Tests 354 passed (354)`.

### Group 2 — API-002, API-005, OQ-5

Commits: `d1de00f` feat(shared), `76fb199` feat(api) (migration `20261215110000_delivery_events`), `aa66b11`
feat(admin); decision D-116.

- `delivery-history.test.ts`: `EXIT=0`, `Tests 7 passed (7)`. Fail-first proof: with the `delivery_events` write turned
  off, `EXIT=1`, `Tests 7 failed (7)`; the real code was restored.
- Uncached check before the commits: `EXIT=0` · `Tasks: 29 successful, 29 total` · `Cached: 0 cached, 29 total`;
  api `Test Files 45 passed (45)` / `Tests 361 passed (361)`, shared `Tests 245 passed (245)`, api-client 106,
  mobile 30, category-seed 13, design-tokens 27; no skipped tests.
- `prisma migrate diff … --exit-code` → `DIFF_EXIT=0`. `pnpm format:check` → only `app.json` (X-002).
- Dev DB: the first apply failed on a type mismatch in the backfill join (`uuid = text`); Prisma had left an empty
  `delivery_events` table (0 rows). It was dropped, the migration marked rolled back, the join fixed (`::text`) and the
  migration wrapped in `BEGIN`/`COMMIT`; the second apply passed (backfill 0 rows: the dev outbox held no delivery events).
