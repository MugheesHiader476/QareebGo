# QareebGo — instructions for Claude

QareebGo is a district-level marketplace app for Pakistan (Android first):
verified shops list products, buyers order (Cash on Delivery), verified riders /
loader rickshaws / pickups deliver, and the platform earns commission.

## The plan is already made — do not re-plan

The full design lives in [`docs/plan/`](docs/plan/00-README.md). Before building
anything, use the **`qareebgo-build`** skill (`.claude/skills/qareebgo-build/`),
which tells you which plan docs to read for the task and the rules to follow.

- Next work item: first unchecked task in [`docs/plan/16-implementation-roadmap.md`](docs/plan/16-implementation-roadmap.md).
- If you must deviate from the plan, update the relevant doc and add a row to
  [`docs/plan/17-decisions-log.md`](docs/plan/17-decisions-log.md) in the same change.
- Open questions for the owner are in `17-decisions-log.md` → ask before deciding them yourself.

## Current state (update this section as milestones land)

- Only the web demo exists: Next.js + Tailwind v4 + Preline at the root of this folder
  (sample catalog, in-memory basket, no backend). See `README.md`.
- This folder is its own git repository (branch `main`, task 0.1 done). It sits inside a Preline UI clone (`../`) on disk — never commit QareebGo work into that parent repository; always run git from this folder.
- Roadmap task 0.2 moves the site to `apps/web` and creates the monorepo.
- Brand: the product name is **QareebGo** (never "QasbaGo"). Logo sources, colours and exports are in `brand/` — read `brand/README.md` before using any logo or brand colour.
- `.gitignore` at this folder's root covers the whole future monorepo; extend it (don't add per-app ignore files) when new tooling appears.

## Target stack (details in docs/plan/03-tech-stack.md)

pnpm + Turborepo monorepo · `apps/api` NestJS + Prisma + PostgreSQL/PostGIS + Redis/BullMQ + Socket.IO ·
`apps/mobile` Expo React Native + Expo Router + NativeWind + TanStack Query + i18next (Urdu RTL / English) ·
`apps/admin` & `apps/web` Next.js + Tailwind v4 + Preline · `packages/shared` Zod schemas, enums, money & state machines.

## Non-negotiable rules

1. Money is integer **paisa** (`*_paisa`, `bigint`); rates in basis points. Never floats. Use `packages/shared` money helpers.
2. Prices, totals, commission and delivery fees are computed **on the server**; client values are ignored.
3. Every order/delivery status change goes through the shared state machine and writes `order_events` + an outbox event in the same transaction.
4. Ledger rows and audit logs are append-only. Corrections are new transactions.
5. Every query on user-owned data is ownership-scoped; "not yours" returns 404. Add a cross-tenant test for every new endpoint.
6. No PII (phone, CNIC, address, OTP, tokens) in logs. CNIC is encrypted + HMAC'd. KYC files are private, served via short-lived signed URLs.
7. All user-facing text exists in Urdu and English; layouts must work in RTL.
8. LLM output (category suggestion) is only accepted if it matches the active category allow-list.
9. Library APIs change: read current docs (Context7 or official docs) before coding against a library. For anything using Claude/Anthropic APIs, load the `claude-api` skill first.

## Commands (web demo today)

```bash
npm ci && npm run dev        # dev server on 127.0.0.1
npm run typecheck && npm run lint && npm run build
```
After task 0.2 these become `pnpm install`, `pnpm dev`, `pnpm turbo lint typecheck test build` — update this section then.

## Next.js-specific rules

@AGENTS.md
