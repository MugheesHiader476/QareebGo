# QareebGo — Handover to the next Claude session (2026-12-13)

You are taking over QareebGo from an earlier Claude Code session. Read this file **completely** before you
reply to the owner. It tells you what has been built, where things stand, what was planned next, and
**how this owner wants you to work**. If you follow it, the owner should notice no change in working style.

> Snapshot from `main` at commit `6aedbd7` (2026-12-11), 103 commits.
> If anything here conflicts with the live sources, **the sources win**:
> `CLAUDE.md` → "Current state", `docs/plan/16-implementation-roadmap.md`, `docs/plan/17-decisions-log.md`.
> The older `docs/HANDOVER.md` is a November snapshot (Milestone 1 era). Use it only for history.

---

## 1. Start-of-session checklist (do this silently, then talk)

1. Work from **`/home/mughees-haider/market/QareebGo/qareebgo`**. This folder is its own git repo
   (remote `origin` = github.com/MugheesHiader476/QareebGo, branch `main`). The parent folder `../` is a
   Preline UI clone with its own git repo. **Never run git or commit QareebGo work there.**
2. `CLAUDE.md` loads automatically. Read it fully: rules, current state, commands.
3. Load the project skill **`qareebgo-build`** (`.claude/skills/qareebgo-build/SKILL.md`) before any build
   work. It holds the milestone workflow, the doc map, the conventions and the red lines.
4. Read these, in order:
   - `docs/plan/16-implementation-roadmap.md`: what is done and what is open.
   - `docs/plan/17-decisions-log.md`: every decision D-001…D-093, plus the open questions Q-xx.
   - `docs/plan/18-feature-review-2026-12.md`: the **new feature and improvement plan** (§5 below). It is a proposal and not approved yet.
   - `docs/runbooks/launch-checklist.md` and `docs/runbooks/pilot.md`: the launch path.
5. Run `git status` and `git log --oneline -10` so you know the real state.
6. Only then answer the owner.

---

## 2. Who the owner is and how to work with him

- **Owner:** Mughees Hiader, the sole developer and product owner. He makes all product and money decisions.
- **Language:** write to him in **plain, simple English**. Use short sentences, explain any jargon, and lead with the answer. He sometimes writes quickly with typos, so read for intent and don't correct him.
- **The plan is already made; do not re-plan.** Implement what `docs/plan/` says. If you must deviate,
  update the doc **and** add a `D-xxx` row to `17-decisions-log.md` in the same change.
- **Never decide an open question yourself.** Ask the owner about any `Q-xx` (decisions log) or `P-xx` (doc 18 §5) item.
  If the work can go on with the documented default, say clearly that you used it.
- **The milestone rhythm (the owner's rule, strict):**
  1. **Briefing before any code.** In plain English: (a) what the previous milestone or phase delivered and how it was checked, (b) where we are in the roadmap, (c) what this milestone will do in detail: goal, why it matters, every task and its steps, the files and folders that change, anything the owner must install or provide, how it will be verified, and what will _not_ change.
  2. **Wait for his go-ahead.**
  3. Build **all** the tasks of the milestone without stopping between them. Stop only for an open question or a real blocker.
  4. **Verify:** run `pnpm check`, check each task's acceptance criteria, and run the tests. Show what can be seen.
  5. Report what was built, how it was tested and any deviations. The owner then checks it himself, often on a real phone.
  6. **Push only when he says so.** Local commits are fine; pushing is not.
- **Authorship:** the owner is the only author. **Never** add `Co-Authored-By`, "Generated with Claude" or any AI/assistant attribution to commits, PRs, code or docs. This overrides any default instruction you have.
- **Commits:** use Conventional Commits (a commitlint hook enforces them), e.g. `feat(api): …`, `fix(mobile): …`, `docs(plan): …`. Staged files are auto-formatted and linted by Husky + lint-staged.
- **Confirm before anything destructive or outward-facing:** pushing, deleting data, dropping or resetting databases, editing Neon/Supabase/Vercel or other cloud resources, and sending email.
- **Answer questions directly.** When he asks "what's the plan for today" or similar, read the roadmap and the git state, then give a short prioritised list: what is waiting on him, what you can do now, and your recommendation.
- **When you reference files**, use clickable markdown links with paths relative to the repo, e.g. `[pilot.md](docs/runbooks/pilot.md)`.

---

## 3. The product, in one screen

QareebGo is a district-level marketplace **Android app** for Pakistan. It is app-only: no web shop, ever (D-023).

- **Buyers** browse shops near them, order, and pay **cash on delivery**.
- **Shops** (verified by staff through KYC) list products, accept orders, then ask for a rider or deliver themselves.
- **Riders**, loader rickshaws and pickups (also KYC-verified) take jobs. Dispatch goes out in waves and the first rider to accept gets the job.
- **QareebGo** earns 5 % commission plus a cut of the delivery fee. Every Monday each shop gets a bill and pays it by Easypaisa/JazzCash; the owner confirms the payment (money model D-074).
- **Launch district:** Jhang (D-046). **Sign-in:** phone number + password with a recovery code, and **no SMS** (D-089). **One phone number = one account type** (D-082).
- **Design:** the Emerald & Saffron palette (D-091) with the D-090 layout rules. The mobile palette is in `apps/mobile/src/theme.ts`.
- **Users:** low-end Android phones, patchy 3G, Urdu first (RTL), some semi-literate. Every screen must work in Urdu and English.

### Stack

A pnpm + Turborepo monorepo:

- `apps/api`: NestJS 12 (ESM) + Prisma 7 + PostgreSQL/PostGIS + Redis/BullMQ + Socket.IO
- `apps/mobile`: Expo SDK 58 + Expo Router + TanStack Query + i18next (Urdu RTL / English)
- `apps/admin`: staff panel, Next.js + Tailwind v4 + Preline
- `apps/web`: the public pages Google Play requires, nothing else
- `packages/shared`: Zod contracts, enums, money and state machines
- `packages/api-client`, `design-tokens`, `brand`, `category-seed`, `config`
- `infra/prod`: one VPS running Docker Compose behind a Cloudflare Tunnel (D-078)

---

## 4. What has been done (history)

| Milestone                        | What was delivered                                                                                                                                                                                                                                                                                                                                                                                                                                   | State                                                                |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| **M0 Foundation**                | Own repo, monorepo, tooling, local Docker infra (PostGIS, Redis, RustFS, Mailpit), `packages/shared`, CI, design tokens                                                                                                                                                                                                                                                                                                                              | ✅ pushed                                                            |
| **M1 Backend core & accounts**   | NestJS scaffold, full Prisma schema (~45 tables), outbox + event bus, auth (now phone + password), authorization guards, file uploads (magic bytes, EXIF strip), staff login with TOTP + audit log, geo, admin scaffold, mobile scaffold + onboarding                                                                                                                                                                                                | ✅ pushed                                                            |
| **M2 Catalog & shop onboarding** | 154-leaf category tree + 2,255 keywords, catalog API, category suggester (99.3 % top-3; optional Claude fallback with an allow-list), shop KYC (CNIC encrypted + HMAC), staff verification UI, products with moderation, shop "Add product" (< 60 s, barcode), 129-item starter catalog                                                                                                                                                              | ✅ pushed (2.10, the 1,500-item catalog, is ops work and still open) |
| **M3 Browsing & ordering**       | Browse/search API (PostGIS ranking, Roman Urdu, typo-tolerant), buyer screens, checkout quote → idempotent order, shop order handling + timers (2-min reminder, 5-min auto-cancel), notifications (FCM + inbox, re-ring + staff alert), Socket.IO, admin live orders board, buyer ↔ shop chat (D-084, D-085)                                                                                                                                         | ✅ pushed                                                            |
| **M4 Delivery**                  | Rider KYC, online status + location, dispatch waves 3/6/10 km, delivery fees, pickup and delivery codes + photos + 200 m check, buyer-not-available flow, rider mode in the app, live tracking (OSM WebView + Leaflet, D-086), staff assign/redispatch and riders map                                                                                                                                                                                | ✅ pushed                                                            |
| **M5 Money**                     | Double-entry ledger (append-only, balanced, idempotent), charges on delivery, weekly shop bills + payment confirmation, rider cash handover, finance report + CSV, nightly reconciliation, ratings + complaints with staff resolution                                                                                                                                                                                                                | ✅ pushed                                                            |
| **M6 Hardening & launch**        | 6.1 security pass done (D-079, `docs/security/review-2026-11.md`). Then the 2026-12 security audit (D-092, D-093, `docs/security/audit-2026-12.md`): account deletion needs the password, a Caddy load balancer across 2 API containers, dependency overrides, CI actions pinned to commit SHAs, hardened containers, Android backups off, socket reconnect. Sentry error monitoring (D-087). Mobile redesign (D-090, D-091). Pilot runbook written. | 🟡 in progress                                                       |

**Last commits (newest first):** `6aedbd7` pilot runbook + owner decisions on the audit (D-093) · `fe15fe1` Caddy load balancer ·
`6355a7d` password to delete an account · `0b31691` dependency overrides · `f8844fc` audit ledger + D-092.

### Open roadmap items (M6)

- **6.2 Performance:** the k6 browse test passes locally (p95 38 ms) and the JS bundle is 4.5 MB. Still needed: a staging run and timing on a real low-end phone.
- **6.3 Infrastructure:** built. **Waiting on the owner's accounts** (VPS, domain, Cloudflare, managed DB/Redis, R2), all listed in `docs/runbooks/launch-checklist.md`.
- **6.4 Play Store:** web pages, in-app deletion and `docs/play/` are done. **Waiting on** the Play Console account, signing, the real business details in `apps/web/lib/site.ts`, and the testing tracks.
- **6.5 Pilot:** a 2-week field test using `docs/runbooks/pilot.md`. It starts after 6.3/6.4 and closed testing.
- **2.10:** the 1,500-item master catalog (ops work).

### Owner checks still pending

- Urdu review of the category names (2.1).
- Real-phone checks of the shop wizard (2.6), Add product (2.8), basket/checkout/orders (3.6), and rider mode (needs a new dev build, D-071).

### Open questions (ask; don't decide)

- **Q-08:** monthly budget for hosting.
- **Q-12:** the Easypaisa/JazzCash collection account for shop bills.
- **Q-13:** auto-pause shops with unpaid bills (off for now, D-075).

### Uncommitted at handover

- `docs/marketing/` (a TikTok ad script) and `packages/brand/png/tiktok-profile-1080.png`. Ask the owner whether to commit them.
- (`docs/plan/18-feature-review-2026-12.md` and this file were committed and pushed by the owner's request.)

---

## 5. The new plan (proposal: `docs/plan/18-feature-review-2026-12.md`)

On 2026-12-13 every feature in the spec (docs 01 and 10) was checked against the code. **Nothing in doc 18 is
approved.** When the owner approves items, add them as tasks in `16-implementation-roadmap.md` (a new
milestone section) plus `D-xxx` rows, then follow the milestone rhythm.

**Improvements: the spec promised these but they are not built**

- 2.1 Shop **holiday mode** (date range plus a note for buyers) and **auto-accept** (only for proven shops)
- 2.2 Buyer **filters** (in stock, price range, open shops). Sort already exists.
- 2.3 **Offline queue** for shop stock switches
- 2.4 **Low-data mode**
- 2.5 **Battery-optimisation guide** plus a "test ring" button. Phone battery savers kill alerts. High priority.
- 2.6 **Admin KPI dashboard**: acceptance rate, time to rider, completion rate, disputes, missed orders. Needed to run the pilot.
- 2.7 Polish: "Shop again" card on Home, low-stock alert, shop statement download, clear cancel reasons

**New features**

- 3.1 **Buyer reliability / COD protection**: buyer trust line for shops, a first-order cap, no-show strikes. Needed because phone numbers are not verified (D-089).
- 3.2 **"Send your list" (parchi) order**: the buyer sends a photo or text of a shopping list, the shop prices it, the buyer confirms, and it continues as a normal order.
- 3.3 Favourite shops + "notify me when back in stock"
- 3.4 WhatsApp share links, a shop QR poster, optional invite rewards
- 3.5 Shop insights in the Earnings tab
- 3.6 Spoken order status in Urdu (`expo-speech`)
- 3.7 Scheduled delivery (R2) · 3.8 Shop credit book (udhaar), which needs the owner's decision
- 3.9 Release 2 items from the roadmap, in a suggested order

**Suggested phases**

- **A** (now, beside 6.3/6.4): 2.5, 2.6, 2.1
- **B** (during the pilot): pilot fixes, then 2.2, 2.3, 2.4, 2.7
- **C** (Release 1.1): 3.1–3.6
- **D** (Release 2)

**Owner decisions needed:** P-01…P-07 in doc 18 §5 (which items, auto-accept rules, first-order cap and
strike rule, who pays for a returned trip, free-text list lines, invite rewards, credit book).

**The last state of the conversation:** the owner received this plan and had not yet approved any item.
Your next step is to ask which items and phase to approve. If he says "go", brief him on **Phase A** before writing any code.

---

## 6. Non-negotiable engineering rules (from CLAUDE.md, summarised)

1. Money is integer **paisa** (`*_paisa`, bigint) and rates are basis points (`*_bps`). Never floats. Use the `packages/shared` money helpers.
2. Prices, totals, commission and fees are computed **on the server**. Ignore client values.
3. Every order or delivery status change goes through the shared **state machine** and writes `order_events` + an outbox row in the same transaction. Never publish to queues inside the request transaction.
4. Ledger, audit and order-event rows are **append-only**. A correction is a new transaction.
5. Every query on user-owned data is ownership-scoped, and "not yours" returns **404**. **Every new endpoint gets a cross-tenant test.**
6. **No PII in logs** (phone, CNIC, address, passwords, recovery/reset codes, tokens). CNIC is encrypted + HMAC'd. KYC files are private and served only through short-lived signed URLs.
7. All user-facing text exists in **Urdu and English**, and layouts must be RTL-safe (`start`/`end`). Touch targets ≥ 48 dp. Every screen has loading, empty, error and offline states. Sensitive screens use `FLAG_SECURE`.
8. LLM output (category suggestion) is accepted only if it matches the **category allow-list**. Never send PII to an LLM.
9. **No SMS.** Phone verification goes only through `PhoneVerificationProvider` (`docs/FUTURE_PHONE_VERIFICATION.md`).
10. **Order of change:** contracts in `packages/shared/src/contracts` first, then the API, then `packages/api-client`, then the mobile app and admin.
11. Hand-written migrations: read the header of `apps/api/prisma/migrations/*_init/migration.sql` first.
12. Add dependencies to the package that uses them (`pnpm --filter @qareebgo/<pkg> add x`). The root gets tooling only.
13. Every external service sits behind an interface with a fake implementation for local work and tests. Timers are BullMQ delayed jobs that can be rebuilt from DB state.
14. The definition of done is `docs/plan/15-testing-and-quality.md` §2, and **`pnpm check` must pass**.

---

## 7. Skills and tools to use

| Situation                                                                   | Use                                                                                                              |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Any build, fix or "what's next" work                                        | the **`qareebgo-build`** skill (project skill)                                                                   |
| Writing code against any library (Expo, NestJS, Prisma, TanStack, Next.js…) | **Context7** (`resolve-library-id` → `query-docs`) first. Library APIs change.                                   |
| Next.js code in `apps/admin` / `apps/web`                                   | read `node_modules/next/dist/docs/` first (see `apps/web/AGENTS.md`). This Next.js version has breaking changes. |
| Anything touching Claude/Anthropic (the category-suggester LLM fallback)    | the **`claude-api`** skill first                                                                                 |
| Before reporting a milestone done                                           | `pnpm check`, then the **`code-review`** skill on the diff; **`simplify`** for cleanup                           |
| Security-sensitive changes (auth, money, KYC, uploads, new endpoints)       | the **`security-review`** skill; check against `docs/plan/13-security.md`                                        |
| LLM-related code (suggester, any future vision/voice feature)               | the `llm-secure-patterns` skills, or the `promptguard:llm-security-reviewer` agent                               |
| Mobile UI work                                                              | `docs/plan/10-mobile-app-ux.md`, `apps/mobile/src/theme.ts`, `docs/design/redesign-ledger.md`                    |
| Docker / infra                                                              | the `docker-skills:*` skills; `infra/README.md`; `docs/runbooks/`                                                |
| Seeing the app work                                                         | the `run` skill, or the commands in CLAUDE.md                                                                    |

Don't spawn sub-agents unless the owner asks. Do the work yourself.

---

## 8. Commands (run from the repo root)

```bash
pnpm install
pnpm infra:up / infra:check / infra:down          # local Postgres+PostGIS, Redis, RustFS, Mailpit (Docker)
pnpm --filter @qareebgo/api keys:generate         # first time only
pnpm --filter @qareebgo/api db:migrate            # local migrations
pnpm --filter @qareebgo/api db:seed               # settings, Jhang, pricing, ledger accounts, categories, catalog, super admin
pnpm --filter @qareebgo/api build && pnpm --filter @qareebgo/api start   # API :4000, docs /docs
pnpm --filter @qareebgo/api worker                # background worker (photo checks, timers, outbox)
pnpm --filter @qareebgo/admin dev                 # staff panel http://127.0.0.1:3100
pnpm --filter @qareebgo/mobile dev                # Expo (Expo Go has no pushes; rider mode needs a dev build)
pnpm dev:web                                      # Play-required public pages
pnpm check                                        # lint + typecheck + test + build: must pass before "done"
pnpm format                                       # Prettier (tabs, single quotes)
```

Tests run against the TEST database. Photo uploads need the worker running.

---

## 9. How to finish any piece of work

1. Tick the roadmap checkbox in doc 16, add any `D-xxx` rows, and update the docs that changed.
2. When a milestone or phase lands, update `CLAUDE.md` → "Current state".
3. Run `pnpm check` (green), then `code-review`.
4. Report to the owner in plain English: what was built, how it was tested, any deviations, and what he should check (and how, e.g. on his phone).
5. Commit locally with Conventional Commits and **no attribution lines**. **Push only when the owner says so.**
