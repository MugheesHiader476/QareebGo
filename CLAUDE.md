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

- **M0 Foundation done** (tasks 0.1–0.7). Working packages: `packages/config` (lint/format/tsconfig presets),
  `packages/shared` (money, commission, delivery fee, vehicle rules, order/delivery state machines, Urdu text,
  phone/CNIC, Zod schemas — 119 tests), `packages/design-tokens` (template colours + phone type scale → NativeWind
  and Tailwind), `packages/brand`. Local services in `infra/docker` (`pnpm infra:up`). CI in `.github/workflows/ci.yml`.
- Not built yet: `apps/api`, `apps/admin`, `apps/mobile` (M1). `apps/web` is only the old demo / design reference
  until task 3.2; task 6.4 turns it into the Play-required legal pages. It is **not a product**.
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
6. No PII (phone, CNIC, address, OTP, tokens) in logs. CNIC is encrypted + HMAC'd. KYC files are private, served via short-lived signed URLs.
7. All user-facing text exists in Urdu and English; layouts must work in RTL.
8. LLM output (category suggestion) is only accepted if it matches the active category allow-list.
9. Library APIs change: read current docs (Context7 or official docs) before coding against a library. For anything using Claude/Anthropic APIs, load the `claude-api` skill first.

## Commands (from this folder)

```bash
pnpm install                 # all workspaces
pnpm check                   # lint + typecheck + test + build via Turborepo
pnpm format                  # Prettier on the whole repo (format:check in CI)
pnpm infra:up                # start Postgres+PostGIS, Redis, RustFS, Mailpit (needs Docker Desktop)
pnpm infra:check             # prove each local service works · infra:down / infra:reset / infra:logs
pnpm dev:web                 # old demo / design reference on 127.0.0.1
pnpm --filter <package> <script>   # e.g. pnpm --filter @qareebgo/shared test
```

Add dependencies to the package that uses them (`pnpm --filter @qareebgo/shared add x`), never to the root except
tooling (`pnpm add -Dw`). Only `esbuild` may run install scripts (`allowBuilds` in pnpm-workspace.yaml).

## Next.js-specific rules (apps/web, apps/admin)

@apps/web/AGENTS.md
