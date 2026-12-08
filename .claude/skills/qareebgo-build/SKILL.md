---
name: qareebgo-build
description: Implement any part of the QareebGo marketplace (API, database, mobile app, admin panel, web, infra) by following the existing master plan in docs/plan instead of re-planning. Use whenever the user asks to build, implement, continue, fix or extend a QareebGo component, roadmap task, screen, endpoint, table, dispatch/ledger/KYC logic, or asks "what's next".
---

# Building QareebGo from the plan

The architecture, schema, API, UX and rules are already decided in `docs/plan/`.
Your job is to implement them faithfully, not to redesign them.

## Workflow — milestone by milestone (owner's rule)

Work proceeds **one whole milestone at a time** (M0, M1, M2 … in `16-implementation-roadmap.md`),
never task-by-task with stops in between:

- **Before the milestone — owner briefing (required before any code):** in plain, simple English tell
  the owner (a) what the previous milestone delivered and how it was checked, (b) where we are in the
  roadmap, and (c) what this milestone will do in detail — goal, why it matters, every task with its
  steps, files/folders that change, anything the owner must install or provide, how it will be verified,
  and what will _not_ change. Then wait for the owner's go-ahead.
- **During the milestone:** implement all its unchecked tasks in order without stopping for approval
  between tasks (still ask if an open `Q-xx` or a real blocker comes up). Commit locally per task with
  Conventional Commit messages if useful, but **do not push**.
- **End of milestone — verify & test:** run `pnpm check`, every task's AC and the milestone's tests;
  demo what can be seen; then report to the owner what was built, how it was tested and any
  deviations, and let the owner check it.
- **Push only after the owner has checked it and says so.** Then move to the next milestone with a new briefing.

For each task inside the milestone:

1. **Pick the task:** the next unchecked `- [ ]` item of the current milestone (respect order;
   _(parallel)_ tasks may go early).
2. **Load only the docs you need** using the map below. Read the sections the task's "Docs" line names.
3. **Check open questions** in `docs/plan/17-decisions-log.md`. If the task depends on an unanswered
   `Q-xx`, ask the user or use the documented default and say so.
4. **Read current library docs** (Context7 / official docs) for any library you touch.
   For Next.js read `node_modules/next/dist/docs/` (see `AGENTS.md`). For Claude/Anthropic API use the `claude-api` skill.
5. **Implement** following the conventions below. Shared types, enums, Zod schemas, money math and
   state machines go in `packages/shared` first, then API, then clients.
6. **Verify** against the task's AC and the Definition of Done (`15-testing-and-quality.md` §2):
   `pnpm check` (Turborepo: lint, typecheck, test, build).
7. **Update the plan:** tick the roadmap checkbox; if anything differs from the docs, edit the doc and
   append a `D-xxx` row to the decisions log; update "Current state" in `CLAUDE.md` when a milestone lands.

## Doc map

| Working on                                                        | Read                                            |
| ----------------------------------------------------------------- | ----------------------------------------------- |
| Anything (first time in a session)                                | `00-README.md` (glossary), `02-architecture.md` |
| Features / scope questions                                        | `01-product-requirements.md`                    |
| Choosing or configuring a library                                 | `03-tech-stack.md`                              |
| Tables, migrations, indexes, seeds                                | `04-database.md`                                |
| Login, tokens, roles, KYC, admin auth                             | `05-auth-and-identity.md`                       |
| Endpoints, errors, pagination, sockets                            | `06-api-spec.md`                                |
| Categories, master catalog, suggestion, search, moderation        | `07-catalog-and-categories.md`                  |
| Order/delivery states, dispatch, fees, tracking, proofs, disputes | `08-orders-and-delivery.md`                     |
| Commission, COD, ledger postings, deposits, payouts, reports      | `09-payments-commission-ledger.md`              |
| Any mobile screen                                                 | `10-mobile-app-ux.md`                           |
| Any admin page                                                    | `11-admin-panel.md`                             |
| Push / inbox (no SMS — D-089)                                     | `12-notifications.md`                           |
| Security controls                                                 | `13-security.md`                                |
| Deploy, load balancing, caching, scaling, monitoring              | `14-infrastructure-and-scaling.md`              |
| Tests                                                             | `15-testing-and-quality.md`                     |

## Conventions (summary — docs are authoritative)

- **Monorepo:** `apps/{api,mobile,admin,web}`, `packages/{shared,api-client,config,category-seed,design-tokens,brand}`, `infra/`. Package names `@qareebgo/<folder>`.
- **App only:** QareebGo ships only as an Android app (D-023). Never add buying/selling features to `apps/web` — it is only the design reference now and Play-required legal pages later. The app is native (Expo); never import Preline or web components into `apps/mobile` — convert per `10-mobile-app-ux.md` §0. Staff admin work lives in `apps/admin` (D-024).
- **API module boundaries:** a module only touches its own tables (table ownership in `02-architecture.md` §2); cross-module = exported service or domain event.
- **IDs:** UUIDv7. **Money:** `bigint` paisa, `*_paisa`. **Rates:** `*_bps`. **Time:** UTC in DB, `Asia/Karachi` in UI.
- **Errors:** `{ error: { code, message, details, requestId } }`; 404 for not-found _and_ not-yours; 409 for state conflicts.
- **Idempotency-Key** on order creation, offer accept, deposits, payouts, refunds.
- **Transactions:** state change + `order_events` + outbox row together; never publish to queues inside the request transaction.
- **Timers** are BullMQ delayed jobs that can be re-created from DB state (`timers.reconcile`).
- **Every external service** behind an interface with a fake implementation for local/tests.
- **Mobile:** strings via i18next (`ur` default, `en`), RTL-safe styles (`start`/`end`, not `left`/`right`), touch targets ≥ 48 dp, loading/empty/error/offline states, `FLAG_SECURE` on recovery-code / reset / delivery-code / KYC screens.
- **Formatting:** Prettier with tabs and single quotes (matches existing code).
- **Brand:** name is always "QareebGo". Use logo files and colours from `packages/brand/` per `packages/brand/README.md`; never the archived "QasbaGo" image.
- **Git hygiene:** new tooling outputs, generated folders or secret files get a rule in the root `.gitignore` in the same change.
- **Authorship:** the owner (Mughees Hiader) is the only author. No `Co-Authored-By` lines or AI attribution in commits or PRs — ever.

## Red lines (stop and ask if a request conflicts with these)

- Floats for money, client-trusted prices, or editing/deleting ledger, audit or order-event rows.
- Logging phone numbers, CNIC, passwords, recovery/reset codes, tokens or addresses; public URLs for KYC files.
- Sending SMS or adding an SMS provider (D-089) — phone verification only through `PhoneVerificationProvider` (`docs/FUTURE_PHONE_VERIFICATION.md`); never set `phone_verified_at` outside `PhoneVerificationPolicy`.
- Endpoints without ownership checks and a cross-tenant test.
- Accepting LLM output that isn't validated against the category allow-list, or sending user PII to an LLM.
- Committing QareebGo work into the parent Preline repository (`../`).
