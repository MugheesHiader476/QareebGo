# 17 — Decisions Log & Open Questions

Format: each decision has an id, status (`Accepted`, `Proposed`, `Superseded by D-xxx`),
the choice, and why. Add new entries at the bottom; never delete old ones.

## Decisions

| ID | Decision | Status | Why |
|----|----------|--------|-----|
| D-001 | Modular monolith API (NestJS) + separate worker process | Accepted | Small team, strong consistency for orders & money; extract services later |
| D-002 | One Android app with Buyer / Shop / Rider modes (not three apps) | Accepted | One listing, one codebase, users often hold several roles; rider location uses a foreground service only during jobs |
| D-003 | React Native + Expo (EAS Build + EAS Update) | Accepted | TypeScript shared with backend; OTA fixes without Play review |
| D-004 | PostgreSQL + PostGIS as the only system of record; Redis is disposable | Accepted | Geo queries, transactions, ledger integrity |
| D-005 | Phone + SMS OTP for app users; email + password + TOTP for admins | Accepted | Rural users; SIMs are CNIC-registered |
| D-006 | Manual admin KYC in R1 (CNIC, selfie, shop/vehicle photos, GPS) | Accepted | No NADRA integration needed to launch; interface ready for automation |
| D-007 | Single-shop basket in R1 | Accepted | One order = one shop = one delivery; simpler UX and fees |
| D-008 | Cash on Delivery only in R1; platform collects via riders, weekly payouts | Accepted (pending Q-05) | Rural cash economy; commission collected automatically |
| D-009 | Money as integer paisa; double-entry ledger; commission snapshotted per item | Accepted | Exact reconciliation, auditable |
| D-010 | Dispatch = broadcast waves, first-accept-wins, riders may ignore freely | Accepted | Matches owner's requirement "riders can pick or ignore" |
| D-011 | Category suggestion: deterministic first, LLM only as validated fallback | Accepted | Cheap, fast, safe against prompt injection |
| D-012 | Hosting: AWS `me-central-1` default, final choice after latency test from district | Proposed | Lowest expected latency; confirm with measurement |
| D-013 | Cloudflare in front + R2 for files | Accepted | WAF/CDN, no egress fees |
| D-014 | Distance = haversine × road factor in R1, OSRM in R2 | Accepted | Avoid paid APIs early |
| D-015 | Existing `qareebgo` Next.js site becomes `apps/web`; admin is a separate Next.js app on its own subdomain | Superseded by D-023 (web part) | Reuse brand & Preline; isolate admin |
| D-016 | Prisma ORM with raw SQL for PostGIS/search | Accepted | Productivity; raw SQL where needed |
| D-017 | Default commission 5 % of items, 15 % of delivery fee; fee table per vehicle | Proposed | Placeholder numbers; tune with local market (Q-02, Q-03) |
| D-018 | Product name is **QareebGo** everywhere (Play Store, app, web, SMS sender). Logo redrawn as vector with the correct wordmark; assets in `brand/` (→ `packages/brand/` after task 0.2) | Accepted (owner, answers Q-04) | Supplied artwork said "QasbaGo" |
| D-019 | One root `.gitignore` for the monorepo; env files, keystores, Firebase/Play credentials and Expo-generated `android/`/`ios/` are never committed | Accepted | Secrets come from EAS/CI secrets |
| D-020 | The Android app is built natively (Expo/React Native). The Preline web template is a **visual reference only** — not wrapped in a WebView/Capacitor. Preline stays only in the staff admin panel and the legal-pages site | Accepted (owner clarified the template is web-based but the product is an app) | Wrapped web apps are slow on low-end phones and can't reliably do loud order alerts, rider foreground location, offline use or SMS auto-fill |
| D-021 | Shared design tokens package (`packages/design-tokens`) feeds NativeWind (mobile app) and Tailwind v4 (staff admin panel) | Accepted | The app keeps the chosen template's look; colours change in one place |
| D-022 | Brand assets live in `packages/brand` (moved from `brand/` in task 0.2) | Accepted | Every app imports the same logo files |
| D-023 | **QareebGo launches as an Android app only.** No web storefront, ever planned. `apps/web` shrinks to the pages Google Play requires (privacy, terms, delete account, support, download page) in task 6.4; until then its demo pages are only the app's design reference | Accepted (owner) | Owner: "I have to launch only apps" |
| D-024 | Staff admin work (KYC review, deposits, payouts, disputes) happens in a computer-based admin panel (`apps/admin`), not inside the Android app | Accepted (owner) | Big screen for CNIC photos and finance tables; lost staff phones can't expose admin powers |

## Assumptions (correct them if wrong)
- A-01 Launch in **one district in Pakistan**; currency PKR; timezone Asia/Karachi.
- A-02 Android only at launch; iOS later from the same codebase.
- A-03 Urdu and English only (no Punjabi/Sindhi/Pashto UI in R1).
- A-04 Shops are mostly single-owner; staff accounts later.
- A-05 The company can operate a JazzCash/Easypaisa merchant wallet and a bank account for deposits.

## Open questions for the owner
| ID | Question | Affects |
|----|----------|---------|
| Q-01 | Which district (and towns) launch first? Needed for service areas, latency test, SMS operator mix | 04, 14 |
| Q-02 | Commission % you want to charge, and does it differ by category (e.g. groceries vs electronics)? | 09 |
| Q-03 | Local delivery prices today for bike / loader rickshaw / pickup (per trip and per km) | 08 §4 |
| ~~Q-04~~ | ~~Brand name~~ — **answered: QareebGo** (D-018) | branding |
| Q-05 | Have you confirmed (with an accountant/lawyer) that the company may collect cash via riders and pay shops? Otherwise we use a licensed aggregator account | 09 §2 |
| Q-06 | Do you have staff for KYC review and a district office where riders can deposit cash? | 05, 09 |
| Q-07 | Should shops be allowed to use their own delivery boys (SHOP_DELIVERY) from day one? (Plan says yes) | 08 |
| Q-08 | Budget for SMS and hosting per month — decides pilot vs Stage 1 infra | 14 |
| Q-09 | Any categories you do **not** want at all (e.g. medicines, LPG, meat)? | 07 §3 |
