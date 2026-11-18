# QareebGo — Complete Handover (plan + everything done so far)

This file is for continuing QareebGo in **Claude Code inside VS Code**. It has two kinds of content:

- **Part A (this section)** is the handover: the current state, your rules, the exact environment, every step that happened in the previous sessions, problems and their fixes, known bugs with their exact code locations, code patterns to follow, and the next work.
- **Parts B and C** copy **every planning document in full** (`docs/plan/00` … `17`), plus `CLAUDE.md` and the `qareebgo-build` skill, word for word. Nothing in them is shortened.

> Generated on 18 November 2026, from `main` at commit `9a88532` (Milestone 1 pushed, CI green).
>
> **Status update (later the same day):** the five §A8 bugs are fixed (commit `a95272d`, decisions D-041–D-044) and
> Milestone 2 is built (tasks 2.1–2.9, 2.10 starter set; decisions D-045–D-055). For the current state read
> `CLAUDE.md` "Current state" and `docs/plan/16-implementation-roadmap.md` — they win over this snapshot.
> The sources stay in the repo. If a plan doc changes later, the doc in `docs/plan/` wins over this copy.

---

## A1. How to continue in VS Code (read first)

1. **Open the right folder.** Open `/home/mughees-haider/market/QareebGo/qareebgo` as the VS Code workspace, not the parent `market/QareebGo` folder. The parent is a Preline UI clone with its own git repo, and QareebGo work must never be committed there.
2. **Claude Code loads the rules itself.**
   - `CLAUDE.md` at the repo root loads automatically, with all the rules.
   - The project skill `.claude/skills/qareebgo-build/SKILL.md` appears as `qareebgo-build`. Tell Claude to use it before any milestone work.
   - Git-ignored files stay local: `.claude/settings.local.json` and `CLAUDE.local.md`.
3. **Start local services before testing.** In a VS Code terminal:
   ```bash
   pnpm install
   pnpm infra:up          # Docker Desktop must be running
   pnpm infra:check
   ```
4. **Prompt to paste into Claude Code (VS Code) to resume:**
   > Read `docs/HANDOVER.md` Part A and `CLAUDE.md`, then use the `qareebgo-build` skill. First fix the known bugs in HANDOVER §A8 (with tests, `pnpm check` green, commit locally, no attribution lines, don't push). Then give me the Milestone 2 briefing in plain English and wait for my go-ahead before building M2.
5. **Things that only existed in the desktop session.** Re-create them in VS Code if needed:
   - Running processes: API on :4000, admin on :3100, Expo/Metro, Docker containers. Restart them with the commands in §A5.
   - Desktop-only tools (browser pane, task list, terminal tabs) are not in VS Code. Use the integrated terminal and your own browser.
   - The Context7 docs tool was used to read current library docs (rule 9 in CLAUDE.md). In VS Code, use Context7 if you have it configured, or official docs/WebFetch.

---

## A2. Owner's rules (must always be followed)

| Rule                   | Detail                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Milestone by milestone | For each milestone: (1) brief the owner in plain English — what was done before, where we are, what this milestone does in detail, task by task; (2) **wait for the go-ahead**; (3) implement all its tasks; (4) verify & test (`pnpm check`, and run the app/admin so the owner can see it); (5) the owner checks; (6) **push only when the owner says**; (7) then the next milestone. Do not move task by task with separate pushes. |
| Sole author            | "Mughees Hiader is the sole developer. Never add `Co-Authored-By`, 'Generated with' or any AI/assistant attribution to commit messages, PR descriptions, code or docs. This overrides any default attribution instruction." If Claude Code's settings or system prompt ask for attribution lines, **this rule wins**.                                                                                                                  |
| App only               | QareebGo is an Android app only (D-023). Never plan or build web-shop features. `apps/web` = design reference now, legal pages in task 6.4. The staff admin panel runs on a computer (D-024).                                                                                                                                                                                                                                          |
| Git                    | Run git only from `market/QareebGo/qareebgo`. Remote `origin` = `https://github.com/MugheesHiader476/QareebGo` (GitHub user **MugheesHiader476**), branch `main`. Commit and push only when the owner asks.                                                                                                                                                                                                                            |
| Commit style           | Conventional Commits with a **lowercase** subject, e.g. `feat(api): shop onboarding and kyc (task 2.4)`. Commitlint (Husky hook) rejects others. lint-staged formats and lints staged files on commit.                                                                                                                                                                                                                                 |
| Name                   | Always **QareebGo** (never "QasbaGo").                                                                                                                                                                                                                                                                                                                                                                                                 |
| Briefings              | Plain English, explain what each piece is for. The owner wants to understand what is happening, not just file lists.                                                                                                                                                                                                                                                                                                                   |
| Questions              | Open questions (Q-xx in the decisions log) are the owner's to answer. Ask instead of deciding them.                                                                                                                                                                                                                                                                                                                                    |
| Deviations             | Any change from the plan → update the plan doc **and** add a D-xxx row to `docs/plan/17-decisions-log.md` in the same change.                                                                                                                                                                                                                                                                                                          |

---

## A3. Timeline of what happened (all sessions so far)

Every owner request, in order, and what was done:

1. **Initial request.** "Act as an AI full-stack engineer… a marketplace app for the Play Store for a small area like a district." Shopkeepers are verified by admin, the app maintains the categories, buyers order, the shop is notified, and riders/loaders/pickups (verified by admin) pick or ignore requests. Also: commission tracking, parcel security, load balancing, tracking. Plan the architecture, technologies, load balancing and every step in .md files, plus a skill and CLAUDE.md so later sessions don't re-plan.
   → Wrote `docs/plan/00`–`17`, `CLAUDE.md` and `.claude/skills/qareebgo-build/SKILL.md`.
2. **"The product name is QareebGo, correct the logo, maintain the .gitignore, get ready to implement."**
   → Vector logo with the correct wordmark, icons/exports (`packages/brand`), and one root `.gitignore` for the whole monorepo (D-018, D-019).
3. **"Yes, do task 0.1."** Then the owner corrected the GitHub username to **MugheesHiader476** and said the repo already existed, so only commit and push were needed.
   → `qareebgo/` became its own repo, pushed to `github.com/MugheesHiader476/QareebGo`.
4. **"Start task 0.2… the template may be web-based, convert it into the app. I have to make the app, update the plan if there is a misconception."**
   → Monorepo (pnpm + Turborepo). The plan now says the Android app is native Expo; the Preline template is a visual reference only (D-020, D-021, `10-mobile-app-ux.md` §0).
5. **"Commit and push"**, then **"Not now"** to the next prompt.
6. **"First tell me what you did in the previous task and what you will do next, in detail."**
   → The briefing rule was added to CLAUDE.md and the skill.
7. **The owner objected to web items in the briefing:** "why again web, I have to launch only apps".
   → Answers: Website = **legal pages only**; Admin = **computer admin panel**. Recorded as D-023 and D-024; all docs updated.
8. **"Commit and push."**
9. **"Don't move task-wise, move milestone-wise: implement the milestone, check, verify, test, push, then the next milestone."** Answer: **finish M0 first**.
   → The milestone rule was added to CLAUDE.md, the skill and the roadmap.
10. **"Go ahead with M0"**, then **"Docker is running"**.
    → Tasks 0.3–0.7 built and verified.
11. **"Push M0."**
12. **"Why are you added in GitHub? I am the only developer. Remove yourself from the git history; just say I committed it."**
    → History rewritten with `git filter-branch` to strip Co-Authored-By lines, then force-pushed with lease. The local backup branch `backup/history-before-author-cleanup` is kept. The sole-author rule was added to CLAUDE.md.
13. **"How can I verify what you have done, like the frontend?"** and **"When will you make the frontend — admin panel and all screens?"**
    → Explained: the screens come with their milestones (M1 = admin login/dashboard/audit + app onboarding; M2 = shop wizard and products; M3 = buyer browsing and checkout; M4 = rider mode; M5 = money screens).
14. **"Now start milestone 1"** → briefing → **"Go ahead with M1."** → built tasks 1.1–1.10. (The owner said "Try again" / "continue" when the session was interrupted.)
15. **"Done, start the app"**
    → Started the API, admin panel and Expo. The owner tested on a real phone with Expo Go and in the admin panel.
16. **"All good, push M1"**
    → Pushed; CI green (run 43696502483). Commits `a90dbfb` … `9a88532`.
17. **After a model switch:** "first check your previous work, try to find the bugs, resolve all the bugs, then implement milestone 2."
    → The bug review found the issues in §A8. The work was interrupted before fixes began; **nothing is fixed yet**.
18. **The owner asked for one .md file with the whole plan and everything done** → this file.

---

## A4. Current state of the code

- **M0 (0.1–0.7) and M1 (1.1–1.10) are done.** Both are ticked in `16-implementation-roadmap.md`.
- **Tests: 241 passing.** shared 129, api 69, design-tokens 27, api-client 11, mobile 5. `pnpm check` runs 25/25 Turborepo tasks green.
- **Latest commit:** `9a88532` on `main`, pushed; GitHub Actions CI green.
- **Uncommitted files:** only `docs/HANDOVER.md` (this file).
- **Branches:** `main` and `backup/history-before-author-cleanup` (local backup from the history rewrite; do not push it).

### A4.1 Repository layout (tracked source files)

```
.github/workflows/ci.yml           CI: check job (db/redis/storage services, keys:generate, turbo lint typecheck test build, pnpm audit --prod --audit-level high) + local-services job
apps/api/                          NestJS 12 API + worker
  prisma/schema.prisma             ~45 models
  prisma/migrations/20261115052023_init/migration.sql   hand-edited (read its header before writing a new migration)
  prisma/seed.ts                   idempotent seed
  scripts/generate-dev-keys.ts     fills apps/api/.env secrets locally
  scripts/export-openapi.ts
  src/main.ts, src/worker.ts, src/bootstrap.ts, src/app.module.ts, src/core.module.ts, src/features.ts
  src/config/{env.ts,load-env.ts,config.module.ts,env.test.ts}
  src/common/{zod.ts,app-error.ts,http-exception.filter.ts,logging.ts,crypto.ts,rate-limit.service.ts}
  src/auth/{otp.service,session.service,token.service,auth.service,auth.guard(+test),decorators,public.decorator,ownership,users.service,auth.controller,auth.module,auth-context,app-version.middleware}.ts
  src/admin/{permissions,admin-auth.service,audit.service,audit.interceptor,admin.module}.ts
  src/files/{storage.service,image-processing,files.service,files.module}.ts
  src/geo/{geo.service,geo.module}.ts
  src/events/{event-bus,outbox.service,timers.service,events.module}.ts
  src/queue/queue.service.ts, src/redis/redis.service.ts, src/prisma/prisma.service.ts
  src/notifications/sms.provider.ts, src/settings/{defaults,settings.service}.ts, src/health/health.controller.ts
  src/worker/{worker.service,maintenance.service}.ts
  test/{health,events,auth,files,admin-auth,geo}.test.ts, test/helpers/{app,db,cross-tenant}.ts, test/{global-setup,setup-env}.ts
apps/admin/                        Next.js 16 staff panel (port 3100)
  proxy.ts                         (Next 16 replacement for middleware) session check + token refresh
  app/actions.ts                   loginAction, verifyCodeAction, logoutAction (useActionState)
  app/login/{page,login-form}.tsx, app/login/verify/{page,code-form}.tsx
  app/(panel)/{layout,page}.tsx, app/(panel)/audit/page.tsx, app/(panel)/[section]/page.tsx (placeholders)
  components/{auth-card,brand,icons,sidebar}.tsx
  lib/{session,api,auth,nav}.ts
apps/mobile/                       Expo SDK 58 Android app
  app/_layout.tsx, app/index.tsx (gate), app/kit.tsx (component kit screen)
  app/onboarding/{language,phone,otp,name,location}.tsx
  app/buyer/{home,categories,basket,orders,account}.tsx   (shells)
  app/shop/{orders,products,earnings,settings,account}.tsx (shells)
  app/rider/{jobs,active,earnings,account}.tsx             (shells)
  src/{theme,api}.ts, src/components/{ui,mode}.tsx, src/hooks/use-me.ts, src/state/session.ts
  src/i18n/{en,ur,index,i18n.test}.ts, src/types/assets.d.ts
apps/web/                          old Next.js demo = design reference only
packages/shared/src/               enums, money (paisa, commission), pricing (delivery-fee, vehicle), state-machines (machine, order, delivery),
                                   text (normalise, identity), geo/haversine, schemas/common, i18n, contracts/{auth,files,admin,geo}
packages/api-client/src/           client.ts (+ tests), index.ts
packages/design-tokens/            tokens TS + theme.css for the admin
packages/brand/                    logo SVG/PNG, icons, export script
packages/config/                   eslint/prettier/tsconfig presets
packages/category-seed/            EMPTY — task 2.1 fills it
infra/docker/                      docker-compose.dev.yml, check.sh, init/postgres/20-qareebgo.sh, init/storage/create-buckets.sh, .env.example
docs/plan/                         the master plan (Part B below)
```

### A4.2 API endpoints that exist now (all under `/v1` except health)

| Method & path                                                                                            | Purpose                                                                                         |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `GET /health/live`, `GET /health/ready`                                                                  | Liveness / readiness (db, redis)                                                                |
| `POST /auth/otp/request`                                                                                 | Send a 6-digit code (rate-limited; 429 with Retry-After; 403 if blocked)                        |
| `POST /auth/otp/verify`                                                                                  | Check the code and log in (creates the user on first login) → user + tokens                     |
| `POST /auth/refresh`                                                                                     | Rotate the refresh token (reuse → family revoked)                                               |
| `POST /auth/logout`, `POST /auth/logout-all`                                                             | End this session / all sessions                                                                 |
| `GET /me`, `PATCH /me`, `PUT /me/device`                                                                 | Profile + capabilities; update name/language; register device                                   |
| `GET /districts`, `GET /geo/resolve`                                                                     | District list; resolve lat/lng → district / service area                                        |
| `GET/POST /me/addresses`, `PATCH/DELETE /me/addresses/:id`                                               | Saved addresses (ownership-scoped, 404 if not yours)                                            |
| `POST /files/upload-url`, `POST /files/:id/complete`, `GET /files/:id`                                   | Presigned upload → verify (magic bytes, EXIF strip, GPS capture, variants in the worker) → read |
| `POST /admin/auth/login`, `POST /admin/auth/totp`, `POST /admin/auth/refresh`, `POST /admin/auth/logout` | Staff login (password → TOTP code; first login shows a QR code for setup)                       |
| `GET /admin/me`, `GET /admin/audit-logs`                                                                 | Staff profile; audit log list                                                                   |

OpenAPI docs: `http://127.0.0.1:4000/docs`.

---

## A5. Environment & how to run (exact)

### A5.1 Requirements

Node ≥ 22.12 (CI uses 24) · pnpm 11.24.0 via Corepack · Docker Desktop. If `pnpm` is missing:

```bash
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
corepack enable pnpm
```

### A5.2 Local Docker services (`pnpm infra:up`)

| Service   | Image role                  | Host port                                | Notes                                                                                                       |
| --------- | --------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `db`      | PostgreSQL 17 + PostGIS 3.7 | `127.0.0.1:54320`                        | DBs: `qareebgo`, `qareebgo_test` (tests), `qareebgo_shadow` (migrate dev). User `qareebgo` / `qareebgo_dev` |
| `redis`   | Redis                       | `127.0.0.1:63790`                        | OTP, rate limits, BullMQ                                                                                    |
| `storage` | RustFS (S3 API)             | `127.0.0.1:9000` (API), `9001` (console) | Buckets `qareebgo-public`, `qareebgo-private`, created by `storage-init` (aws-cli)                          |
| `mail`    | Mailpit                     | `127.0.0.1:8025` (UI), 1025 (SMTP)       | Staff mail in development                                                                                   |

Commands: `pnpm infra:up` · `pnpm infra:check` · `pnpm infra:logs` · `pnpm infra:down` · `pnpm infra:reset` (deletes the data volumes).

### A5.3 Env files (git-ignored; never commit them)

| File                    | Copy from                   | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/.env`         | `apps/api/.env.example`     | Run `pnpm --filter @qareebgo/api keys:generate` the first time to fill the JWT keys, OTP HMAC, data encryption key and CNIC HMAC. `HOST=0.0.0.0` lets the phone reach the API. `DEV_FIXED_OTP=123456` works for numbers in `DEV_OTP_ALLOWLIST`; other numbers print their code in the API log (`SMS_PROVIDER=console`). `LLM_PROVIDER=none` until task 2.3. **Currently `S3_PUBLIC_ENDPOINT=http://127.0.0.1:9000`**, so the phone cannot upload (see §A8 bug 4) |
| `apps/admin/.env.local` | `apps/admin/.env.example`   | `API_BASE_URL=http://127.0.0.1:4000/v1`, `SESSION_SECRET` (32+ random chars: `openssl rand -base64 32`)                                                                                                                                                                                                                                                                                                                                                          |
| `apps/mobile/.env`      | `apps/mobile/.env.example`  | `EXPO_PUBLIC_API_URL=http://192.168.18.17:4000/v1`, the computer's LAN IP. Change it if the Wi-Fi IP changes (`hostname -I`)                                                                                                                                                                                                                                                                                                                                     |
| `infra/docker/.env`     | `infra/docker/.env.example` | Optional port overrides                                                                                                                                                                                                                                                                                                                                                                                                                                          |

Super admin login (seeded): `SEED_SUPER_ADMIN_EMAIL` / `SEED_SUPER_ADMIN_PASSWORD` from `apps/api/.env`. The first login asks you to scan a QR code in an authenticator app.

### A5.4 Run everything

```bash
pnpm install
pnpm infra:up
pnpm --filter @qareebgo/api keys:generate        # first time only
pnpm --filter @qareebgo/api db:migrate           # or db:deploy
pnpm --filter @qareebgo/api db:seed
pnpm --filter @qareebgo/api build
pnpm --filter @qareebgo/api start                # API :4000 (terminal 1)
pnpm --filter @qareebgo/api worker               # worker (terminal 2)
pnpm --filter @qareebgo/admin dev                # admin http://127.0.0.1:3100 (terminal 3)
pnpm --filter @qareebgo/mobile dev               # Expo QR → Expo Go on the phone (terminal 4)
pnpm check                                       # lint + typecheck + test + build (needs infra up for API tests)
```

Package scripts:

- **api:** `build` (prisma generate + nest build), `dev`, `start`, `worker`, `dev:worker`, `typecheck`, `lint`, `test` (vitest + coverage, against `DATABASE_TEST_URL`), `db:generate`, `db:migrate`, `db:deploy`, `db:reset`, `db:seed`, `db:studio`, `keys:generate`, `openapi`.
- **admin:** `dev`, `build`, `start` (127.0.0.1:3100), `typecheck` (`next typegen && tsc`), `lint`.
- **mobile:** `dev`, `android`, `typecheck`, `lint`, `test`, `bundle:check` (Android export to verify the bundle builds).

---

## A6. Exact versions and technical choices made during the build

- **Monorepo:** pnpm 11.24.0 workspaces, Turborepo 2.11.11. In root `turbo.json`, `build` depends on `["^build", "typecheck"]`.
  - `pnpm-workspace.yaml` `allowBuilds`: esbuild, argon2, msgpackr-extract, @prisma/engines, prisma, @swc/core. `@scarf/scarf: false`.
  - TypeScript 5.9.3 everywhere (D-037), ESLint 9, Prettier 3.10 (tabs, single quotes), Husky 9, lint-staged, commitlint 21.
- **API:**
  - NestJS 12 ESM with `nodenext` module resolution, so relative imports need **`.js` extensions**. SWC builder; Vitest + unplugin-swc.
  - Prisma **7.10.1**: `prisma-client` generator → `apps/api/src/generated/prisma` (git-ignored), PrismaPg adapter, `prisma.config.ts`.
  - Generated geography/tsvector columns are marked `@default(dbgenerated())` so Prisma's diff stays empty.
  - BullMQ 6 used directly via `QueueService`, connected with `{ url: REDIS_URL }` (`RedisService.bullConnection`). **Job ids must not contain `:`**; use dots (`upload.<id>`, `timer.<entity>.<version>`).
  - ioredis 6; jose (EdDSA access JWT, 15 min); opaque rotating refresh tokens (30 days).
  - argon2id + otplib 13 TOTP for staff.
  - AWS SDK v3 against RustFS (R2 in production).
  - sharp + file-type + exif-reader for images; nestjs-pino with redaction; Helmet.
  - CORS allowed only for the admin origin. `/v1` prefix, with health excluded. Swagger at `/docs`.
  - `app.set('trust proxy', 1)`.
- **Crypto helpers** (`src/common/crypto.ts`): `sha256`, `hmac`, `safeEqual`, `randomToken`, `randomDigits`, AES-256-GCM `encrypt`/`decrypt`. They return `Bytes = Uint8Array<ArrayBuffer>`, which is what Prisma `Bytes` expects. Task 2.4 uses these for CNIC.
- **Database extras in the init migration:**
  - Extensions: postgis, pg_trgm, unaccent, citext.
  - Generated geography/tsvector columns.
  - `location_pings` partitioned by day, plus `create_location_ping_partitions()`.
  - CHECK constraints.
  - `qg_forbid_update_delete` triggers on `audit_logs`, `order_events`, `ledger_transactions`, `ledger_entries`.
  - Deferred constraint trigger `qg_check_ledger_balanced`; balance trigger `qg_apply_ledger_entry`; `order_no_seq`.
- **Seed:**
  - Settings from `src/settings/defaults.ts` (`DEFAULT_APP_SETTINGS`).
  - "Launch District" placeholder with Lahore coordinates and a ~30 km service area (until Q-01 is answered).
  - GLOBAL commission 500 bps; fee rules.
  - Platform ledger accounts; super admin from `SEED_SUPER_ADMIN_*`.
- **Admin:**
  - Next.js 16.4.6. `proxy.ts` replaces middleware; read `node_modules/next/dist/docs/` before writing Next code (see `apps/web/AGENTS.md`).
  - Tailwind v4 + Preline + `@qareebgo/design-tokens/theme.css`. Inputs need the `form-input` class (forms plugin in class strategy).
  - Session = encrypted cookie (jose EncryptJWT, dir/A256GCM), httpOnly, SameSite=Strict. The browser never sees the bearer token.
  - QR codes via the `qrcode` library. Panel layout uses `min-w-0 lg:pl-64` (no flex) to avoid sideways scrolling.
- **Mobile:**
  - Expo SDK 58, React Native 0.88.1, React 19.3.0, Expo Router.
  - StyleSheet + design tokens (D-031, no NativeWind).
  - i18next/react-i18next with Urdu as the default. RTL is applied via the `direction` style per screen, with no restart (D-040).
  - expo-secure-store holds tokens; AsyncStorage holds preferences; zustand; TanStack Query.
  - Fonts: @expo-google-fonts Inter + Noto Naskh Arabic. Icons: @expo/vector-icons. Images: expo-image.
  - Assets are imported (not `require`d), with `src/types/assets.d.ts` declaring `*.png`.
  - Android package `pk.qareebgo.app`.
  - Runs in **Expo Go**; a development build (APK) comes in M3 (D-036). `expo install --check` only reports TypeScript 6 (deliberately not upgraded).
- **api-client:** `createApiClient({ baseUrl, tokens, appVersion, onSessionEnded, fetch, timeoutMs })` with single-flight refresh, typed from the shared contracts.

---

## A7. Code patterns every new feature must follow

1. **Contracts first.** Request/response Zod schemas go in `packages/shared/src/contracts/<area>.ts` and are exported from the shared index. Then the API, then `packages/api-client`, then the app/admin.
2. **Controllers** use the in-house Zod layer:
   ```ts
   @Post('otp/request')
   @HttpCode(200)
   @ApiContract({ summary: '…', body: otpRequestBody, response: otpRequestResponse, errors: { 429: '…' } })
   request(@ZBody(otpRequestBody) body: z.output<typeof otpRequestBody>, @ClientIp() ip: string) { … }
   ```
   `ZBody` / `ZQuery` / `ZParam` validate with `.strict()` schemas (unknown fields → 400 `VALIDATION_FAILED`).
3. **Auth.** Every route is protected by the global `AuthGuard` unless it has `@Public()`.
   - `@RequireCap(...)` checks app capabilities (e.g. an approved shop).
   - `@AdminOnly(...permissions)` marks staff routes (permission matrix in `src/admin/permissions.ts`).
   - `@CurrentUser()` / `@CurrentAdmin()` give the logged-in user or staff member; `@ClientIp()` and `@UserAgent()` give request details.
4. **Errors.** Throw `AppError` (`src/common/app-error.ts`); the filter turns it into the standard error shape from 06 §1. "Not yours" must be **404 with a `*_NOT_FOUND` code**, never 403.
5. **New feature module.** Add it to `FEATURE_MODULES` in `src/features.ts`. Both the API and the worker load these modules, so event/timer handlers registered in `onModuleInit` also run in the worker.
6. **Events.** State changes write an outbox row in the same Prisma transaction (`OutboxService`). Consumers are idempotent. Timers go through `TimersService` (BullMQ delayed jobs + reconcile).
7. **Tests.**
   - Integration tests live in `apps/api/test/*.test.ts` and use `helpers/app.ts` (a test app on the TEST database), `helpers/db.ts` (`resetDatabase`, `createDistrict`) and `helpers/cross-tenant.ts`.
   - `loginAs(t, '03001234567')` logs in through the real API with the fixed OTP. `expectNotYours(t, method, path, intruderToken, body?)` asserts a 404.
   - **Every endpoint on user-owned data needs a cross-tenant test.** Shared package coverage must stay ≥ 90%.
8. **Admin actions.** Mutating staff routes are audited by `AuditInterceptor`. Viewing KYC documents must also write an audit row (task 2.5).
9. **Secrets and PII.** Never log phone, CNIC, address, OTP or tokens. CNIC: `encrypt()` for storage + `hmac(CNIC_HMAC_SECRET)` for uniqueness and the ban list. KYC files go in the **private** bucket and are served only through short-lived signed URLs.
10. **Translations.** Every new string goes in both `apps/mobile/src/i18n/ur.ts` and `en.ts` (the i18n test checks that the keys match). Layouts must work right-to-left.
11. **Libraries.** Read the current docs before coding against any library. Before writing the LLM adapter in task 2.3, **load the `claude-api` skill**.

---

## A8. Known bugs found in the review — fix these first (nothing fixed yet)

| #   | Bug                                                       | Where (verified)                                                                                                                        | What goes wrong                                                                                                                                                                                        | Fix approach                                                                                                                                                                                                                                                                                        | Test to add                                                                                                              |
| --- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 1   | The OTP wrong-attempt counter is not atomic               | `apps/api/src/auth/otp.service.ts` ~lines 104–127: reads the stored JSON `{phone, codeHash, attempts}`, then writes `attempts + 1`      | Parallel wrong guesses all read the same `attempts`, so an attacker gets far more than 5 tries per code                                                                                                | Keep attempts in a separate Redis counter with `INCR` (or a Lua script / `WATCH`-`MULTI`) and check the returned value; destroy the code when the count reaches the max                                                                                                                             | Fire 20 parallel wrong verifies → at most 5 count as wrong; then even the right code is rejected (`OTP_LOCKED`)          |
| 2   | Concurrent admin token refresh logs staff out             | `apps/admin/proxy.ts` (refresh in the Next 16 proxy) + API `POST /admin/auth/refresh` (reuse detection)                                 | Several requests or prefetches with an expired access token all refresh with the same refresh token. The second one counts as reuse, so the whole family is revoked and the staff member is logged out | API: a short grace window (e.g. 10–30 s) during which the just-rotated token returns the same new pair instead of revoking (store the successor in Redis), **and/or** the proxy de-duplicates refresh per session                                                                                   | Two parallel refreshes with the same token → both succeed (same new pair); reuse after the grace window → family revoked |
| 3   | The audit write is fire-and-forget without error handling | `apps/api/src/admin/audit.interceptor.ts` line ~47: `void this.audit.record({…})`                                                       | If the database insert fails, the promise rejection is unhandled (it can crash the process, depending on Node settings) and the audit row is silently lost                                             | Await the write inside the response pipeline (a `mergeMap`/`concatMap` that awaits `record`), or at least `.catch()` and log with no PII. Audit is security-critical, so prefer awaiting                                                                                                            | Unit test: make `record` reject → no unhandled rejection; the error is logged                                            |
| 4   | A phone cannot upload files                               | `infra/docker/docker-compose.dev.yml` binds storage to `127.0.0.1:9000`; `apps/api/.env` has `S3_PUBLIC_ENDPOINT=http://127.0.0.1:9000` | Presigned upload URLs point to 127.0.0.1, which on the phone means the phone itself. Shop KYC photos (M2) would fail                                                                                   | Bind storage on the LAN (e.g. `${S3_BIND:-0.0.0.0}:9000:9000`, documented as dev-only), and set `S3_PUBLIC_ENDPOINT` (and `PUBLIC_ASSET_BASE_URL`) to the LAN IP (`http://192.168.18.17:9000`). The presign signature must use the same host the phone calls (sign with the public endpoint client) | Manual: upload a photo from the phone; automated: the presign URL host equals `S3_PUBLIC_ENDPOINT`                       |
| 5   | IP-based rate limits depend on proxy hops                 | `apps/api/src/bootstrap.ts:19` `app.set('trust proxy', 1)`                                                                              | Behind Cloudflare **plus** a load balancer there are 2 hops, so the IP seen is the proxy's and every user shares one rate-limit bucket. With 0 hops, clients can spoof `X-Forwarded-For`               | Make it configurable (`TRUST_PROXY_HOPS` env, default 0 in dev, set per environment in prod), or use `CF-Connecting-IP` when behind Cloudflare                                                                                                                                                      | Env test + a request with a spoofed XFF in dev → the real socket IP is used                                              |

Deferred on purpose (not bugs): `DELETE /me` account deletion → task 6.4 (D-039); TypeScript 6 → D-037.

After the fixes: `pnpm check` green → commit locally (e.g. `fix(api): atomic otp attempts, refresh grace window, safe audit writes, lan storage`) → **do not push** until the owner says.

---

## A9. Problems hit during the build and how they were solved

| Problem                                              | Cause                                                          | Solution                                                                                                                                                    |
| ---------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Urdu characters in `normalise.ts` broke              | The file-writing tool decoded `\u` escapes into raw characters | Escapes generated with Python `chr(92)`; commit `20038e7`                                                                                                   |
| BullMQ "Custom Id cannot contain :"                  | BullMQ rule                                                    | Dots in job ids (D-033)                                                                                                                                     |
| BullMQ 6 connection type error                       | ioredis instance type mismatch                                 | `{ url: REDIS_URL }` via `RedisService.bullConnection`                                                                                                      |
| `prisma migrate dev` hung on an interactive prompt   | Generated columns looked like drift                            | `@default(dbgenerated())` on generated columns                                                                                                              |
| Prisma client missing in the build                   | SWC compiles only `src/`                                       | Generator output → `apps/api/src/generated/prisma`                                                                                                          |
| `Buffer` vs Prisma `Bytes` type errors               | Type mismatch                                                  | Crypto helpers return `Uint8Array<ArrayBuffer>`                                                                                                             |
| Missing types                                        | —                                                              | Added `@types/express`; imported sharp's `Metadata` type                                                                                                    |
| Tests failed on OTP resend wait / TOTP reuse         | The protections work as designed                               | Test helpers delete the Redis markers (`otp:resend:<phone>`, TOTP used-code key)                                                                            |
| Tests failed with Prisma P1001                       | Docker services had stopped                                    | `pnpm infra:up`                                                                                                                                             |
| A test used a `globalThis` hack                      | —                                                              | Replaced with a `Map`                                                                                                                                       |
| Admin inputs had no borders                          | Tailwind forms plugin in class strategy                        | `form-input` class on inputs                                                                                                                                |
| Admin page scrolled sideways (1222 px wide at 1024)  | Flex layout + fixed sidebar                                    | `min-w-0 lg:pl-64`, no flex                                                                                                                                 |
| Admin typecheck failed in CI (`.next/types` missing) | Typecheck raced the build in Turborepo                         | `build` depends on `typecheck`; `typecheck` runs `next typegen` first                                                                                       |
| Shared coverage < 90%                                | New contracts were untested                                    | `contracts.test.ts`. It found a real bug: `z.email().trim()` validated before trimming. Fixed to `z.string().trim().toLowerCase().pipe(z.email().max(254))` |
| Mobile type errors                                   | i18n `TFunction`, tab icon colour type, `require()` of a png   | Typed `t`, typed colours, image import + `assets.d.ts`                                                                                                      |
| react-dom peer mismatch                              | Expo 58 needs 19.3.0                                           | `expo install react-dom`                                                                                                                                    |
| expo-doctor blocked                                  | `pnpm dlx` was denied by permissions                           | `expo install --check` instead                                                                                                                              |
| `pnpm: command not found` in the owner's terminal    | Corepack not enabled                                           | `corepack enable pnpm`                                                                                                                                      |
| Co-Authored-By lines in history                      | Default attribution                                            | History rewritten, force-pushed with lease, backup branch kept; sole-author rule added                                                                      |
| Expo writes `apps/mobile/.gitignore` on every start  | Expo CLI behaviour                                             | Root `.gitignore` ignores `apps/mobile/.gitignore` (commit `9a88532`)                                                                                       |

---

## A10. Milestone 2 — what comes next, in full detail

Give the owner this briefing in plain English **and wait for the go-ahead** before writing M2 code.

**Before starting, ask the owner:**

- **Q-09:** Which categories to exclude entirely (medicines, LPG, meat, …)? This decides which "restricted" categories go into `categories.json`.
- **Q-01:** Which launch district? The seed currently uses the Lahore placeholder. It is needed for service areas and realistic test data.
- Who will check the Urdu category names (a native reader is required by task 2.1's acceptance criteria)?
- For task 2.3 (LLM fallback): an Anthropic API key. Locally, `LLM_PROVIDER=none` keeps the LLM off; the deterministic path must reach the accuracy targets without it.

**Tasks** (full specs in Part B: `07-catalog-and-categories.md`, `05` §4, `10` §3.3, `11`, `06`, `04`):

| Task | Deliverable                                                                                                                                                                                                                                                                               | Acceptance criteria                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.1  | `packages/category-seed/categories.json`: ~150 leaf categories in a tree, names in EN / UR / Roman Urdu, size class (S/M/L/XL), allowed vehicle, restricted flag; keywords/synonyms ≥ 10 per leaf; seed script into the DB + admin export script                                          | Reviewed by the owner; Urdu checked by a native reader                                                                                                                  |
| 2.2  | Catalog API: categories (cached, ETag), master products, admin CRUD for both, keyword suggestion queue                                                                                                                                                                                    | Contracts in shared; cross-tenant + permission tests                                                                                                                    |
| 2.3  | Category suggester: barcode → master catalog → keyword scorer (normalised Urdu/Roman/EN text, trigram) → LLM fallback (Claude, smallest/cheapest current model) **validated against the active allow-list**, plus cache, rate limit and daily cost cap. Load the `claude-api` skill first | ≥ 80% top-3 accuracy on a **300-item labelled test set** (create it); < 50 ms p95 without the LLM; injection strings never produce a category id outside the allow-list |
| 2.4  | Shop onboarding & KYC API: draft → submit → needs-info → approved/rejected flow; CNIC encrypted (AES-256-GCM) + HMAC for uniqueness and the ban list; KYC photos in the private bucket                                                                                                    | One CNIC = one active shop; banned CNIC rejected; cross-tenant tests                                                                                                    |
| 2.5  | Admin verification UI: queue, claim, detail view with checklist, approve / reject / needs-info decisions, audited document views, watermark on images                                                                                                                                     | Every document view is audited; only claimed reviewers can decide                                                                                                       |
| 2.6  | Mobile "Open your shop" wizard + status screen (10 §3.3)                                                                                                                                                                                                                                  | Urdu RTL + English; works on a low-end phone; real photo upload from the phone (needs bug 4 fixed)                                                                      |
| 2.7  | Products API: shop product CRUD, stock modes, moderation statuses, prohibited-keyword filter, price outlier flag                                                                                                                                                                          | Only APPROVED shops can list; cross-tenant tests                                                                                                                        |
| 2.8  | Mobile shop Products tab + "Add product"                                                                                                                                                                                                                                                  | A product can be added in < 60 seconds (photo → suggested category → price → save)                                                                                      |
| 2.9  | Admin: category editor, master products (CSV import), moderation queue                                                                                                                                                                                                                    | Audited actions                                                                                                                                                         |
| 2.10 | Master catalog content: 1,500 common items with photos                                                                                                                                                                                                                                    | Ops task, runs in parallel; prepare the import format and a starter set                                                                                                 |

After M2 is built: `pnpm check` green, update the test count and "Current state" in CLAUDE.md, tick the tasks in the roadmap, add decisions to 17, run the API, admin and app for the owner to check, and push only on the owner's word.

---

## A11. Git history (`main`, newest first)

```
9a88532 chore: ignore the .gitignore expo cli generates in apps/mobile
305a517 chore: verify milestone m1 and record its decisions
a4d5e58 feat(mobile): android app onboarding, mode shells and api client (task 1.10)
b3768d3 feat(admin): staff admin panel with 2-step login, dashboard and audit log (task 1.9)
45e154b feat(api): districts, service-area lookup and saved addresses (task 1.8)
69ede42 feat(api): staff login with authenticator codes, roles and audit log (task 1.7)
f490dd1 feat(api): direct photo uploads with checking, gps capture and metadata stripping (task 1.6)
6b8d9d4 feat(api): phone otp login, rotating tokens and authorization guard (tasks 1.4, 1.5)
5d36788 feat(api): transactional outbox, event bus, timers and worker (task 1.3)
a90dbfb feat(api): server scaffold on nestjs 12 and full database schema (tasks 1.1, 1.2)
1ac1444 docs: record sole-author rule for commits and PRs
f4caec9 docs(plan): record M0 decisions and mark M0 foundation done
ef309bb feat(design-tokens): template colours and phone type scale for app and admin (task 0.7)
c01c112 ci: pass PR commit range through env variables
c17a496 ci: add GitHub Actions checks and local-services job (task 0.6)
20038e7 refactor(shared): use escape codes for Urdu characters in normaliser
d18a28f feat(shared): add money, pricing, state machines and text rules (task 0.5)
31c7654 chore(infra): add local Docker services and env examples (task 0.4)
2f71878 style: apply shared Prettier formatting to the whole repo
7dcc0d0 docs(plan): work milestone by milestone with owner briefings
8d2bf0e chore(config): add shared lint, format and commit tooling (task 0.3)
5618300 docs: make QareebGo app-only and add owner briefing rule
6d2cf3d chore: set up pnpm + Turborepo monorepo (task 0.2)
520d7a2 chore: initial QareebGo repository
```

---

# Part B — The complete master plan (docs/plan/00 … 17, copied in full)

Each document below is copied word for word from `docs/plan/`. Links point to the original files in `docs/plan/`.

---

<!-- ===== BEGIN docs/plan/00-README.md ===== -->

> **Source file:** `docs/plan/00-README.md`

# QareebGo — Master Plan (index)

QareebGo ("qareeb" = near) is a **district-level marketplace** for Pakistan:
verified local shops list products, buyers order from their phone, and verified
riders / loaders / pickups deliver. The platform earns commission on every order.

This folder is the **single source of truth** for how the system is built.
Implementation must follow it. When reality forces a change, update the doc
_and_ add an entry to [17-decisions-log.md](plan/17-decisions-log.md) in the same change.

## Reading order

| #   | Document                                                               | What it decides                                     |
| --- | ---------------------------------------------------------------------- | --------------------------------------------------- |
| 01  | [Product requirements](plan/01-product-requirements.md)                | Roles, features, journeys, MVP scope                |
| 02  | [Architecture](plan/02-architecture.md)                                | System components, monorepo layout, data flow       |
| 03  | [Tech stack](plan/03-tech-stack.md)                                    | Every technology and why                            |
| 04  | [Database](plan/04-database.md)                                        | Full schema, indexes, migrations, retention         |
| 05  | [Auth & identity verification](plan/05-auth-and-identity.md)           | OTP login, tokens, RBAC, shop/rider KYC             |
| 06  | [API specification](plan/06-api-spec.md)                               | REST endpoints, websocket events, conventions       |
| 07  | [Catalog & categories](plan/07-catalog-and-categories.md)              | Category tree, auto-categorisation, search          |
| 08  | [Orders & delivery](plan/08-orders-and-delivery.md)                    | State machines, dispatch, tracking, parcel security |
| 09  | [Payments, commission & ledger](plan/09-payments-commission-ledger.md) | Money flow, commission, settlement                  |
| 10  | [Mobile app UX](plan/10-mobile-app-ux.md)                              | Rural-first design, every screen per role           |
| 11  | [Admin panel](plan/11-admin-panel.md)                                  | Verification queues, ops, finance                   |
| 12  | [Notifications](plan/12-notifications.md)                              | Push / SMS / in-app matrix                          |
| 13  | [Security](plan/13-security.md)                                        | Threat model and controls                           |
| 14  | [Infrastructure & scaling](plan/14-infrastructure-and-scaling.md)      | Hosting, load balancing, realtime, DR, cost         |
| 15  | [Testing & quality](plan/15-testing-and-quality.md)                    | Test pyramid, CI gates, load tests                  |
| 16  | [Implementation roadmap](plan/16-implementation-roadmap.md)            | **Ordered build tasks with acceptance criteria**    |
| 17  | [Decisions log & open questions](plan/17-decisions-log.md)             | ADRs, assumptions, questions for the owner          |

## How to use this plan when implementing

1. Pick the next unchecked task in [16-implementation-roadmap.md](plan/16-implementation-roadmap.md).
2. Read the docs that task links to. Do not re-plan; the decisions are made.
3. Build it, meet the acceptance criteria, run the checks in [15](plan/15-testing-and-quality.md).
4. Tick the task, and record any deviation in [17](plan/17-decisions-log.md).

## Glossary

| Term          | Meaning                                                                                                                                   |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Buyer         | Customer who browses and orders                                                                                                           |
| Shop / Seller | Verified shopkeeper who lists products                                                                                                    |
| Rider         | Verified delivery partner. Has a **vehicle class**: `BIKE`, `RICKSHAW` (loader rickshaw / Qingqi), `PICKUP` (Suzuki pickup / small truck) |
| Admin         | QareebGo staff (ops, finance, catalog, support)                                                                                           |
| District      | A launch area (e.g. one district). Every shop, rider and address belongs to one                                                           |
| KYC           | Identity verification done by admin before a shop can sell or a rider can deliver                                                         |
| Size class    | `S`, `M`, `L`, `XL` — how big a product is; decides which vehicle can carry it                                                            |
| Delivery job  | The delivery side of an order; offered to riders who accept or ignore it                                                                  |
| Paisa         | Money is stored as integer **paisa** (1 PKR = 100 paisa). Never floats                                                                    |
| Ledger        | Double-entry money record used to compute commission and payouts                                                                          |

<!-- ===== END docs/plan/00-README.md ===== -->

---

<!-- ===== BEGIN docs/plan/01-product-requirements.md ===== -->

> **Source file:** `docs/plan/01-product-requirements.md`

# 01 — Product Requirements

## 1. Problem and goal

In a rural/semi-urban district, buyers must physically visit bazaars to find
items, and shopkeepers have no way to reach customers beyond walk-ins. Local
transporters (bike riders, loader rickshaws, Suzuki pickups) have idle time.

**Goal:** one Android app that connects these three groups inside a district,
with trust built through admin-verified identities, and revenue through commission.

## 2. Users and their constraints

| Persona                                | Reality we design for                                                                                                                     |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Buyer** (farmer, housewife, student) | Low-end Android (2–3 GB RAM, Android 8+), patchy 3G/4G, prepaid data, may read Urdu better than English, may be semi-literate, cash-first |
| **Shopkeeper**                         | Busy at the counter, one phone, may not know "categories", needs loud order alerts, prefers calling over typing                           |
| **Rider / loader / pickup driver**     | On the road, one hand free, needs big buttons, navigation via Google Maps app, paid daily/weekly, carries cash                            |
| **Admin / ops staff**                  | Desktop browser, processes verification queues, resolves disputes, settles money                                                          |

## 3. Roles and permissions summary

One phone number = one **user**. A user can hold several roles (a shopkeeper
can also buy). Roles: `BUYER` (default), `SHOP_OWNER`, `RIDER`. Admin staff are
a separate account type (see [05](plan/05-auth-and-identity.md)).

- A `SHOP_OWNER` can list products **only after** the shop's KYC is `APPROVED`.
- A `RIDER` can go online and see jobs **only after** rider KYC is `APPROVED`.
- A user cannot be the rider on an order from their own shop.

## 4. Feature list by role

### Buyer

- Sign up / log in with phone number + SMS OTP. Choose language (اردو / English).
- Set delivery location: GPS pin + landmark text ("near Jamia Masjid, Ward 5") + phone.
- Home: category tiles with pictures, nearby shops, popular products, search.
- Browse by category → sub-category → products. Filters: price, shop, in-stock. Sort: nearest, price.
- Search in Urdu, English or Roman Urdu ("cheeni" = sugar), tolerant to typos.
- Product page: photos, price, unit, shop name + distance, rating, "Add to basket".
- Basket (one shop per basket in v1 — see decisions log D-007), delivery fee shown before checkout.
- Checkout: address, delivery estimate, payment = **Cash on Delivery** (v1); JazzCash/Easypaisa later.
- Order tracking: status timeline, rider name/photo/vehicle number, call shop / call rider buttons, live map when rider is on the way.
- Delivery OTP (4 digits) shown in app and sent by SMS — given to rider at handover.
- Rate shop and rider. Report a problem (missing item, damaged, wrong item).
- Order history, re-order. Notifications inbox. Account deletion (Play Store requirement).

### Shopkeeper

- "Open your shop" flow: shop name, type, address + GPS pin taken at the shop, shop-front photo, CNIC front/back, selfie, opening hours, payout account (JazzCash/Easypaisa/bank).
- Status screen while verification is pending; notified when approved/rejected (with reason).
- Add product in < 60 seconds:
  1. Type or speak the name (or scan barcode / pick from **master catalog**).
  2. App **suggests the category** automatically; shopkeeper just confirms.
  3. Price, unit, stock (simple "In stock / Out of stock" toggle by default; quantity optional).
  4. Photo (camera, auto-compressed) — master catalog items come with a photo.
- Product list: quick price edit, stock toggle, hide/unhide.
- Incoming order: loud ringtone notification + SMS fallback, **Accept / Reject** with reason, auto-reject after timeout.
- After accepting: mark "Packed", then **Request rider** (parcel details pre-filled: number of packages, weight estimate, size, fragile, declared value) or choose "I will deliver myself".
- See rider assigned, show **pickup code** to rider at handover.
- Earnings: sales, commission deducted, payouts, statements.
- Shop open/closed toggle, holiday mode.

### Rider / loader / pickup

- Register: vehicle class, vehicle number, CNIC, selfie, driving licence (motor vehicles), vehicle registration photo, vehicle photo with number plate, emergency contact, guarantor (for higher tiers).
- Online / Offline toggle (only when approved).
- Incoming job card: pickup shop & distance, drop area & distance, parcel size/weight, delivery earnings, cash to collect. **Accept** or **Ignore** (card expires in ~45 s).
- Active job: navigate to shop (opens Google Maps), enter pickup code + take parcel photo, navigate to buyer, collect cash, enter buyer's delivery OTP, take delivery photo.
- "Buyer not reachable" flow with call log → return to shop.
- Earnings, cash-in-hand balance, deposit cash instructions, payout history.
- Cannot go online / accept jobs if cash-in-hand exceeds limit.

### Admin (web panel)

- Verification queues for shops and riders (approve / reject / ask for more info).
- Category tree and master catalog management; product moderation queue.
- Live orders board, stuck orders, manual rider assignment, cancellations, refunds.
- Disputes/tickets. Ban/suspend users, shops, riders.
- Commission rules, delivery fee rules, cash limits, district & service-area setup.
- Finance: rider cash deposits, shop/rider payouts, commission reports, reconciliation.
- Audit log of every admin action.

## 5. Key user journeys (happy path)

```mermaid
sequenceDiagram
    actor B as Buyer
    participant App as QareebGo app
    participant API
    actor S as Shopkeeper
    actor R as Rider
    B->>App: Browse, add items, checkout (COD)
    App->>API: POST /orders (idempotent)
    API-->>S: Push + ringtone + SMS fallback
    S->>API: Accept order
    S->>API: Mark packed + request rider (parcel details)
    API-->>R: Job offer to nearby verified riders (wave)
    R->>API: Accept (first wins)
    R->>S: Arrives, enters pickup code, parcel photo
    R->>B: Delivers, collects cash, enters buyer OTP, photo
    API->>API: Ledger: shop payable, commission, rider earning
    API-->>B: Rate your order
```

## 6. MVP scope (Release 1 — single district)

**In:** everything in section 4 except items marked "later" below.

**Later (Release 2+):** online payments (JazzCash/Easypaisa wallets), multi-shop
basket, voice search, photo-to-product (AI), shop staff accounts, scheduled
deliveries, batching several orders per rider trip, promotions/coupons, buyer
wallet & refunds to wallet, field-agent verification app, standalone courier
(parcel-only) jobs, iOS app.

**Not planned at all:** buying or selling through a website. QareebGo is an **Android app only** (D-023). The only public web pages are the ones Google Play requires (privacy policy, terms, account deletion).

## 7. Non-functional requirements

| Area          | Requirement                                                                               |
| ------------- | ----------------------------------------------------------------------------------------- |
| Devices       | Android 8.0+ (API 26), 2 GB RAM, 720p screens; APK download < 30 MB                       |
| Network       | Usable on 3G (≈ 400 kbps). Home screen < 150 KB of JSON+images on repeat visits (cache)   |
| Performance   | API p95 < 300 ms for reads, < 800 ms for order placement                                  |
| Availability  | 99.5% monthly in R1; order placement must never double-charge/double-create (idempotency) |
| Language      | Urdu (RTL) + English at launch; all strings externalised; Roman-Urdu search               |
| Accessibility | Touch targets ≥ 48 dp, icon + text on every action, font scaling supported                |
| Privacy       | CNIC and KYC images encrypted & access-logged; account deletion in-app and on web         |
| Auditability  | Every order status change and money movement is append-only and attributable              |

## 8. Success metrics (first 90 days)

- ≥ 100 verified shops, ≥ 40 verified riders in the launch district.
- Order acceptance rate by shops ≥ 85 %; rider assigned within 10 min for ≥ 90 % of jobs.
- Delivery completion ≥ 95 %; disputes < 3 % of orders.
- Commission collected reconciles to the paisa with rider deposits each week.

<!-- ===== END docs/plan/01-product-requirements.md ===== -->

---

<!-- ===== BEGIN docs/plan/02-architecture.md ===== -->

> **Source file:** `docs/plan/02-architecture.md`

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
    RD[(Redis<br/>cache · queues · OTP · geo · socket adapter)]
    S3[(Object storage R2/S3<br/>public: product images<br/>private: KYC docs)]

    FCM[Firebase Cloud Messaging]
    SMS[SMS gateway]
    MAPS[Maps: Google Maps app deep links<br/>+ map SDK]
    LLM[LLM API<br/>category suggestion]

    M & A & W --> CF --> LB --> API1 & API2
    API1 & API2 --> PG & RD & S3
    WK --> PG & RD & S3
    WK --> FCM & SMS & LLM
    M -. direct signed upload .-> S3
```

### Components

| Component                                     | Responsibility                                                                                                                                                                                                                                                                                           |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Mobile app** (`apps/mobile`)                | One Play Store app. After login the user enters a _mode_: Buyer (default), My Shop, Rider. Each mode is a separate navigation stack.                                                                                                                                                                     |
| **Admin panel** (`apps/admin`)                | Staff-only tool used on a computer (never seen by customers): KYC review, orders, disputes, finance. Separate subdomain, separate auth, behind Cloudflare Access.                                                                                                                                        |
| **Legal pages site** (`apps/web`)             | **Not a product.** Only the public pages Google Play requires: privacy policy, terms, account deletion, and a "Get it on Google Play" page. Until the app's buyer screens exist (task 3.2) it still holds the old demo pages as the app's design reference; task 6.4 replaces them with the legal pages. |
| **API** (`apps/api`)                          | NestJS modular monolith. REST for commands/queries, Socket.IO for live updates. Stateless — any instance can serve any request.                                                                                                                                                                          |
| **Workers** (`apps/api`, `worker` entrypoint) | Same codebase, separate process. Runs queues: notifications, SMS, dispatch waves, timeouts, image processing, ledger posting, reports.                                                                                                                                                                   |
| **PostgreSQL + PostGIS**                      | System of record. Geo queries for nearby shops/riders.                                                                                                                                                                                                                                                   |
| **Redis**                                     | OTP codes, rate limiting, caching, BullMQ queues, rider live location (GEO), Socket.IO adapter. Nothing in Redis is the only copy of money/order data.                                                                                                                                                   |
| **Object storage**                            | Product images (public via CDN), KYC documents and proof photos (private, short-lived signed URLs).                                                                                                                                                                                                      |

## 2. Why a modular monolith (not microservices)

One district, a small team, and strong consistency needs (orders + money)
favour one deployable API with strict internal module boundaries. Modules talk
through service interfaces and domain events, never through each other's tables.
Any module can later be extracted (dispatch and notifications are the likely first).

### API modules (`apps/api/src/modules/*`)

| Module          | Owns tables                                                                       | Notes                       |
| --------------- | --------------------------------------------------------------------------------- | --------------------------- |
| `auth`          | users, sessions, devices, admin_users                                             | OTP, JWT, refresh rotation  |
| `identity`      | verification_requests, verification_documents                                     | KYC for shops and riders    |
| `geo`           | districts, service_areas, addresses                                               | PostGIS helpers             |
| `catalog`       | categories, category_keywords, master_products                                    | Category tree, suggestion   |
| `shops`         | shops, shop_hours, payout_accounts                                                |                             |
| `products`      | products, product_images                                                          | Moderation status           |
| `search`        | (reads products/categories)                                                       | FTS + trigram               |
| `orders`        | orders, order_items, order_events                                                 | Order state machine         |
| `delivery`      | deliveries, delivery_offers, rider_profiles, location_pings, proof_photos         | Dispatch & tracking         |
| `payments`      | payments, cash_deposits, payouts                                                  | COD now, wallets later      |
| `ledger`        | ledger_accounts, ledger_transactions, ledger_entries, commission_rules, fee_rules | Double-entry                |
| `notifications` | notifications, push_tokens (devices)                                              | Push/SMS/in-app             |
| `reviews`       | reviews                                                                           |                             |
| `support`       | tickets, ticket_messages                                                          | Disputes                    |
| `admin`         | audit_logs, app_settings                                                          | Admin-only endpoints        |
| `files`         | files                                                                             | Signed upload/download URLs |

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
conditional UPDATE. Full algorithm in [08](plan/08-orders-and-delivery.md).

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

| Env          | Purpose                                                                                   | Data                      |
| ------------ | ----------------------------------------------------------------------------------------- | ------------------------- |
| `local`      | docker-compose: Postgres+PostGIS, Redis, RustFS (S3), Mailpit; SMS & push = console stubs | Seed data                 |
| `staging`    | Mirrors prod at small size; Play **internal testing** track points here                   | Synthetic + test accounts |
| `production` | Live                                                                                      | Real                      |

Config only via environment variables validated at boot with Zod (`apps/api/src/config`).
Secrets never in git; `.env.example` documents every variable.

<!-- ===== END docs/plan/02-architecture.md ===== -->

---

<!-- ===== BEGIN docs/plan/03-tech-stack.md ===== -->

> **Source file:** `docs/plan/03-tech-stack.md`

# 03 — Technology Stack

**Version policy:** use the latest _stable_ release of each tool at the time the
task is implemented. Before writing code against a library, fetch its current docs
(Context7 MCP / official docs) — APIs change. Pin exact versions in lockfiles.
TypeScript everywhere, `strict: true`.

## 1. Mobile app — `apps/mobile`

| Need            | Choice                                                                                                                                                              | Why                                                                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework       | **React Native + Expo** (managed workflow, dev builds)                                                                                                              | One TypeScript codebase shared with backend schemas; EAS Build produces Play Store AAB; **EAS Update** pushes JS fixes over-the-air without a Play review — vital when users rarely update apps |
| Routing         | Expo Router                                                                                                                                                         | File-based, deep links (`qareebgo://order/123`)                                                                                                                                                 |
| Server state    | TanStack Query                                                                                                                                                      | Caching, retries, offline reads (persisted cache added with the development build, M3)                                                                                                          |
| Local state     | Zustand (basket, current mode, settings)                                                                                                                            | Tiny, simple                                                                                                                                                                                    |
| Storage         | `expo-secure-store` (tokens, Android Keystore), AsyncStorage (preferences)                                                                                          | MMKV needs a development build; revisit in M3 (D-036)                                                                                                                                           |
| Forms           | react-hook-form + Zod (schemas from `packages/shared`)                                                                                                              | Same validation as server                                                                                                                                                                       |
| Styling         | React Native StyleSheet + `@qareebgo/design-tokens` (D-031)                                                                                                         | Template colours/sizes without a styling runtime on 2 GB phones; works in Expo Go. Preline itself cannot run in the app — see [10 §0](plan/10-mobile-app-ux.md)                                 |
| i18n            | i18next + react-i18next, `I18nManager` for RTL                                                                                                                      | Urdu RTL + English                                                                                                                                                                              |
| Fonts           | Noto Nastaliq Urdu (headings optional) + Noto Sans Arabic/Naskh for body, Inter for Latin                                                                           | Nastaliq is beautiful but heavy & slow — use Naskh-style for dense UI                                                                                                                           |
| Images          | `expo-image` (disk cache, WebP)                                                                                                                                     | Low data                                                                                                                                                                                        |
| Camera / picker | `expo-image-picker`, `expo-image-manipulator` (resize to 1080px, WebP/JPEG q≈0.7)                                                                                   | Uploads < 250 KB                                                                                                                                                                                |
| Barcode         | `expo-camera` barcode scanning                                                                                                                                      | Master catalog match                                                                                                                                                                            |
| Location        | `expo-location` (+ `expo-task-manager` foreground service for riders on active job)                                                                                 |                                                                                                                                                                                                 |
| Maps            | `react-native-maps` (Google provider) for display; **deep link to Google Maps app** for navigation                                                                  | Navigation is free & familiar                                                                                                                                                                   |
| Push            | Firebase Cloud Messaging via `expo-notifications` (use **FCM device tokens** directly, not Expo push service, so backend controls delivery & custom sound channels) | High-priority channel with custom ringtone for shop orders                                                                                                                                      |
| Errors          | Sentry React Native                                                                                                                                                 | Crash + JS error reporting                                                                                                                                                                      |
| Testing         | Vitest for app logic (translations), Android bundle build check; React Native Testing Library + **Maestro** E2E added with the development build (M3)               |                                                                                                                                                                                                 |

Minimum Android: API 26 (8.0). Target SDK: whatever Google Play currently requires.
Enable Hermes, R8/ProGuard, ABI splits via AAB.

## 2. Backend — `apps/api`

| Need                    | Choice                                                                                                                                                                       | Why                                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Runtime                 | Node.js LTS (≥ 22.12, CI uses 24)                                                                                                                                            | Same language as apps                                                                 |
| Framework               | **NestJS 12 (ESM)**                                                                                                                                                          | Modules, DI, guards (RBAC), interceptors, built-in Socket.IO gateway, well understood |
| Validation / contracts  | Zod schemas in `packages/shared/src/contracts`; a small Zod pipe + OpenAPI decorator in `apps/api/src/common/zod.ts` (D-032 — nestjs-zod does not support NestJS 12 yet)     | One schema → server validation, OpenAPI docs, app requests                            |
| ORM                     | **Prisma** (migrations + typed queries) + `$queryRaw`/TypedSQL for PostGIS & search                                                                                          | Productive; raw SQL where Prisma can't express geography                              |
| DB                      | PostgreSQL 17 with **PostGIS 3.7**, `pg_trgm`, `unaccent`, `citext`                                                                                                          | Geo, fuzzy Roman-Urdu search                                                          |
| Cache / queues          | Redis 7 + **BullMQ**                                                                                                                                                         | Delayed jobs (timeouts, offer TTL), retries, rate limits                              |
| Realtime                | Socket.IO + `@socket.io/redis-adapter`                                                                                                                                       | Rooms per order / rider                                                               |
| Auth                    | Own implementation: SMS OTP → JWT access (15 min, EdDSA/RS256) + opaque rotating refresh tokens                                                                              | Phone-first; no vendor lock-in. See [05](plan/05-auth-and-identity.md)                |
| Passwords (admin only)  | argon2id + TOTP (otplib)                                                                                                                                                     |                                                                                       |
| Encryption at app level | AES-256-GCM envelope encryption for CNIC numbers; key from secret manager/KMS                                                                                                |                                                                                       |
| Files                   | S3-compatible: **Cloudflare R2** (prod), RustFS (local) via AWS SDK v3 presigned URLs                                                                                        | R2 has no egress fees                                                                 |
| Image processing        | `sharp` in a worker (thumbnails 200/400/800 px WebP, strip EXIF/GPS metadata)                                                                                                |                                                                                       |
| Logging                 | `pino` JSON logs with request id; ship to Grafana Loki / Better Stack                                                                                                        |                                                                                       |
| Metrics / tracing       | OpenTelemetry → Prometheus/Grafana (or Grafana Cloud free tier)                                                                                                              |                                                                                       |
| Errors                  | Sentry Node                                                                                                                                                                  |                                                                                       |
| API docs / client       | OpenAPI at `/docs` (generated from the Zod contracts); `packages/api-client` is a typed client built directly on the same contracts (D-035) instead of orval code generation | No generated code to keep in sync                                                     |
| Testing                 | Vitest (unit), Supertest + **Testcontainers** (Postgres/PostGIS, Redis) for integration                                                                                      | Real DB in tests                                                                      |
| Load tests              | k6                                                                                                                                                                           |                                                                                       |

## 3. Admin panel — `apps/admin`

Next.js (App Router, same version as `apps/web`), Tailwind v4 + **Preline UI**
(already used by the existing site), TanStack Table for queues, Recharts for
finance charts, the generated `api-client`. Server-side session cookie
(httpOnly, SameSite=Strict) that wraps the API admin token — the browser never
sees the bearer token. **Important:** this Next.js version differs from older
ones; read `node_modules/next/dist/docs/` before writing code (see `AGENTS.md`).

## 4. Legal pages site — `apps/web`

**QareebGo is not sold on the web.** This tiny Next.js site exists only because Google Play requires
public web links. Today it holds the old demo (the app's design reference) until task 3.2; in task 6.4
it is cut down to: `/` (what QareebGo is + "Get it on Google Play"), `/privacy`, `/terms`,
`/delete-account` (Play policy), `/support`. No catalog, no basket, no ordering.

## 5. Third-party services

| Service             | Choice (R1)                                                                                                                                                        | Abstraction             | Alternative                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------- | --------------------------------------------------------- |
| SMS OTP & alerts    | A Pakistani bulk-SMS aggregator with an OTP/transactional route (masking ID "QareebGo") — choose after price/deliverability test across Jazz, Zong, Telenor, Ufone | `SmsProvider` interface | Twilio Verify (expensive), WhatsApp Business OTP template |
| Push                | Firebase Cloud Messaging (HTTP v1 API)                                                                                                                             | `PushProvider`          | —                                                         |
| Maps display        | Google Maps SDK for Android via `react-native-maps`                                                                                                                | —                       | MapLibre + OSM tiles                                      |
| Routing / distance  | R1: haversine × road factor (1.3, tunable per district). R2: self-hosted **OSRM** with Pakistan OSM extract                                                        | `DistanceService`       | Google Distance Matrix (paid)                             |
| Category suggestion | Keyword dictionary + trigram first; LLM (Claude, smallest/cheapest current model) only as fallback — see [07](plan/07-catalog-and-categories.md)                   | `CategorySuggester`     | —                                                         |
| Payments (R2)       | JazzCash & Easypaisa merchant APIs                                                                                                                                 | `PaymentProvider`       | Bank IPG                                                  |
| KYC automation (R3) | NADRA Verisys (requires agreement) or a licensed KYC vendor                                                                                                        | `KycProvider`           | Manual review (R1)                                        |
| Email (admin only)  | Resend / SES                                                                                                                                                       | `MailProvider`          | —                                                         |

Every external service sits behind an interface with a **console/fake
implementation** used in local dev and tests.

## 6. Tooling

- **pnpm** workspaces + **Turborepo** (cached `lint`, `typecheck`, `test`, `build`).
- ESLint (flat config) + Prettier (tabs, single quotes — matches existing repo).
- Husky + lint-staged pre-commit; commitlint (Conventional Commits).
- GitHub Actions CI; EAS Build/Submit for Android; Docker for API.
- Renovate for dependency updates; `pnpm audit` in CI (fail on high/critical in prod deps).

<!-- ===== END docs/plan/03-tech-stack.md ===== -->

---

<!-- ===== BEGIN docs/plan/04-database.md ===== -->

> **Source file:** `docs/plan/04-database.md`

# 04 — Database Design

PostgreSQL 17 (PostGIS 3.7) with extensions: `postgis`, `pg_trgm`, `unaccent`, `citext`, `pgcrypto`.
Prisma owns migrations (`apps/api/prisma/migrations`); PostGIS columns, GIN/GiST
indexes, generated `tsvector` columns, partitioning and triggers are added with
hand-written SQL inside Prisma migrations.

## 1. Conventions

- Primary keys: `id uuid` (UUIDv7 generated in app → time-ordered, index friendly).
  Human-facing order numbers are separate (`QG-24-000123`).
- Every table: `created_at timestamptz not null default now()`, `updated_at timestamptz`.
- Money: `bigint` **paisa**. Column names end in `_paisa`. Never `float`/`numeric` for money in app code.
- Rates: integer **basis points** (`_bps`, 1 % = 100 bps).
- Enums: Postgres enums mirrored in `packages/shared/src/enums.ts`.
- Soft delete only where needed (`deleted_at`) — users (for account deletion anonymisation), products. Orders and ledger are **never** deleted or updated destructively.
- Geography: `geography(Point, 4326)` columns named `location`; also keep `lat`/`lng` doubles for easy reads.
- Multi-district: `district_id` on shops, riders, addresses, orders — every list query filters by district.
- Text in two languages: `name_en`, `name_ur`.

## 2. Entity-relationship overview

```mermaid
erDiagram
    users ||--o{ user_roles : has
    users ||--o{ sessions : has
    users ||--o{ devices : has
    users ||--o{ addresses : has
    users ||--o| shops : owns
    users ||--o| rider_profiles : is
    districts ||--o{ shops : contains
    districts ||--o{ service_areas : has
    shops ||--o{ products : lists
    categories ||--o{ categories : parent
    categories ||--o{ products : classifies
    master_products ||--o{ products : template
    products ||--o{ product_images : has
    verification_requests ||--o{ verification_documents : has
    users ||--o{ orders : places
    shops ||--o{ orders : receives
    orders ||--o{ order_items : contains
    orders ||--o{ order_events : history
    orders ||--o| deliveries : shipped_by
    deliveries ||--o{ delivery_offers : offered
    rider_profiles ||--o{ deliveries : carries
    deliveries ||--o{ proof_photos : proves
    ledger_transactions ||--o{ ledger_entries : lines
    ledger_accounts ||--o{ ledger_entries : posts
    orders ||--o{ reviews : rated
    orders ||--o{ tickets : disputes
```

## 3. Tables

### 3.1 Identity & access

**users**

| column            | type                                                         | notes                                                        |
| ----------------- | ------------------------------------------------------------ | ------------------------------------------------------------ |
| id                | uuid pk                                                      |                                                              |
| phone_e164        | citext unique not null                                       | `+923001234567`; normalised                                  |
| full_name         | text                                                         |                                                              |
| preferred_lang    | enum `lang` (`ur`,`en`) default `ur`                         |                                                              |
| status            | enum `user_status` (`ACTIVE`,`SUSPENDED`,`BANNED`,`DELETED`) |                                                              |
| phone_verified_at | timestamptz                                                  |                                                              |
| last_login_at     | timestamptz                                                  |                                                              |
| deleted_at        | timestamptz                                                  | on deletion: phone replaced by `deleted:<uuid>`, name nulled |

**user_roles** — `(user_id, role)` pk; `role` enum `BUYER|SHOP_OWNER|RIDER`; `granted_at`.
A role row exists once the user _starts_ onboarding; _capabilities_ come from KYC status.

**sessions** (refresh tokens)

| column                               | type            | notes                                                  |
| ------------------------------------ | --------------- | ------------------------------------------------------ |
| id                                   | uuid pk         | session id (`sid` claim)                               |
| user_id                              | uuid fk         |                                                        |
| device_id                            | uuid fk devices |                                                        |
| refresh_token_hash                   | bytea           | SHA-256 of opaque token                                |
| family_id                            | uuid            | rotation family; reuse of an old token ⇒ revoke family |
| expires_at, revoked_at, last_used_at | timestamptz     |                                                        |
| ip, user_agent                       | text            |                                                        |

**devices** — `id`, `user_id`, `platform` (`android`), `app_version`, `fcm_token` (unique, nullable), `locale`, `last_seen_at`, `integrity_verdict` (R2).

**admin_users** — separate from `users`: `id`, `email citext unique`, `password_hash` (argon2id),
`totp_secret_enc` (encrypted), `admin_role` enum (`SUPER_ADMIN`,`OPS`,`FINANCE`,`CATALOG`,`SUPPORT`),
`district_ids uuid[]` (scope), `status`, `last_login_at`, `failed_attempts`, `locked_until`.

**audit_logs** (append-only; revoke UPDATE/DELETE from app role)
`id`, `actor_type` (`ADMIN`,`USER`,`SYSTEM`), `actor_id`, `action` (e.g. `shop.approve`),
`entity_type`, `entity_id`, `before jsonb`, `after jsonb`, `ip`, `created_at`.
Index `(entity_type, entity_id)`, `(actor_id, created_at)`.

### 3.2 Geography

**districts** — `id`, `name_en`, `name_ur`, `province`, `is_live bool`, `center geography(Point)`, `timezone` default `Asia/Karachi`.

**service_areas** — `id`, `district_id`, `name` (tehsil/town), `boundary geography(MultiPolygon)` (GiST index), `is_active`.

**addresses** — `id`, `user_id`, `district_id`, `label` (Home/Shop/Other), `landmark_text` (required, free text), `area_name`,
`location geography(Point)` (GiST), `lat`, `lng`, `contact_phone`, `is_default`.

### 3.3 Verification (KYC)

**verification_requests**

| column                   | type                                                                       | notes                                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| id                       | uuid pk                                                                    |                                                                                                                                 |
| subject_type             | enum `SHOP`/`RIDER`                                                        |                                                                                                                                 |
| subject_id               | uuid                                                                       | shop id or rider_profile id                                                                                                     |
| user_id                  | uuid fk                                                                    |                                                                                                                                 |
| status                   | enum `DRAFT`,`SUBMITTED`,`UNDER_REVIEW`,`NEEDS_INFO`,`APPROVED`,`REJECTED` |                                                                                                                                 |
| cnic_enc                 | bytea                                                                      | AES-GCM encrypted CNIC number                                                                                                   |
| cnic_hmac                | bytea                                                                      | HMAC-SHA256(cnic) — **unique per subject_type among APPROVED** (one CNIC → one shop / one rider); also checked against ban list |
| full_name_on_cnic        | text                                                                       |                                                                                                                                 |
| date_of_birth            | date                                                                       | riders must be 18+                                                                                                              |
| reviewer_admin_id        | uuid                                                                       |                                                                                                                                 |
| decision_reason          | text                                                                       | shown to user when rejected / needs info                                                                                        |
| submitted_at, decided_at | timestamptz                                                                |                                                                                                                                 |
| version                  | int                                                                        | resubmissions create a new row; previous kept for history                                                                       |

**verification_documents** — `id`, `request_id`, `doc_type` enum
(`CNIC_FRONT`,`CNIC_BACK`,`SELFIE`,`SELFIE_WITH_CNIC`,`SHOP_FRONT`,`DRIVING_LICENSE`,`VEHICLE_REGISTRATION`,`VEHICLE_PHOTO`,`GUARANTOR_CNIC`,`OTHER`),
`file_id` fk files, `captured_lat`, `captured_lng`, `captured_at`.

**banned_identities** — `cnic_hmac`, `phone_e164`, `reason`, `banned_by`, `created_at`.

### 3.4 Shops

**shops**

| column                                    | type                                                      | notes                                                    |
| ----------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------- |
| id                                        | uuid pk                                                   |                                                          |
| owner_user_id                             | uuid fk users unique                                      | one shop per owner in R1                                 |
| district_id                               | uuid fk                                                   |                                                          |
| name, name_ur                             | text                                                      |                                                          |
| slug                                      | citext unique                                             |                                                          |
| shop_type                                 | text                                                      | e.g. Kiryana, Hardware, Electronics (free for analytics) |
| phone_public                              | text                                                      | shown to buyers for calls                                |
| address_text, landmark_text               | text                                                      |                                                          |
| location                                  | geography(Point) GiST                                     | captured on-site at registration                         |
| status                                    | enum `PENDING_VERIFICATION`,`ACTIVE`,`SUSPENDED`,`CLOSED` | only `ACTIVE` shops are visible/can list                 |
| is_open                                   | bool                                                      | manual toggle                                            |
| auto_accept                               | bool default false                                        |                                                          |
| delivery_mode                             | enum `PLATFORM`,`SELF`,`BOTH`                             |                                                          |
| max_delivery_km                           | int default 10                                            |                                                          |
| min_order_paisa                           | bigint default 0                                          |                                                          |
| commission_override_bps                   | int null                                                  | negotiated rate                                          |
| rating_avg numeric(2,1), rating_count int |                                                           | denormalised                                             |
| logo_file_id, cover_file_id               | uuid                                                      |                                                          |

**shop_hours** — `shop_id`, `weekday 0-6`, `opens_at time`, `closes_at time`, `closed bool`.

**payout_accounts** — `id`, `owner_type` (`SHOP`,`RIDER`), `owner_id`, `method` (`JAZZCASH`,`EASYPAISA`,`BANK`),
`account_title`, `account_number_enc`, `bank_name`, `is_verified`, `created_at`. Changing it requires admin re-verification (fraud control).

### 3.5 Catalog

**categories** (admin-maintained tree, max depth 3)

| column                       | type                                 | notes                                              |
| ---------------------------- | ------------------------------------ | -------------------------------------------------- |
| id                           | uuid pk                              |                                                    |
| parent_id                    | uuid null fk                         |                                                    |
| slug                         | text unique                          | `grocery.cooking-oil` style path                   |
| path                         | ltree or text                        | for subtree queries (`ltree` ext optional)         |
| level                        | smallint 1-3                         |                                                    |
| name_en, name_ur, name_roman | text                                 |                                                    |
| icon_key, image_file_id      |                                      |                                                    |
| default_size_class           | enum `S`,`M`,`L`,`XL`                |                                                    |
| requires_vehicle             | enum `BIKE`,`RICKSHAW`,`PICKUP` null | e.g. freezers → `PICKUP`                           |
| commission_bps               | int null                             | inherit from parent if null                        |
| is_restricted                | bool                                 | needs admin approval (medicines, gas cylinders...) |
| is_active, sort_order        |                                      |                                                    |

**category_keywords** — `id`, `category_id`, `term` (normalised lowercase), `lang` (`en`,`ur`,`roman`), `weight smallint`.
GIN trigram index on `term`. Seeded from `packages/category-seed`, grows from admin corrections.

**search_synonyms** — `id`, `group_id`, `term` (normalised), `lang`. GIN trigram on `term`. e.g. group {sugar, cheeni, چینی}.

**category_suggestion_cache** — `normalised_text` pk, `suggestions jsonb`, `source` (`KEYWORD`,`LLM`), `created_at`. 90-day TTL.

**category_suggestion_log** — `id`, `shop_id`, `product_id null`, `input_text`, `suggested_ids uuid[]`, `chosen_id`, `source`, `created_at`. Feeds the learning loop.

**master_products** (global product templates shopkeepers pick from)
`id`, `category_id`, `name_en`, `name_ur`, `name_roman`, `brand`, `unit_label` ("1 kg", "500 ml"),
`barcode` (unique null), `default_image_file_id`, `size_class`, `weight_grams`, `search_tsv` (generated), `is_active`.

**products**

| column                               | type                                                                  | notes                                                    |
| ------------------------------------ | --------------------------------------------------------------------- | -------------------------------------------------------- |
| id                                   | uuid pk                                                               |                                                          |
| shop_id                              | uuid fk                                                               |                                                          |
| district_id                          | uuid                                                                  | denormalised for filtering                               |
| category_id                          | uuid fk (leaf)                                                        |                                                          |
| master_product_id                    | uuid null                                                             |                                                          |
| name, name_ur                        | text                                                                  |                                                          |
| description                          | text                                                                  |                                                          |
| unit_label                           | text                                                                  |                                                          |
| price_paisa                          | bigint not null check > 0                                             |                                                          |
| compare_at_paisa                     | bigint null                                                           | strike-through price                                     |
| stock_mode                           | enum `TOGGLE`,`TRACKED`                                               |                                                          |
| in_stock                             | bool                                                                  | for TOGGLE                                               |
| stock_qty                            | int null                                                              | for TRACKED, check ≥ 0                                   |
| size_class                           | enum                                                                  | default from category                                    |
| weight_grams                         | int null                                                              |                                                          |
| status                               | enum `DRAFT`,`PENDING_REVIEW`,`ACTIVE`,`REJECTED`,`HIDDEN`,`ARCHIVED` | restricted categories & flagged items → `PENDING_REVIEW` |
| category_source                      | enum `SHOPKEEPER`,`SUGGESTED`,`MASTER`,`ADMIN`                        | to measure suggester quality                             |
| search_tsv                           | tsvector generated (name + name_ur + category names)                  | GIN                                                      |
| rating_avg, rating_count, sold_count |                                                                       | denormalised                                             |
| deleted_at                           |                                                                       |                                                          |

Indexes: `(shop_id, status)`, `(district_id, category_id, status)`, GIN(`search_tsv`), GIN trigram on `name`.

**product_images** — `id`, `product_id`, `file_id`, `sort_order`. Max 5.

### 3.6 Orders

**orders**

| column                                                                      | type                                                         | notes                                              |
| --------------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------- |
| id                                                                          | uuid pk                                                      |                                                    |
| order_no                                                                    | text unique                                                  | `QG-` + yearly sequence                            |
| buyer_user_id, shop_id, district_id                                         | uuid                                                         |                                                    |
| status                                                                      | enum — see [08](plan/08-orders-and-delivery.md)              |                                                    |
| address_snapshot                                                            | jsonb                                                        | landmark, lat/lng, phone at time of order          |
| delivery_location                                                           | geography(Point)                                             |                                                    |
| fulfilment                                                                  | enum `PLATFORM_DELIVERY`,`SHOP_DELIVERY`,`PICKUP_BY_BUYER`   |                                                    |
| items_subtotal_paisa                                                        | bigint                                                       |                                                    |
| delivery_fee_paisa                                                          | bigint                                                       |                                                    |
| service_fee_paisa                                                           | bigint default 0                                             | optional small buyer fee                           |
| discount_paisa                                                              | bigint default 0                                             |                                                    |
| total_paisa                                                                 | bigint                                                       | = subtotal + delivery + service − discount (CHECK) |
| commission_paisa                                                            | bigint                                                       | sum of item commissions                            |
| payment_method                                                              | enum `COD`,`JAZZCASH`,`EASYPAISA`                            |                                                    |
| payment_status                                                              | enum `PENDING`,`COLLECTED`,`PAID_ONLINE`,`REFUNDED`,`FAILED` |                                                    |
| buyer_note                                                                  | text                                                         |                                                    |
| cancel_reason_code, cancelled_by                                            |                                                              |                                                    |
| idempotency_key                                                             | text                                                         | unique per buyer                                   |
| placed_at, confirmed_at, ready_at, delivered_at, completed_at, cancelled_at | timestamptz                                                  |                                                    |

Indexes: `(shop_id, status, placed_at desc)`, `(buyer_user_id, placed_at desc)`, `(district_id, status)`.

**order_items** — `id`, `order_id`, `product_id`, `name_snapshot`, `unit_label_snapshot`, `image_snapshot`,
`unit_price_paisa`, `quantity int check 1..99`, `line_total_paisa`, `commission_bps`, `commission_paisa`, `size_class`.

**order_events** (append-only) — `id`, `order_id`, `from_status`, `to_status`, `actor_type`, `actor_id`, `reason`, `meta jsonb`, `created_at`.

**outbox** — `id`, `aggregate_type`, `aggregate_id`, `event_type`, `payload jsonb`, `created_at`, `published_at null`. Relay polls `published_at is null` (with `FOR UPDATE SKIP LOCKED`).

**idempotency_keys** — `key`, `user_id`, `request_hash`, `response jsonb`, `status_code`, `created_at` (TTL 24h via cleanup job).

### 3.7 Delivery

**rider_profiles**

| column                                                   | type                                                      | notes                                                                     |
| -------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------- |
| id                                                       | uuid pk                                                   |                                                                           |
| user_id                                                  | uuid unique                                               |                                                                           |
| district_id                                              | uuid                                                      |                                                                           |
| vehicle_class                                            | enum `BIKE`,`RICKSHAW`,`PICKUP`                           |                                                                           |
| vehicle_number                                           | text                                                      |                                                                           |
| vehicle_capacity_kg                                      | int                                                       |                                                                           |
| status                                                   | enum `PENDING_VERIFICATION`,`ACTIVE`,`SUSPENDED`,`BANNED` |                                                                           |
| availability                                             | enum `OFFLINE`,`ONLINE`,`ON_JOB`                          |                                                                           |
| trust_tier                                               | enum `NEW`,`STANDARD`,`TRUSTED`                           | controls max parcel value & cash limit                                    |
| max_parcel_value_paisa                                   | bigint                                                    | from tier, admin can override                                             |
| cash_limit_paisa                                         | bigint                                                    |                                                                           |
| cash_in_hand_paisa                                       | bigint                                                    | **denormalised from ledger**, recomputed by job; source of truth = ledger |
| rating_avg, rating_count, completed_count, decline_count |                                                           |                                                                           |
| last_location                                            | geography(Point)                                          | updated at most every 60 s (fresh value lives in Redis)                   |
| last_seen_at                                             | timestamptz                                               |                                                                           |

**deliveries**

| column                                                   | type                                            | notes                                 |
| -------------------------------------------------------- | ----------------------------------------------- | ------------------------------------- |
| id                                                       | uuid pk                                         |                                       |
| order_id                                                 | uuid unique                                     |                                       |
| status                                                   | enum — see [08](plan/08-orders-and-delivery.md) |                                       |
| required_vehicle                                         | enum                                            |                                       |
| packages_count                                           | smallint                                        |                                       |
| est_weight_kg                                            | numeric(6,1)                                    |                                       |
| size_class                                               | enum                                            |                                       |
| is_fragile                                               | bool                                            |                                       |
| declared_value_paisa                                     | bigint                                          |                                       |
| pickup_location, drop_location                           | geography(Point)                                |                                       |
| distance_m                                               | int                                             | estimated                             |
| rider_fee_paisa                                          | bigint                                          | rider earning                         |
| platform_delivery_cut_paisa                              | bigint                                          |                                       |
| bump_paisa                                               | bigint default 0                                | shop-added incentive                  |
| rider_id                                                 | uuid null fk rider_profiles                     |                                       |
| pickup_code_hash                                         | bytea                                           | 4-digit code hashed with per-row salt |
| delivery_otp_hash                                        | bytea                                           |                                       |
| otp_attempts                                             | smallint                                        | lock after 5                          |
| current_wave                                             | smallint                                        |                                       |
| searching_since, assigned_at, picked_up_at, delivered_at | timestamptz                                     |                                       |
| failure_reason                                           | text                                            |                                       |

**delivery_offers** — `id`, `delivery_id`, `rider_id`, `wave`, `distance_m`, `sent_at`, `expires_at`,
`response` enum (`PENDING`,`ACCEPTED`,`DECLINED`,`EXPIRED`,`LOST` (someone else won)), `responded_at`.
Unique `(delivery_id, rider_id)`.

**location_pings** — **partitioned by day** (`created_at`): `rider_id`, `delivery_id null`, `location geography(Point)`,
`accuracy_m`, `speed_mps`, `created_at`. Retention 90 days (drop old partitions via `pg_partman` or cron job).

**proof_photos** — `id`, `delivery_id`, `kind` (`PICKUP`,`DELIVERY`,`RETURN`,`DAMAGE`), `file_id`, `lat`, `lng`, `taken_at`.

**call_logs** (R1 lightweight) — `delivery_id`, `caller_role`, `callee_role`, `initiated_at` (we log that the in-app call button was tapped; the call itself is a normal phone call).

### 3.8 Money (see [09](plan/09-payments-commission-ledger.md))

**ledger_accounts** — `id`, `code` (e.g. `PLATFORM:COMMISSION_REVENUE`, `SHOP:{id}:PAYABLE`, `RIDER:{id}:CASH_CUSTODY`), `owner_type`, `owner_id`, `type` (`ASSET`,`LIABILITY`,`REVENUE`,`EXPENSE`), `currency` default `PKR`.

**ledger_transactions** — `id`, `kind` (`ORDER_DELIVERED`,`COD_DEPOSIT`,`PAYOUT`,`REFUND`,`ADJUSTMENT`, ...), `reference_type`, `reference_id`, `idempotency_key unique`, `memo`, `created_by`, `created_at`.

**ledger_entries** — `id`, `transaction_id`, `account_id`, `direction` (`DEBIT`,`CREDIT`), `amount_paisa bigint check > 0`, `created_at`.
Deferred constraint trigger: per transaction Σ debits = Σ credits. No UPDATE/DELETE grants.
Balances: materialised `account_balances (account_id, balance_paisa, updated_at)` maintained in the same transaction.

**commission_rules** — `id`, `scope` (`GLOBAL`,`DISTRICT`,`CATEGORY`,`SHOP`), `scope_id`, `rate_bps`, `min_paisa`, `max_paisa`, `valid_from`, `valid_to`, `created_by`.

**delivery_fee_rules** — `id`, `district_id`, `vehicle_class`, `base_paisa`, `per_km_paisa`, `min_paisa`, `free_km`, `platform_cut_bps`, `night_surcharge_bps`, `valid_from`, `valid_to`.

**cash_deposits** — `id`, `rider_id`, `amount_paisa`, `method` (`JAZZCASH`,`EASYPAISA`,`BANK`,`OFFICE`), `reference_no`, `proof_file_id`, `status` (`SUBMITTED`,`VERIFIED`,`REJECTED`), `verified_by`, `verified_at`.

**payouts** — `id`, `owner_type`, `owner_id`, `period_start`, `period_end`, `amount_paisa`, `payout_account_id`, `status` (`DRAFT`,`APPROVED`,`PAID`,`FAILED`), `external_ref`, `paid_at`, `approved_by`.

**payments** (R2 online) — `id`, `order_id`, `provider`, `provider_txn_id unique`, `amount_paisa`, `status`, `raw_callback jsonb`, timestamps.

### 3.9 Engagement & support

**reviews** — `id`, `order_id`, `author_user_id`, `target_type` (`SHOP`,`RIDER`,`PRODUCT`), `target_id`, `stars 1..5`, `comment`, `is_hidden`. Unique `(order_id, author_user_id, target_type, target_id)`.

**tickets** — `id`, `order_id null`, `opened_by_user_id`, `category` (`MISSING_ITEM`,`DAMAGED`,`WRONG_ITEM`,`NOT_DELIVERED`,`RIDER_BEHAVIOUR`,`PAYMENT`,`OTHER`), `status` (`OPEN`,`IN_PROGRESS`,`RESOLVED`,`REJECTED`), `assigned_admin_id`, `resolution`, `resolution_amount_paisa`.
**ticket_messages** — `id`, `ticket_id`, `author_type`, `author_id`, `body`, `attachment_file_id`.

**notifications** — `id`, `user_id`, `type`, `title`, `body`, `data jsonb`, `read_at`, `created_at`. Index `(user_id, created_at desc)`. Retention 90 days.

### 3.10 Platform

**files** — `id`, `bucket` (`public`,`private`), `key`, `mime`, `size_bytes`, `sha256`, `owner_user_id`, `purpose` (`PRODUCT_IMAGE`,`KYC`,`PROOF`,`DEPOSIT_PROOF`,`TICKET`), `status` (`PENDING_UPLOAD`,`READY`,`REJECTED`), `created_at`.

**app_settings** — `key` pk, `value jsonb`, `updated_by`, `updated_at` (timeouts, limits, feature flags, min supported app version).

## 4. Key queries & their indexes

| Query                                      | Implementation                                                                                                             |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Nearby open shops for a buyer              | `ST_DWithin(shops.location, :point, :radius)` + `status='ACTIVE'`, GiST on `location`, order by `ST_Distance`              |
| Products in a category subtree in district | `category_id = ANY(:leafIds)` + `(district_id, category_id, status)` index                                                 |
| Product search                             | `search_tsv @@ websearch_to_tsquery('simple', unaccent(:q))` OR `name % :q` (trigram), ranked; boosted by distance & stock |
| Eligible riders near shop                  | Redis `GEOSEARCH` on online riders (fast path) → filter in SQL by status/tier/cash limit/vehicle                           |
| Shop's pending orders                      | `(shop_id, status, placed_at desc)`                                                                                        |
| Ledger balance                             | `account_balances` row; full recompute job nightly compares Σ entries                                                      |

## 5. Migrations, seeding, backups

- **Migrations**: `prisma migrate dev` locally; `prisma migrate deploy` in CI/CD before new API version starts. Rules: expand → migrate data → contract (never drop/rename a column in the same release that stops using it).
- **Seed**: districts, service areas, full category tree + keywords (`packages/category-seed`), fee & commission defaults, a SUPER_ADMIN from env, demo shops/products for `local`/`staging` only.
- **Backups**: managed Postgres daily snapshots (≥ 14 days) + point-in-time recovery (WAL) 7 days; weekly logical dump to a different provider/bucket; quarterly restore drill.
- **DB roles**: `app_rw` (no DDL, no UPDATE/DELETE on ledger_*/audit_logs/order_events), `migrator` (DDL), `readonly_analytics` (replica).

## 6. Data retention

| Data                        | Retention                                                                   |
| --------------------------- | --------------------------------------------------------------------------- |
| Orders, order_items, ledger | Indefinite (financial records; minimum required by tax law)                 |
| location_pings              | 90 days                                                                     |
| KYC documents               | While account active + 1 year after closure, then delete files, keep hashes |
| Proof photos                | 180 days unless linked to an open ticket                                    |
| Notifications               | 90 days                                                                     |
| Deleted user                | Anonymise PII within 30 days; keep order/ledger rows with anonymised user   |

<!-- ===== END docs/plan/04-database.md ===== -->

---

<!-- ===== BEGIN docs/plan/05-auth-and-identity.md ===== -->

> **Source file:** `docs/plan/05-auth-and-identity.md`

# 05 — Authentication, Authorization & Identity Verification

## 1. App users: phone + OTP

No passwords for buyers/shops/riders — rural users forget them and SIM = identity in Pakistan
(SIMs are biometrically registered to a CNIC).

### Flow

```mermaid
sequenceDiagram
    participant App
    participant API
    participant Redis
    participant SMS
    App->>API: POST /auth/otp/request {phone, purpose:"login"}
    API->>API: normalise to E.164 (+92), check ban list, rate limits
    API->>Redis: store HMAC(otp), attempts=0, TTL 5 min
    API->>SMS: send "QareebGo code: 4821" (+ Android SMS Retriever hash)
    API-->>App: {requestId, resendAfterSec: 60}
    App->>API: POST /auth/otp/verify {requestId, code, deviceInfo}
    API->>Redis: compare constant-time, attempts++ (max 5)
    API->>API: upsert user, create device + session
    API-->>App: {accessToken (15 min), refreshToken (30 days), user, roles, capabilities}
```

Rules:

- OTP: 6 digits (4 is too guessable at scale), single use, 5-minute TTL, max 5 verify attempts per request.
- Rate limits (Redis sliding window): per phone 3 requests / 10 min and 10 / day; per IP 20 / hour; per device 10 / day. Global SMS budget circuit-breaker (alert + stop if spend spikes — protects against SMS-pumping fraud).
- Only `+92` mobile numbers accepted in R1 (`3xx xxxxxxx`).
- Auto-fill on Android via **SMS Retriever API** (no SMS read permission needed).
- In `local`/`staging`, a fixed OTP for allow-listed test numbers only (never in prod — enforced by config validation).

### Tokens

- **Access token**: JWT, 15 min, signed with EdDSA (Ed25519) or RS256; key id (`kid`) for rotation. Claims: `sub` (user id), `sid` (session id), `roles`, `cap` (capability flags e.g. `shop:active`, `rider:active`), `did` (district id). No PII in token.
- **Refresh token**: 256-bit random opaque string, stored **hashed** in `sessions`. **Rotated** on every use; presenting an already-used token revokes the whole family (theft detection).
- Mobile stores both in `expo-secure-store` (Android Keystore-backed).
- Logout = revoke session. "Log out of all devices" revokes all sessions.
- Capabilities in the token can be stale for ≤ 15 min; **sensitive actions re-check the DB** (shop status before listing a product, rider status before accepting a job). Suspending a user also revokes their sessions immediately.

### Device trust (R2)

Google **Play Integrity API** verdict on login and on rider job acceptance; store verdict on `devices`. Riders/shops on rooted/emulated devices get flagged for review rather than hard-blocked initially.

## 2. Authorization

### 2.1 Role & capability model

| Capability         | Granted when                                                                 |
| ------------------ | ---------------------------------------------------------------------------- |
| `buyer`            | any active user                                                              |
| `shop:onboarding`  | has `SHOP_OWNER` role, shop not yet approved — can edit their KYC draft only |
| `shop:active`      | shop `ACTIVE` — can manage products, orders, request riders                  |
| `rider:onboarding` | `RIDER` role, profile pending                                                |
| `rider:active`     | rider `ACTIVE` — can go online, accept jobs                                  |

### 2.2 Enforcement layers (NestJS)

1. `JwtAuthGuard` (global) — validates token; `@Public()` for open routes.
2. `CapabilityGuard` with `@RequireCap('shop:active')`.
3. **Ownership checks in the service layer** (prevents IDOR): every query for a shop resource is scoped `WHERE shop_id = currentUser.shopId`; every order read checks the caller is the buyer, the shop owner, the assigned rider, or an admin. Never trust an id from the client alone.
4. Postgres row-level security is _not_ used in R1 (complexity), but repository helpers make scoping mandatory (`shopScoped(ctx)`), and integration tests assert cross-tenant access returns 404.

### 2.3 What each party can see about the others (privacy)

| Data                           | Buyer sees         | Shop sees               | Rider sees                              |
| ------------------------------ | ------------------ | ----------------------- | --------------------------------------- |
| Buyer name                     | —                  | first name              | first name                              |
| Buyer phone                    | —                  | yes, while order active | yes, only from assignment to completion |
| Buyer exact location           | —                  | yes (for distance)      | after accepting the job                 |
| Rider name, photo, vehicle no. | after assignment   | after assignment        | —                                       |
| Rider phone                    | while order active | while order active      | —                                       |
| Shop phone, location           | yes                | —                       | yes                                     |
| CNIC / KYC docs                | never              | never                   | never                                   |

R2 option: number masking (call through a virtual number) if harassment reports appear.

## 3. Admin authentication (separate system)

- Email + password (argon2id) + **mandatory TOTP** 2FA. Optional WebAuthn later.
- Admin panel hosted on `admin.<domain>` behind **Cloudflare Access** (allow-listed staff emails / identity provider) — a second wall before the app login.
- Session: httpOnly, Secure, SameSite=Strict cookie held by the Next.js server; idle timeout 30 min, absolute 12 h.
- Lockout after 5 failed attempts (15 min), alerts on new-country login.
- Admin roles & permissions:

| Permission                                          | SUPER_ADMIN | OPS |                FINANCE                 | CATALOG | SUPPORT |
| --------------------------------------------------- | :---------: | :-: | :------------------------------------: | :-----: | :-----: |
| Review/approve KYC                                  |      ✓      |  ✓  |                                        |         |         |
| View KYC documents                                  |      ✓      |  ✓  |                                        |         |         |
| Suspend/ban users, shops, riders                    |      ✓      |  ✓  |                                        |         |         |
| Manage categories/master catalog, moderate products |      ✓      |     |                                        |    ✓    |         |
| Orders board, reassign rider, cancel                |      ✓      |  ✓  |                                        |         |  view   |
| Tickets / disputes                                  |      ✓      |  ✓  |                                        |         |    ✓    |
| Refunds & adjustments                               |      ✓      |     | ✓ (needs 2nd approver above threshold) |         |         |
| Verify cash deposits, run payouts                   |      ✓      |     |                   ✓                    |         |         |
| Commission & fee rules, app settings                |      ✓      |     |                                        |         |         |
| Manage admin users                                  |      ✓      |     |                                        |         |         |

Admins may be scoped to districts (`district_ids`). Every admin write → `audit_logs`; every KYC document view → audit log entry (`kyc.document.view`).

## 4. Identity verification (KYC)

### 4.1 Shop verification

```mermaid
stateDiagram-v2
    [*] --> DRAFT: user taps "Open your shop"
    DRAFT --> SUBMITTED: all required docs uploaded
    SUBMITTED --> UNDER_REVIEW: admin opens it
    UNDER_REVIEW --> APPROVED
    UNDER_REVIEW --> REJECTED: reason shown
    UNDER_REVIEW --> NEEDS_INFO: what is missing
    NEEDS_INFO --> SUBMITTED: user resubmits
    REJECTED --> DRAFT: may reapply after 7 days
    APPROVED --> [*]
```

**Required from shop owner**

1. Full name as on CNIC, CNIC number (13 digits, format-checked `XXXXX-XXXXXXX-X`), date of birth.
2. CNIC front & back photos (camera only in-app, no gallery — reduces reuse of others' images).
3. Selfie holding the CNIC.
4. Shop front photo showing the signboard — **GPS location and timestamp captured at the same moment**; must be inside a live service area.
5. Shop name, type, phone, opening hours, payout account (title must match CNIC name; mismatch → flagged).

**Admin checklist (shown in panel, all must be ticked)**

- CNIC photo is clear, not edited; name/number match typed values; age ≥ 18.
- Selfie face matches CNIC photo.
- Shop photo GPS matches the pin and is inside the district; signboard name matches.
- CNIC HMAC not in `banned_identities` and not linked to another approved shop.
- Phone call to the shop owner (optional in R1, required for shops in restricted categories).
- Approve → shop `ACTIVE`, user notified, capability granted; reject requires a reason code + text.

### 4.2 Rider verification

Same flow, documents: CNIC front/back, selfie with CNIC, **driving licence** (required for motor vehicles), vehicle registration book (front/back), vehicle photo with readable number plate, emergency contact. For `TRUSTED` tier additionally: guarantor's name, phone, CNIC photo (admin calls guarantor), and optionally a police character certificate.

**Trust tiers**

| Tier     | How to reach                                             | Max parcel value | COD cash limit |
| -------- | -------------------------------------------------------- | ---------------- | -------------- |
| NEW      | approved                                                 | PKR 5,000        | PKR 10,000     |
| STANDARD | 20 completed deliveries, rating ≥ 4.3, no open incidents | PKR 25,000       | PKR 30,000     |
| TRUSTED  | 100 deliveries + guarantor verified + admin approval     | PKR 150,000      | PKR 75,000     |

(Values are defaults in `app_settings`, editable by SUPER_ADMIN.)

### 4.3 Data protection for KYC

- Files go to the **private** bucket via presigned PUT (5 min, exact content-type & max size), never through the API body. Server validates magic bytes & dimensions after upload, strips EXIF _except_ we first copy GPS/time to DB.
- Read access only via presigned GET (60 s) generated for admins with permission; every generation is audit-logged.
- CNIC number: AES-256-GCM encrypted (`cnic_enc`) with a data key from the secret manager; uniqueness via `cnic_hmac` (HMAC-SHA256 with a separate secret). Admin UI shows masked `35202-*****12-3` unless "reveal" (audited).
- Future automation (R3): NADRA Verisys / licensed KYC vendor & selfie liveness — behind `KycProvider` so the flow stays the same.

<!-- ===== END docs/plan/05-auth-and-identity.md ===== -->

---

<!-- ===== BEGIN docs/plan/06-api-spec.md ===== -->

> **Source file:** `docs/plan/06-api-spec.md`

# 06 — API Specification

Base URL: `https://api.<domain>/v1`. JSON, UTF-8. OpenAPI is generated from code
(`/v1/openapi.json`, disabled publicly in prod) and turned into `packages/api-client`.

## 1. Conventions

| Topic       | Rule                                                                                                                                                                                                                                                       |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth        | `Authorization: Bearer <access>`; `@Public` routes listed below                                                                                                                                                                                            |
| IDs         | UUID strings                                                                                                                                                                                                                                               |
| Money       | integer paisa fields `*_paisa`; clients format with `formatPKR()` from `packages/shared`                                                                                                                                                                   |
| Time        | ISO-8601 UTC; clients display in `Asia/Karachi`                                                                                                                                                                                                            |
| Language    | `Accept-Language: ur` or `en` → localised category names, error messages                                                                                                                                                                                   |
| Pagination  | cursor-based: `?limit=20&cursor=<opaque>` → `{ items, nextCursor }` (max limit 50)                                                                                                                                                                         |
| Idempotency | `Idempotency-Key` header **required** on `POST /orders`, `POST /deliveries/:id/accept`, payout & deposit creation, refunds                                                                                                                                 |
| Errors      | `{ "error": { "code": "ORDER_NOT_CANCELLABLE", "message": "localised text", "details": {...}, "requestId": "..." } }` with proper HTTP status (400 validation, 401, 403, 404 for both not-found and not-yours, 409 state conflict, 422 business rule, 429) |
| Versioning  | URL `/v1`; breaking change ⇒ `/v2`. App sends `X-App-Version`; API returns `426` + `minVersion` if too old (forced update screen)                                                                                                                          |
| Rate limits | Headers `RateLimit-*`; Cloudflare edge + Redis per user/IP                                                                                                                                                                                                 |
| Request ID  | `X-Request-Id` echoed; logged everywhere                                                                                                                                                                                                                   |

## 2. Endpoints

### Auth (`@Public` except where noted)

| Method | Path                | Notes                                                                                  |
| ------ | ------------------- | -------------------------------------------------------------------------------------- |
| POST   | `/auth/otp/request` | `{phone, purpose}`                                                                     |
| POST   | `/auth/otp/verify`  | `{requestId, code, device:{platform, appVersion, fcmToken?, locale}}` → tokens         |
| POST   | `/auth/refresh`     | `{refreshToken}` → rotated pair                                                        |
| POST   | `/auth/logout`      | auth; revokes current session                                                          |
| GET    | `/me`               | profile, roles, capabilities, shop/rider summary                                       |
| PATCH  | `/me`               | name, preferred_lang                                                                   |
| PUT    | `/me/device`        | update FCM token / app version                                                         |
| DELETE | `/me`               | account deletion request (blocks if open orders / unpaid balance; otherwise anonymise) |

### Geo & addresses

| GET | `/districts` | live districts (`@Public`) |
| GET | `/geo/resolve?lat&lng` | which district / service area a point is in |
| GET/POST/PATCH/DELETE | `/me/addresses[/:id]` | |

### Catalog & browsing (`@Public`, cached)

| GET | `/categories?districtId` | full tree with product counts (ETag, cache 10 min) |
| GET | `/home?districtId&lat&lng` | tiles, nearby shops, popular products (one call = one screen) |
| GET | `/shops?districtId&lat&lng&categoryId&cursor` | nearby, open first |
| GET | `/shops/:id` | shop + categories it sells |
| GET | `/products?districtId&categoryId&shopId&q&sort&cursor` | sort: `nearest`,`price_asc`,`price_desc`,`popular` |
| GET | `/products/:id` | |
| GET | `/search/suggest?q&districtId` | instant suggestions (products, categories, shops) |

### Buyer orders

| POST | `/checkout/quote` | `{shopId, items:[{productId, qty}], addressId, fulfilment}` → re-priced lines, unavailable items, delivery fee, required vehicle, ETA, `quoteId` |
| POST | `/orders` | `{quoteId, paymentMethod:"COD", note}` + Idempotency-Key |
| GET | `/orders?role=buyer&cursor` | |
| GET | `/orders/:id` | full detail incl. timeline, rider card, delivery OTP (buyer only) |
| POST | `/orders/:id/cancel` | allowed until `READY_FOR_PICKUP` |
| POST | `/orders/:id/reviews` | shop + rider + products |
| POST | `/orders/:id/tickets` | report a problem (with photo) |

### Shop onboarding & management

| POST | `/shop/onboarding` | create draft shop + verification request |
| PATCH | `/shop/onboarding` | update draft fields |
| POST | `/files/upload-url` | `{purpose, mime, sizeBytes}` → `{fileId, url, headers}` (presigned PUT) |
| POST | `/files/:id/complete` | server verifies upload |
| POST | `/shop/onboarding/submit` | |
| GET | `/shop` | my shop + verification status |
| PATCH | `/shop` | open/closed, hours, auto-accept, delivery mode |
| GET | `/shop/products?status&q&cursor` | |
| POST | `/shop/products` | create (status ACTIVE or PENDING_REVIEW) |
| PATCH | `/shop/products/:id` | price, stock, hide |
| POST | `/shop/products/bulk-stock` | `[{id, inStock}]` quick toggles |
| DELETE | `/shop/products/:id` | archive |
| POST | `/catalog/suggest-category` | `{text, lang}` → top 3 category suggestions with confidence |
| GET | `/catalog/master-products?q&barcode&categoryId` | pick a template |
| GET | `/shop/orders?status&cursor` | |
| POST | `/shop/orders/:id/accept` | `{prepMinutes}` |
| POST | `/shop/orders/:id/reject` | `{reasonCode}` |
| POST | `/shop/orders/:id/ready` | marks packed |
| POST | `/shop/orders/:id/request-rider` | `{packagesCount, estWeightKg, sizeClass, isFragile, declaredValuePaisa, bumpPaisa}` → creates delivery & starts dispatch |
| POST | `/shop/orders/:id/self-deliver` | shop delivers; same OTP handover |
| POST | `/shop/orders/:id/dispatch/retry` | after `NO_RIDER_FOUND`, optionally with higher bump |
| GET | `/shop/earnings?from&to` | totals, commission, payouts |
| GET | `/shop/statements/:payoutId` | |

### Rider

| POST | `/rider/onboarding` / PATCH / `/submit` | like shop |
| GET | `/rider` | profile, tier, cash-in-hand, limits |
| POST | `/rider/availability` | `{online: true}` → 422 `CASH_LIMIT_EXCEEDED` / `NOT_APPROVED` |
| POST | `/rider/location` | `{points:[{lat,lng,accuracy,speed,ts}]}` batched; only accepted while ONLINE |
| GET | `/rider/offers` | currently open offers (fallback when socket is down) |
| POST | `/deliveries/:id/accept` | Idempotency-Key; 409 `OFFER_TAKEN` if lost |
| POST | `/deliveries/:id/decline` | `{reasonCode?}` |
| POST | `/deliveries/:id/arrived-pickup` | |
| POST | `/deliveries/:id/pickup` | `{pickupCode, photoFileId}` |
| POST | `/deliveries/:id/arrived-drop` | starts wait timer |
| POST | `/deliveries/:id/deliver` | `{otp, photoFileId, cashCollectedPaisa}` |
| POST | `/deliveries/:id/fail` | `{reasonCode, note}` → return-to-shop flow |
| POST | `/deliveries/:id/returned` | `{returnCode}` shown by shop |
| POST | `/deliveries/:id/call-log` | log call button tap |
| GET | `/rider/jobs?status&cursor` | history |
| GET | `/rider/earnings` | |
| POST | `/rider/cash-deposits` | `{amountPaisa, method, referenceNo, proofFileId}` |

### Notifications

| GET | `/notifications?cursor` | |
| POST | `/notifications/read` | `{ids}` or `{all:true}` |
| POST | `/notifications/ack` | `{notificationId}` — app confirms a push was displayed; cancels the SMS fallback job |

### Admin (`/admin/*`, admin token, permission-checked, audited)

| Area           | Endpoints                                                                                                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verification   | `GET /admin/verifications?type&status`, `GET /admin/verifications/:id`, `POST .../:id/claim`, `POST .../:id/approve`, `.../reject`, `.../needs-info`, `GET /admin/files/:id/view-url` |
| Users          | `GET /admin/users?q`, `POST /admin/users/:id/suspend` / `ban` / `reinstate`                                                                                                           |
| Shops / riders | list, detail, suspend, set commission override, set tier/limits                                                                                                                       |
| Catalog        | CRUD `/admin/categories`, `/admin/category-keywords`, `/admin/master-products`, `GET /admin/products/review-queue`, `POST /admin/products/:id/approve                                 | reject                                                                             | recategorise`                                                                                       |
| Orders         | `GET /admin/orders?status&stuck=true`, `GET /admin/orders/:id`, `POST .../cancel`, `POST /admin/deliveries/:id/assign {riderId}`, `POST .../redispatch`                               |
| Tickets        | list, detail, reply, resolve (with optional adjustment)                                                                                                                               |
| Finance        | `GET /admin/cash-deposits?status`, `POST .../:id/verify                                                                                                                               | reject`, `POST /admin/payouts/generate {period}`, `POST /admin/payouts/:id/approve | mark-paid`, `GET /admin/reports/commission?from&to&districtId`, `GET /admin/reports/reconciliation` |
| Config         | `GET/PUT /admin/settings`, CRUD commission & fee rules, districts & service areas                                                                                                     |
| Audit          | `GET /admin/audit-logs?entity&actor`                                                                                                                                                  |

### Health

`GET /health/live` (process up), `GET /health/ready` (DB + Redis reachable) — used by load balancer.

## 3. Realtime (Socket.IO, namespace `/rt`)

Connect with `auth: { token }`. Server joins the socket to rooms automatically:
`user:{userId}`, `shop:{shopId}` (if shop active), `rider:{riderId}` (if rider active), and
`order:{orderId}` on `subscribe:order` after an access check.

| Event (server → client)  | Payload                                                                                                                           | Who           |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `order.updated`          | `{orderId, status, at}`                                                                                                           | buyer, shop   |
| `order.new`              | `{orderId, orderNo, total, itemsCount}`                                                                                           | shop          |
| `delivery.offer`         | `{deliveryId, pickup{name, distanceM}, drop{area, distanceM}, sizeClass, weightKg, riderFeePaisa, cashToCollectPaisa, expiresAt}` | rider         |
| `delivery.offer.revoked` | `{deliveryId, reason:"TAKEN"                                                                                                      | "CANCELLED"}` | rider |
| `delivery.assigned`      | `{orderId, rider{name, photoUrl, vehicleNo, vehicleClass, phone}}`                                                                | buyer, shop   |
| `rider.location`         | `{orderId, lat, lng, at}` (throttled to 1 / 5 s)                                                                                  | buyer, shop   |
| `notification`           | `{id, title, body, data}`                                                                                                         | all           |

Client → server: `subscribe:order {orderId}`, `unsubscribe:order`, `rider:location {lat,lng,...}` (alternative to REST batch).

Events are **hints**: clients refetch the resource over REST after receiving them, so a missed event never corrupts state.

## 4. Webhooks in (R2)

`POST /webhooks/jazzcash`, `/webhooks/easypaisa`, `/webhooks/sms-dlr` — signature verified, idempotent on provider txn id, raw body stored.

<!-- ===== END docs/plan/06-api-spec.md ===== -->

---

<!-- ===== BEGIN docs/plan/07-catalog-and-categories.md ===== -->

> **Source file:** `docs/plan/07-catalog-and-categories.md`

# 07 — Catalog, Categories & Search

Shopkeepers should never have to _understand_ a category tree. The platform owns
the tree; the app **suggests** the category and the shopkeeper only confirms.

## 1. Category tree (owned by QareebGo)

- Max 3 levels: **Department → Category → Leaf**. Products attach to leaves only.
- Every node: English, Urdu, Roman-Urdu name, icon/picture, `default_size_class`,
  optional `requires_vehicle`, optional `commission_bps`, `is_restricted`.
- Source of truth: `packages/category-seed/categories.json` (reviewed in git) →
  seeded into DB → afterwards edited by `CATALOG` admins in the panel (changes are audited;
  the seed file is regenerated from DB export each release so git stays in sync).

### Initial departments (level 1) and examples of level 2

| #   | Department (EN / UR)                          | Level-2 examples                                                                                                                    | Default size |
| --- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| 1   | Grocery / کریانہ                              | Flour & rice, Pulses, Oil & ghee, Sugar/salt/spices, Tea & drinks, Biscuits & snacks, Packaged food, Dry fruits                     | S–M          |
| 2   | Fresh food / تازہ اشیاء                       | Vegetables, Fruits, Dairy & eggs, Bakery, Meat & poultry (restricted)                                                               | S–M          |
| 3   | Household / گھریلو سامان                      | Cleaning & detergents, Kitchenware, Crockery, Plastic items, **Sewing & tailoring (needles, thread, buttons)**                      | S            |
| 4   | Personal care / ذاتی نگہداشت                  | Soap & shampoo, Cosmetics, Baby care, Hair care                                                                                     | S            |
| 5   | Health / صحت                                  | OTC & first aid (restricted), Medical devices                                                                                       | S            |
| 6   | Clothing & shoes / کپڑے اور جوتے              | Unstitched fabric, Men, Women, Kids, Shoes, Shawls                                                                                  | S–M          |
| 7   | Mobiles & electronics / موبائل اور الیکٹرانکس | Phones, Chargers & cables, Batteries & torches, LED lights, **Solar (panels, inverters)**                                           | S–L          |
| 8   | Home appliances / گھریلو برقی آلات            | Fans, Irons, Kitchen appliances, Air coolers (L), Washing machines (L), **Refrigerators & freezers (XL → PICKUP)**, UPS & batteries | M–XL         |
| 9   | Furniture / فرنیچر                            | Charpai, Chairs, Tables, Beds, Cupboards                                                                                            | L–XL         |
| 10  | Hardware & building / ہارڈویئر اور تعمیرات    | Tools, Electrical, Sanitary, Paint, Cement & steel (XL), Pipes                                                                      | S–XL         |
| 11  | Agriculture / زراعت                           | Seeds, Fertiliser (50 kg bags → L), Pesticides (restricted), Farm tools, Irrigation                                                 | M–XL         |
| 12  | Livestock / مویشی                             | Animal feed (wanda, khal), Veterinary (restricted), Poultry supplies                                                                | L            |
| 13  | Stationery & school / اسٹیشنری                | Notebooks, Books, Bags, Uniforms                                                                                                    | S            |
| 14  | Kids & toys / بچوں کی چیزیں                   | Toys, Prams                                                                                                                         | S–M          |
| 15  | Bike & auto / بائیک اور گاڑی                  | Spare parts, Tyres, Oil & lubricants, Helmets                                                                                       | S–M          |
| 16  | Gas & fuel / گیس                              | LPG cylinders (restricted, BIKE not allowed)                                                                                        | L            |
| 17  | Other / دیگر                                  | Catch-all; items here are reviewed weekly to grow the tree                                                                          | M            |

The full leaf list (~150 leaves) and keyword dictionary are produced in roadmap task 2.1.

### Size classes → vehicles

| Size | Guide                                                        | Vehicle  |
| ---- | ------------------------------------------------------------ | -------- |
| S    | fits in a shopping bag, < 5 kg                               | BIKE     |
| M    | fits in a bike box, < 15 kg                                  | BIKE     |
| L    | < 150 kg or bulky (cooler, fertiliser bags, washing machine) | RICKSHAW |
| XL   | > 150 kg or very large (fridge, freezer, furniture, cement)  | PICKUP   |

Order vehicle = max(size class of items, weight rule: total > 15 kg ⇒ ≥ RICKSHAW, > 300 kg ⇒ PICKUP),
or the category's `requires_vehicle` if stricter. Shop may upgrade (never downgrade) when requesting a rider.

## 2. Adding a product — suggestion pipeline

```mermaid
flowchart TD
    A[Shopkeeper input: name text / voice-to-text / barcode / photo R2] --> B{Barcode?}
    B -- match --> MP[Master product → category, photo, unit]
    B -- no --> N[Normalise text]
    N --> C[Search master_products trigram/FTS]
    C -- similarity ≥ 0.6 --> MP2[Offer master product + its category]
    C -- no --> D[Keyword scorer over category_keywords]
    D -- top score ≥ threshold --> S[Top 3 categories]
    D -- low --> L[LLM fallback, cached]
    L --> V{categoryId in active leaf allow-list?}
    V -- yes --> S
    V -- no --> T[Show category browser]
    S --> UI[3 big picture cards + Something else]
    UI --> F[Feedback logged: suggested vs chosen]
```

### 2.1 Text normalisation (`packages/shared/src/text/normalise.ts`)

- Lowercase, trim, collapse spaces, `unaccent` for Latin.
- Urdu/Arabic letter unification: `ي→ی`, `ى→ی`, `ك→ک`, `ه/ۃ→ہ` where applicable; remove diacritics (zer, zabar, pesh, tashdeed) and tatweel.
- Digits: Urdu/Arabic-Indic → ASCII.
- Strip units/quantities into separate fields (`1kg`, `500 ml`, `12 pcs`) — helps matching.
- Roman-Urdu fold rules (conservative): `aa→a`, `ee→i`, `oo→u`, `kh/q` kept, `w/v` equivalence — applied to both keywords and queries.
- Remove phone numbers/URLs (also blocks spam listings).

### 2.2 Keyword scorer

Score(category) = Σ over tokens of `max(similarity(token, term)) × weight`; take top 3.
Pure SQL with `pg_trgm` + small TS reranker. Must answer in < 50 ms.

### 2.3 LLM fallback (bounded and safe)

Used only when the deterministic steps are unsure (expected < 20 % of new names).

- Model: the smallest/cheapest current Claude model — look up the model id and SDK usage with the `claude-api` skill at implementation time; do not hard-code from memory.
- Input: normalised product name (≤ 120 chars) + optional description (≤ 200 chars), phone numbers/URLs stripped. The leaf list (id, EN, UR names) goes in the cached system prompt.
- Output: structured JSON `{ "suggestions": [{ "categoryId": "...", "confidence": 0-1 }] }` (max 3), parsed with Zod.
- **Validation:** every `categoryId` must exist in the active leaf allow-list, otherwise dropped. The model has no tools, no secrets, no user data, and its output is never rendered as HTML or executed — a prompt-injection attempt in a product name can at worst produce a wrong suggestion that the shopkeeper still has to confirm and that moderation can fix.
- Runs in the API with a 3 s timeout; on timeout/error → fall back to the category browser (never block the shopkeeper).
- Cache by normalised text (DB table `category_suggestion_cache`, 90 days) — the same "Dalda 1kg" is classified once.
- Rate limit 60 calls / shop / hour; global daily cost cap in `app_settings`; metrics: calls, cache hits, accept rate.

### 2.4 Learning loop

- Each product stores `category_source` and the suggestion log (`suggested_category_ids`, `chosen_category_id`).
- Weekly admin view: "Suggestions most often overridden" and "Products in Other" → one click adds a keyword to `category_keywords` or recategorises.
- Admin recategorisation of a product also adds the product's normalised name as a keyword candidate.

### 2.5 Master catalog

Pre-loaded common branded items (flour brands, oil, tea, soap, detergents, cold drinks, mobile accessories, fertiliser brands...) with photo, unit and category. Shopkeeper searches/scans → sets **price & stock only**. This is the single biggest win for speed and catalog quality; target 1,500 items at launch (sourced by the ops team from distributors; images must be own photos or licensed).

## 3. Moderation

| Rule                                                                                     | Action                                                 |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Category `is_restricted` (medicine, pesticides, LPG, meat, veterinary)                   | `PENDING_REVIEW`; shop may need extra licence document |
| Prohibited keyword list (weapons, drugs, counterfeit, adult, wildlife...) in EN/UR/Roman | Block with message                                     |
| Price outlier (> 5× or < 0.2× median for same master product)                            | Flag for review, still listed                          |
| Reports by buyers                                                                        | Review queue                                           |
| Photo checks (R2)                                                                        | Image moderation API for nudity/violence               |

## 4. Search

R1: PostgreSQL only.

1. Normalise the query exactly like product names.
2. Expand with synonyms: `search_synonyms(group_id, term, lang)` — e.g. {sugar, cheeni, چینی}, {flour, atta, آٹا}. Seeded with the keyword dictionary.
3. Candidates: FTS on `products.search_tsv` (`simple` config) ∪ trigram on `name`/`name_ur` ∪ products in categories whose keywords match.
4. Rank: `text_score × 0.5 + in_stock × 0.2 + distance_decay × 0.2 + shop_rating × 0.05 + popularity × 0.05`.
5. Only `ACTIVE` products from `ACTIVE`, open shops within delivery range of the buyer's district.
6. `GET /search/suggest` is debounced (300 ms) on the client and cached 60 s per (query, district) in Redis.

Upgrade path (R3, when > 200k products or p95 > 300 ms): Meilisearch/Typesense fed from the outbox; Postgres stays the source of truth.
Voice search (R2): Android speech-to-text (on-device, `ur-PK`) → same query path.

<!-- ===== END docs/plan/07-catalog-and-categories.md ===== -->

---

<!-- ===== BEGIN docs/plan/08-orders-and-delivery.md ===== -->

> **Source file:** `docs/plan/08-orders-and-delivery.md`

# 08 — Orders, Dispatch, Tracking & Parcel Security

State machines live in `packages/shared/src/state-machines/` as plain transition
tables used by the API (enforcement) and the apps (which buttons to show).
Every transition writes `order_events` and an outbox event in the same transaction.
Illegal transitions → `409 INVALID_STATE_TRANSITION`.

## 1. Order state machine

```mermaid
stateDiagram-v2
    [*] --> PLACED
    PLACED --> CONFIRMED: shop accepts
    PLACED --> REJECTED: shop rejects
    PLACED --> CANCELLED: buyer cancels / auto-timeout (shop silent)
    CONFIRMED --> READY_FOR_PICKUP: shop marks packed
    CONFIRMED --> CANCELLED: buyer (before packed) / shop with reason
    READY_FOR_PICKUP --> OUT_FOR_DELIVERY: rider picked up (pickup code) / shop self-delivery started
    READY_FOR_PICKUP --> CANCELLED: admin only
    OUT_FOR_DELIVERY --> DELIVERED: buyer OTP verified
    OUT_FOR_DELIVERY --> DELIVERY_FAILED: buyer unreachable / refused
    DELIVERY_FAILED --> RETURNED: shop confirms return code
    DELIVERED --> COMPLETED: after 24 h with no open ticket
    DELIVERED --> DISPUTED: ticket opened
    DISPUTED --> COMPLETED: resolved
    REJECTED --> [*]
    CANCELLED --> [*]
    RETURNED --> [*]
    COMPLETED --> [*]
```

Timers (BullMQ delayed jobs, values in `app_settings`):

| Timer                         | Default                                                   | Action                                                                            |
| ----------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Shop must respond to `PLACED` | 5 min (reminder SMS + louder push at 2 min)               | auto-`CANCELLED` (reason `SHOP_TIMEOUT`), counts against shop's acceptance rate   |
| `CONFIRMED` → packed          | prepMinutes + 30 min                                      | alert shop, then ops                                                              |
| Dispatch searching            | 15 min total                                              | `NO_RIDER_FOUND` → shop chooses retry/bump/self-deliver/cancel                    |
| Rider at pickup → picked up   | 20 min                                                    | ops alert                                                                         |
| Out for delivery              | distance-based ETA × 2                                    | ops alert ("stuck order")                                                         |
| Waiting at drop               | 10 min after `arrived-drop` with ≥ 2 logged call attempts | rider may mark `DELIVERY_FAILED`                                                  |
| `DELIVERED` → `COMPLETED`     | 24 h                                                      | ledger finalisation already happened at DELIVERED; this closes the dispute window |

Cancellation & stock: on `REJECTED`/`CANCELLED` before pickup, tracked stock is restored.

## 2. Delivery (job) state machine

```mermaid
stateDiagram-v2
    [*] --> SEARCHING: shop requests rider
    SEARCHING --> ASSIGNED: a rider accepts
    SEARCHING --> NO_RIDER_FOUND: all waves exhausted
    NO_RIDER_FOUND --> SEARCHING: shop retries (maybe with bump)
    NO_RIDER_FOUND --> CANCELLED: shop gives up (cancel or deliver itself)
    ASSIGNED --> SEARCHING: rider cancels before pickup (penalty) / admin unassigns
    ASSIGNED --> AT_PICKUP: rider arrived
    AT_PICKUP --> PICKED_UP: pickup code + parcel photo
    PICKED_UP --> AT_DROP: rider arrived
    AT_DROP --> DELIVERED: buyer OTP + photo + cash
    AT_DROP --> FAILED: unreachable / refused
    PICKED_UP --> FAILED: incident (accident, damage)
    FAILED --> RETURNING
    RETURNING --> RETURNED: shop return code
    SEARCHING --> CANCELLED
    ASSIGNED --> CANCELLED
```

`SHOP_DELIVERY` fulfilment skips SEARCHING/ASSIGNED; the shop owner acts as the courier
in their app (same OTP handover, so COD and commission are still recorded).

## 3. Dispatch algorithm (rider matching)

The user's requirement: _the shop sends the request with parcel details; riders can pick or ignore._
Implemented as **broadcast waves, first-accept-wins**.

```
on delivery.requested(d):
  requiredVehicle = max(vehicleFor(d.sizeClass, d.estWeightKg), shopChoice)
  radii = [3 km, 6 km, 10 km, district]          # app_settings
  for wave, radius in enumerate(radii):
      candidates = riders where
          availability = ONLINE
          and status = ACTIVE
          and vehicle_class >= requiredVehicle       # PICKUP can take BIKE jobs (opt-in setting)
          and within radius of pickup (Redis GEOSEARCH, then SQL check)
          and max_parcel_value >= d.declaredValue      # trust tier
          and cash_in_hand + d.cashToCollect <= cash_limit
          and active jobs < maxConcurrentJobs (1 in R1)
          and rider.user_id != shop.owner_user_id
          and rider not declined/expired this delivery already
      rank by: distance (60 %), rating (20 %), fairness = time since last job (20 %)
      send offers to top N (5 in wave 0, 10 later) via socket + high-priority push
      wait offerTTL (45 s) or until accepted
      if accepted: stop
  if nobody: delivery → NO_RIDER_FOUND, notify shop (+ ops if repeated)
```

**Accept is atomic** (no double assignment):

```sql
UPDATE deliveries SET status='ASSIGNED', rider_id=$rider, assigned_at=now()
WHERE id=$id AND status='SEARCHING'
RETURNING id;
-- 0 rows → 409 OFFER_TAKEN
```

plus `UPDATE rider_profiles SET availability='ON_JOB' WHERE id=$rider AND availability='ONLINE'`
in the same transaction. Other open offers get `LOST` and `delivery.offer.revoked`.

Ignoring is free for the rider. A decline-rate metric is shown to admins only (to spot riders
who stay online but never work). Accept-then-cancel _does_ count against the rider (penalty strikes).

Manual override: OPS admin can assign any eligible rider from the panel.

## 4. Delivery fee

```
distanceKm = haversine(pickup, drop) × roadFactor(district)       # R2: OSRM route distance
rule = delivery_fee_rules[district][requiredVehicle]
fee  = max(rule.min, rule.base + max(0, distanceKm − rule.freeKm) × rule.perKm)
fee += nightSurcharge if 21:00–07:00
riderFee = fee − platformCut(fee × rule.platformCutBps) + bump
```

Example defaults (to be tuned locally — see decisions log): BIKE base 80 PKR + 20/km,
RICKSHAW base 250 + 40/km, PICKUP base 800 + 80/km; platform cut 15 %.
Quote at checkout uses the same function (`packages/shared/src/pricing/delivery-fee.ts`) so the
buyer sees the exact fee before ordering. If the shop upgrades the vehicle, the **shop** pays the
difference (deducted from shop payable) — buyer's price never changes after ordering.

## 5. Live tracking

- Rider app sends location only while `ONLINE` (every 30 s, to find nearby jobs) and every 10 s
  during an active job (batched upload every 15–30 s to save battery/data).
- Android: during an active job a **foreground service** with a persistent notification
  ("QareebGo delivery in progress") keeps updates flowing with the screen off. Prefer
  "while-in-use" location with the foreground service; if background location permission
  turns out to be required, complete Play Console's location declaration (with video) and
  show the in-app prominent disclosure before asking.
- Server: latest position → Redis `GEOADD riders:{district}`, + `HSET rider:{id}:loc` (TTL 2 min);
  1 in 3 points inserted into `location_pings`; `rider.location` socket event to the order room throttled to 1 / 5 s.
- Buyer UI: status timeline always; map with rider marker only when `PICKED_UP` (saves data).
- Stale location (> 2 min) shows "last seen X min ago"; rider offline > 5 min during a job → ops alert.

## 6. Parcel security

| Risk                                     | Control                                                                                                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fake / unknown rider                     | Admin KYC (CNIC, selfie, licence, vehicle), trust tiers, guarantor for TRUSTED                                                                                            |
| Wrong person collects parcel at shop     | **Pickup code**: 4-digit code shown in the shop app for that order; rider enters it (or scans QR). Shop app also shows rider photo & vehicle number to match              |
| Parcel swapped/opened                    | Shop seals parcel and writes order no. on it; **pickup photo** by rider; declared value; fragile flag                                                                     |
| Rider claims delivery without delivering | **Delivery OTP**: 4-digit code known only to buyer (app + SMS); hashed in DB; 5 attempts then locked → ops call. Delivery photo + GPS within 200 m of drop point required |
| Buyer claims non-delivery                | OTP proof + photo + GPS trail shown in dispute                                                                                                                            |
| Rider runs with high-value goods or cash | Max parcel value and cash limit by tier; can't take new jobs over cash limit; CNIC & guarantor on file; GPS trail; ban list by CNIC hash                                  |
| Buyer not available / refuses            | Wait timer, logged calls, return-to-shop with **return code** from shop; repeat no-shows lose COD privilege                                                               |
| Damage in transit                        | Rider reports incident with photo → ticket; liability rules in rider T&Cs; R2 optional insurance                                                                          |
| Shop gives wrong/missing items           | Buyer ticket with photo within 24 h; shop payable adjusted                                                                                                                |
| Off-platform deals (bypass commission)   | Low commission, value from riders/buyers, rating & visibility only for on-app orders; phone shown only during active orders                                               |

Codes are generated with a CSPRNG, stored as `HMAC(code, row salt)`, compared in constant time, and
never logged. The buyer app shows the delivery OTP only after `PICKED_UP` to reduce early sharing.

## 7. Disputes (tickets)

Buyer/shop/rider can open a ticket from the order (category + description + photo). SUPPORT/OPS
resolve with one of: no action, partial/full refund to buyer (R1: cash refund arranged by ops,
recorded as ledger `REFUND` against shop and/or rider), rider penalty, shop warning, ban.
Every resolution is audit-logged and posted to the ledger if money moves.

<!-- ===== END docs/plan/08-orders-and-delivery.md ===== -->

---

<!-- ===== BEGIN docs/plan/09-payments-commission-ledger.md ===== -->

> **Source file:** `docs/plan/09-payments-commission-ledger.md`

# 09 — Payments, Commission & Ledger

Goal: know, to the paisa, **who owes whom** for every order, so commission is
collected and riders/shops are paid correctly — even though almost everything is cash.

## 1. Revenue model (defaults, editable in admin)

| Stream           | Default                                                                                | Paid by                             |
| ---------------- | -------------------------------------------------------------------------------------- | ----------------------------------- |
| Sales commission | 5 % of item subtotal (per-category and per-shop overrides; min/max per order optional) | Shop (deducted from payout)         |
| Delivery cut     | 15 % of delivery fee                                                                   | Rider (deducted from rider earning) |
| Service fee      | 0 PKR at launch (switch exists)                                                        | Buyer                               |
| Later            | Featured listings, shop subscription plans                                             | Shop                                |

Commission is **snapshotted per order item** at order time (`commission_bps`, `commission_paisa`).
Changing rules never changes past orders.

Rule resolution order (first match wins): SHOP override → CATEGORY (nearest ancestor with a rate) →
DISTRICT → GLOBAL. Rounding: per line, `line_total × bps / 10000` **rounded half-up** to whole paisa
(0.5 paisa and above rounds up); a rule's optional min/max clamps apply per line, and commission never
exceeds the line total. Implemented and tested in `packages/shared/src/money/commission.ts`.

## 2. Money flow with Cash on Delivery (R1)

```mermaid
flowchart LR
    B[Buyer] -- cash: goods + delivery fee --> R[Rider]
    R -- deposits cash minus own earning<br/>JazzCash / Easypaisa / bank / office --> P[QareebGo account]
    P -- weekly payout: goods − commission --> S[Shop]
    R -. keeps delivery fee − platform cut .-> R
```

Why the platform collects (rather than the rider paying the shop at pickup): riders don't need
cash float, shops get one clean weekly payout, and commission is collected automatically.
Risk = riders holding cash → controlled by **cash limits**, trust tiers and daily deposit reminders.

`SHOP_DELIVERY` orders: the shop collects cash itself, so the shop **owes** commission; it's
netted against the shop's next payout, or the shop deposits it when its balance is negative
for > 14 days (listing paused after 30 days).

> ⚠️ Regulatory check before launch: holding and paying out merchant funds may fall under
> State Bank of Pakistan payment rules. Confirm with an accountant/lawyer; a compliant
> alternative is using a licensed payment aggregator's collection/disbursement account. The
> ledger design does not change either way. (Open question Q-05.)

## 3. Double-entry ledger

Every money event = one `ledger_transactions` row with ≥ 2 `ledger_entries` whose debits equal
credits (DB-enforced). Balances are derived, never edited.

### Accounts

| Code                          | Type                                       | Meaning                                                       |
| ----------------------------- | ------------------------------------------ | ------------------------------------------------------------- |
| `PLATFORM:CASH`               | asset                                      | Money in QareebGo's bank/wallet accounts                      |
| `PLATFORM:COMMISSION_REVENUE` | revenue                                    | Sales commission earned                                       |
| `PLATFORM:DELIVERY_REVENUE`   | revenue                                    | Delivery cut earned                                           |
| `PLATFORM:ORDER_CLEARING`     | liability (transient, nets to 0 per order) |                                                               |
| `RIDER:{id}:CASH_CUSTODY`     | asset                                      | Cash the rider holds that belongs to the platform             |
| `RIDER:{id}:EARNINGS`         | liability                                  | What the platform owes the rider                              |
| `SHOP:{id}:PAYABLE`           | liability                                  | What the platform owes the shop (can go negative = shop owes) |
| `PLATFORM:REFUNDS_EXPENSE`    | expense                                    | Goodwill refunds                                              |

### Postings (T = total, G = items subtotal, D = delivery fee, C = commission, P = platform cut of D)

**1. Order delivered, COD, platform rider** (`ORDER_DELIVERED`, idempotency key = order id)

| Account                     | Debit | Credit |
| --------------------------- | ----: | -----: |
| RIDER:CASH_CUSTODY          |     T |        |
| PLATFORM:ORDER_CLEARING     |       |      T |
| PLATFORM:ORDER_CLEARING     |     T |        |
| SHOP:PAYABLE                |       |  G − C |
| PLATFORM:COMMISSION_REVENUE |       |      C |
| RIDER:EARNINGS              |       |  D − P |
| PLATFORM:DELIVERY_REVENUE   |       |      P |

**2. Rider deposits cash, keeping their earnings (netting)** — rider deposits X = custody − earnings:

| Account            |               Debit | Credit |
| ------------------ | ------------------: | -----: |
| PLATFORM:CASH      |                   X |        |
| RIDER:EARNINGS     | E (earnings netted) |        |
| RIDER:CASH_CUSTODY |                     |  X + E |

(Posted only when finance marks the `cash_deposits` row `VERIFIED` against the bank/wallet statement.)

**3. Weekly shop payout** (`PAYOUT`) — amount paid A:

| Account       | Debit | Credit |
| ------------- | ----: | -----: |
| SHOP:PAYABLE  |     A |        |
| PLATFORM:CASH |       |      A |

**4. Shop-delivered order** — Dr `SHOP:PAYABLE` C / Cr `PLATFORM:COMMISSION_REVENUE` C (shop now owes commission).

**5. Refund / adjustment** — explicit transaction kinds, each requiring a ticket or admin reason; amounts above a threshold need a second FINANCE approver.

### Invariants checked by a nightly reconciliation job

1. Σ debits = Σ credits globally and per transaction.
2. `PLATFORM:ORDER_CLEARING` balance = 0.
3. Every `DELIVERED` COD order has exactly one `ORDER_DELIVERED` transaction (and vice versa).
4. `rider_profiles.cash_in_hand_paisa` = balance(CASH_CUSTODY) − balance(EARNINGS) (denormalised value fixed if drifted, alert raised).
5. Commission revenue for period = Σ `orders.commission_paisa` of delivered orders in period.
   Failures → alert to FINANCE + SUPER_ADMIN; report visible in admin panel.

## 4. Rider cash handling

- Rider app shows: **Cash in hand**, **Your earnings**, **To deposit** = in hand − earnings, and limit bar.
- Reaching 80 % of limit → warning; ≥ 100 % → cannot go online / accept until a deposit is verified.
- Deposit methods: JazzCash/Easypaisa to the company wallet (reference no. + screenshot), bank transfer, or cash at the district office (receipt number). Finance verifies against statements.
- Daily 8 pm reminder if "to deposit" > 0; ops alert if not deposited for 48 h.
- When earnings > custody (rider is owed money), weekly payout to rider's wallet.

## 5. Payouts

- Weekly cycle (Monday, covering previous Mon–Sun, `Asia/Karachi`), generated as `DRAFT`.
- Shop payout = `SHOP:PAYABLE` balance for **completed** orders only (24 h dispute window passed) minus open-dispute holds.
- FINANCE reviews, approves (two-person rule above a threshold), pays via JazzCash/Easypaisa/bank (manual in R1, disbursement API in R2), enters the external reference → `PAID` → ledger posting.
- Shops and riders get a statement (in-app + PDF) listing each order, commission and fee.

## 6. Online payments (R2)

JazzCash & Easypaisa (mobile wallets) via `PaymentProvider`:

1. `POST /orders` with `paymentMethod: JAZZCASH` → order `PLACED` with `payment_status=PENDING` → provider checkout.
2. Webhook/callback verified by signature + server-to-server status inquiry → `PAID_ONLINE`.
3. Shop is notified only after payment is confirmed. Unpaid after 15 min → auto-cancel.
4. Ledger: Dr `PLATFORM:CASH` (or `PROVIDER:RECEIVABLE` until settlement) / Cr `ORDER_CLEARING`; rider collects nothing.
5. Refunds via provider API, posted as `REFUND`.

## 7. Reports (admin → Finance)

- Commission by day/week/month, by district, category, shop.
- Delivery revenue by vehicle class, rider earnings.
- Outstanding: riders' cash custody (sorted, with age), shops with negative balance.
- Payout batches and statuses. Export CSV.

<!-- ===== END docs/plan/09-payments-commission-ledger.md ===== -->

---

<!-- ===== BEGIN docs/plan/10-mobile-app-ux.md ===== -->

> **Source file:** `docs/plan/10-mobile-app-ux.md`

# 10 — Mobile App UX (rural-first)

## 0. From the web template to a real app (read this first)

The current QareebGo design is a **website template** (Next.js + Tailwind + Preline UI).
The product is an **Android app**. These are different technologies:

|                                                                 | Web template (today)      | Android app (what we ship)                              |
| --------------------------------------------------------------- | ------------------------- | ------------------------------------------------------- |
| Runs in                                                         | A browser                 | Natively on the phone (React Native)                    |
| UI building blocks                                              | HTML `div`, `button`, CSS | Native `View`, `Text`, `Pressable`, `FlatList`          |
| Preline UI (dropdowns, drawers, accordions)                     | Works                     | **Does not work** — it needs a browser DOM              |
| Tailwind classes                                                | Tailwind CSS v4           | NativeWind (Tailwind classes compiled to native styles) |
| Phone features (push, GPS in background, camera, SMS auto-fill) | Limited                   | Full access                                             |

**Decision (D-020):** the app is built natively with Expo/React Native, **not** by wrapping the
website in a WebView/Capacitor shell. Wrapped websites are slow on 2 GB phones, work poorly
offline, and can't reliably do loud order alerts, foreground location for riders, or
SMS auto-fill — all core to QareebGo. The web template is used as the **visual reference**:

1. **Design tokens** (task 0.7): colours, fonts, radii, spacing, shadows are moved out of
   `apps/web/app/globals.css` into `packages/design-tokens`, which the app (NativeWind theme) and the
   staff admin panel read.
2. **Component conversion**: each web pattern gets a native equivalent in `apps/mobile/components`:

| Web template piece                  | Native app version                                         |
| ----------------------------------- | ---------------------------------------------------------- |
| Top header + desktop nav links      | Bottom tab bar (Home, Categories, Basket, Orders, Account) |
| Preline location **dropdown**       | Bottom sheet with district/area list + "Use my location"   |
| Preline basket **offcanvas drawer** | Basket tab screen with sticky checkout button              |
| Preline sort **dropdown**           | Bottom sheet with radio options                            |
| Preline **accordion** (FAQ)         | Native collapsible rows (Reanimated layout animation)      |
| Hero section with big image         | Compact home banner card (smaller image to save data)      |
| Category chips row                  | Horizontal scroll of picture tiles                         |
| Product card grid (CSS grid)        | 2-column `FlashList` product cards with − qty + stepper    |
| Search input + filter bar           | Search screen with recent searches, filter bottom sheet    |
| Footer                              | Account tab (help, privacy, language, delete account)      |
| Hover effects                       | Pressed states + light haptics (no hover on phones)        |

3. **Customers, shopkeepers and riders only ever use the Android app.** Preline is used only in the
   staff admin panel (`apps/admin`, on a computer) and in the small legal-pages site Google Play
   requires (`apps/web`). The old demo pages in `apps/web` stay only as a design reference until the
   app's buyer screens are built (task 3.2), then task 6.4 replaces them with the legal pages.

## Modes

One Android app, three **modes**: Buyer (default), My Shop, Rider. A user who has
a shop or rider role sees a mode switcher on the Account tab; the app remembers
the last mode. Each mode has its own bottom tabs and colour accent so users always
know where they are.

## 1. Design principles

1. **Urdu first.** Default language Urdu (RTL); English one tap away on the first screen and in settings. All strings via i18next; no hard-coded text. Numbers shown in Western digits (more familiar for prices) — configurable.
2. **Pictures + words.** Every category, action and status has an icon/photo _and_ a short label. Never icon-only.
3. **Big and few.** Touch targets ≥ 48 dp (primary actions 56 dp, full width). Max one primary action per screen. Body text ≥ 16 sp; honour system font scale.
4. **Minimal typing.** Phone number + OTP (auto-filled), GPS pin + landmark, pickers, steppers, master catalog, voice input (R2).
5. **Always tell status.** Order timeline with plain words ("Shop is packing your order"), colours + icons, and a phone button to call shop/rider.
6. **Forgiving.** Undo for remove-from-basket, confirmation for destructive actions, clear error messages in Urdu with "Try again".
7. **Works on bad networks.** Skeletons not spinners, cached data shown immediately with "updated 5 min ago", retries with backoff, offline banner, queued actions where safe (stock toggles, location pings).
8. **Cheap phones.** FlashList for lists, images 200/400 px WebP thumbnails, no heavy animations, no maps unless needed, Hermes, JS bundle < 6 MB.
9. **Familiar patterns.** WhatsApp-like lists and bottom tabs, Daraz/Foodpanda-like product cards.
10. **Trust signals.** "Verified shop ✓" / "Verified rider ✓" badges, rider photo and number plate, OTP explanation ("Give this code only when you receive your parcel").

### Visual system

- Colours, radii, spacing and font sizes come from `packages/design-tokens` (extracted from the web template's `globals.css`), so the app matches the chosen design. Logo and icons from `packages/brand`.
- Mode accents: Buyer = brand green, Shop = blue, Rider = orange.
- Status colours: pending = amber, in progress = blue, done = green, problem = red — always paired with an icon & word.
- Fonts: Noto Naskh Arabic (Urdu UI), Inter (English). Line height for Urdu ≥ 1.6.

## 2. Navigation map

```
Onboarding: Language → Phone → OTP → Name → Location (GPS + landmark) → Home

BUYER tabs:      Home | Categories | Basket (badge) | Orders | Account
SHOP tabs:       Orders (badge) | Products | Earnings | Shop
RIDER tabs:      Jobs (online toggle) | Active job | Earnings | Account
```

## 3. Screens

### 3.1 Common

| Screen              | Key elements                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Language picker     | Two huge buttons "اردو" / "English"                                                                                                              |
| Phone entry         | +92 prefix fixed, numeric keypad, "Send code"                                                                                                    |
| OTP                 | 6 boxes, auto-fill via SMS Retriever, resend timer, "Call me instead" (R2)                                                                       |
| Location            | "Use my location" (GPS) → map pin confirm → landmark text (required, with examples) → saved                                                      |
| Account             | Name, language, addresses, mode switcher, "Open your shop", "Become a rider", help (WhatsApp/call support), privacy, delete account, app version |
| Forced update       | When API returns 426                                                                                                                             |
| Notifications inbox | Grouped by day                                                                                                                                   |

### 3.2 Buyer

| Screen         | Key elements                                                                                                                                                                               |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Home           | Location bar (district/area), search bar (with mic R2), category picture grid (2×4, "More"), nearby open shops carousel, popular products, re-order last basket                            |
| Categories     | Department list with pictures → sub-category chips → product grid                                                                                                                          |
| Product list   | 2-column cards: photo, name, unit, price (strike-through), shop + distance, `+` button that becomes a − qty + stepper; filters sheet (price, in-stock, shop); sort                         |
| Product detail | Photo carousel, price, unit, shop card (verified, rating, distance, call), description, similar items, sticky "Add to basket"                                                              |
| Shop page      | Cover, verified badge, open/closed, hours, rating, categories, products                                                                                                                    |
| Basket         | Single-shop basket; lines with steppers; unavailable lines flagged; delivery fee & ETA from quote; "Change shop?" dialog when adding from another shop                                     |
| Checkout       | Address card (change), delivery estimate, payment "Cash on delivery" (selected), note, total breakdown, big "Place order" — disabled while quoting                                         |
| Order placed   | Success animation (light), order no., "Track order"                                                                                                                                        |
| Order tracking | Timeline (Placed → Accepted → Packed → Rider on the way → Delivered), rider card (photo, name, vehicle no., call), map when picked up, **delivery code** card, cancel (when allowed), help |
| Order history  | List with status chips; re-order                                                                                                                                                           |
| Rate order     | Stars for shop & rider, quick tags ("Fast", "Polite", "Fresh"), optional comment                                                                                                           |
| Report problem | Category tiles, photo, text                                                                                                                                                                |

### 3.3 Shop

| Screen                                         | Key elements                                                                                                                                                                                                                                                                           |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open your shop (wizard, 6 steps with progress) | 1 Shop info → 2 Location at shop (GPS check) → 3 Shop front photo → 4 CNIC front/back (camera with frame overlay) → 5 Selfie with CNIC → 6 Payout account → Review & submit                                                                                                            |
| Verification status                            | Pending (expected time), Needs info (what to fix, button), Rejected (reason, re-apply date), Approved (celebration → add first product)                                                                                                                                                |
| Orders                                         | Tabs: New (ringing, accept/reject big buttons, countdown) / Preparing / Ready / Out / Done. New-order screen takes over full screen with sound until acted on                                                                                                                          |
| Order detail (shop)                            | Items checklist to pack, buyer first name + area + distance, call buyer, "Packed" → "Request rider" sheet (pre-filled parcel details: packages, weight, size, fragile, declared value, optional bonus) or "I'll deliver" → status of search → rider card + **pickup code** big display |
| Products                                       | Search, filter by status, each row: photo, name, price (tap to edit inline), in-stock switch                                                                                                                                                                                           |
| Add product                                    | Step 1: search master catalog / scan barcode / type name → Step 2: category suggestion cards (3) + "Something else" → Step 3: price, unit, stock, photo → Save. Target < 60 s                                                                                                          |
| Earnings                                       | This week: sales, commission, net; payouts list; statements                                                                                                                                                                                                                            |
| Shop settings                                  | Open/closed big toggle, hours, holiday mode, auto-accept, delivery mode, payout account (change → re-verify)                                                                                                                                                                           |

### 3.4 Rider

| Screen                  | Key elements                                                                                                                                                                                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Become a rider (wizard) | Vehicle class (picture cards: bike / loader rickshaw / pickup) → vehicle details & photos → CNIC → licence → selfie → emergency contact → (guarantor optional) → submit                                                                                                                           |
| Jobs (home)             | Huge Online/Offline switch; cash-in-hand bar with limit; when online: "Waiting for jobs…" + incoming **job offer card** full-screen with sound & vibration: shop name & distance, drop area & distance, size/weight icon, **You earn PKR X**, **Collect PKR Y**, 45 s ring, Accept (big) / Ignore |
| Active job              | Step cards: 1 Go to shop (Navigate → Google Maps, Call shop, "I've arrived") → 2 Pick up (enter pickup code, take parcel photo) → 3 Go to buyer (Navigate, Call buyer) → 4 Hand over (collect PKR Y, enter buyer code, photo) → Done. "Problem?" button on each step                              |
| Buyer not available     | Call buttons (logged), wait timer, then "Return to shop"                                                                                                                                                                                                                                          |
| Earnings                | Today/week, jobs list, cash to deposit, deposit instructions + submit deposit (amount, method, reference, screenshot), payout history                                                                                                                                                             |

## 4. Offline & network behaviour

| Feature              | Offline behaviour                                                                                                                               |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Browsing             | Show cached home/categories/products (TanStack Query persisted, 24 h) with "offline" banner                                                     |
| Basket               | Fully local (Zustand + MMKV)                                                                                                                    |
| Place order          | Requires network; button disabled with message; retries are safe (Idempotency-Key generated once per checkout attempt)                          |
| Shop stock toggles   | Queued and replayed in order                                                                                                                    |
| Rider location       | Buffered (max 500 points) and uploaded when back online                                                                                         |
| Rider pickup/deliver | Requires network for OTP check; if offline at drop → show "Move to better signal" + ops phone; R2: offline OTP verification using a signed code |
| Images               | Disk cache; low-data mode setting loads thumbnails only                                                                                         |

## 5. Notifications UX (Android channels)

| Channel            | Importance              | Sound                     |
| ------------------ | ----------------------- | ------------------------- |
| `orders_shop`      | MAX, full-screen intent | custom loud ring, repeats |
| `job_offers_rider` | MAX                     | custom ring + vibration   |
| `order_updates`    | HIGH                    | default                   |
| `promotions` (R2)  | LOW                     | none                      |

Request `POST_NOTIFICATIONS` permission with a pre-prompt explaining why (Android 13+).
Battery-optimisation guidance screen for shops/riders (some Android skins kill background apps) with device-specific instructions.

## 6. Performance budget

| Metric                                  | Budget (on a 2 GB RAM Android 8 device) |
| --------------------------------------- | --------------------------------------- |
| Cold start to interactive home (cached) | < 3 s                                   |
| Home data on first load (3G)            | < 4 s                                   |
| AAB download size                       | < 30 MB                                 |
| JS bundle                               | < 6 MB                                  |
| Memory                                  | < 250 MB                                |
| Product list scroll                     | 60 fps target, no blank cells after 1 s |

## 7. Accessibility & literacy

- Screen reader labels on all controls (TalkBack), Urdu labels.
- Voice-over of order status (R2, text-to-speech button on tracking screen).
- Never rely on colour alone. Avoid jargon ("KYC" → "Shanakht ki tasdeeq / Identity check").

## 8. Web pages (Play Store requirement only)

There is no web version of QareebGo. `apps/web` only serves the public links Google Play requires:
privacy policy, terms, account deletion, support contact, and a "Get it on Google Play" page (task 6.4).

<!-- ===== END docs/plan/10-mobile-app-ux.md ===== -->

---

<!-- ===== BEGIN docs/plan/11-admin-panel.md ===== -->

> **Source file:** `docs/plan/11-admin-panel.md`

# 11 — Admin Panel (`apps/admin`)

Next.js + Tailwind v4 + Preline UI. Desktop-first, works on tablets. Hosted at
`admin.<domain>` behind Cloudflare Access; staff log in with email + password + TOTP.
All data via `/v1/admin/*`; every write is audit-logged by the API.

## 1. Layout

Left sidebar (sections filtered by admin role and district scope), top bar with district
switcher, global search (order no., phone, shop name, CNIC last 4), notifications bell
(stuck orders, failed reconciliation, new verifications).

## 2. Pages

| Section      | Page                      | Main features                                                                                                                                                                                                                                                            |
| ------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dashboard    | Overview                  | Today's orders/GMV/commission, live orders by status, avg accept & dispatch times, verification backlog, riders online (map)                                                                                                                                             |
| Verification | Shop queue / Rider queue  | Filter by status/age; **claim** to avoid two admins on one case; SLA timer                                                                                                                                                                                               |
|              | Verification detail       | Side-by-side: typed data vs CNIC images (zoom/rotate), selfie vs CNIC face, shop photo with GPS on a map vs pin, duplicate/ban checks result, checklist (all must be ticked to approve), decision buttons with reason templates (EN/UR), history of previous submissions |
| Users        | Search & profile          | Roles, orders, tickets, sessions (revoke), suspend/ban (with reason, also bans CNIC hash)                                                                                                                                                                                |
| Shops        | List & detail             | Status, KYC, products, orders, ratings, acceptance rate, commission override, payout account verification, suspend                                                                                                                                                       |
| Riders       | List & detail & live map  | Tier, limits, cash custody, deposits, jobs, ratings, decline/cancel rates, GPS trail of a job, suspend, change tier                                                                                                                                                      |
| Catalog      | Category tree editor      | Drag-and-drop ordering, EN/UR/Roman names, icon, size class, required vehicle, commission, restricted flag, activate/deactivate (cannot delete if products exist; must merge)                                                                                            |
|              | Keywords & synonyms       | Per category; "suggested keywords" from learning loop with approve/reject                                                                                                                                                                                                |
|              | Master products           | CRUD, bulk CSV import with image zip, barcode                                                                                                                                                                                                                            |
|              | Product moderation        | Pending review queue, reported products, price outliers; approve / reject (reason) / recategorise                                                                                                                                                                        |
| Orders       | Live board                | Kanban by status, filters (district, stuck, vehicle), auto-refresh via socket                                                                                                                                                                                            |
|              | Order detail              | Timeline (order_events), items, money breakdown, delivery offers log (who was offered, responses), map with pickup/drop/rider trail, proof photos, calls log; actions: cancel, reassign/assign rider, redispatch, contact parties                                        |
| Support      | Tickets                   | Queue, assign, conversation, resolution with optional refund/adjustment (creates ledger transaction)                                                                                                                                                                     |
| Finance      | Cash deposits             | Pending deposits with proof, match to statement, verify/reject                                                                                                                                                                                                           |
|              | Payouts                   | Generate weekly batch, review lines, approve (two-person above threshold), mark paid with reference, export CSV for bulk payment                                                                                                                                         |
|              | Ledger explorer           | Account balances, transactions by reference, manual adjustment (SUPER_ADMIN/FINANCE with reason)                                                                                                                                                                         |
|              | Reports                   | Commission, delivery revenue, outstanding rider cash, negative shop balances, reconciliation results; CSV export                                                                                                                                                         |
| Settings     | Districts & service areas | Draw polygons on map (GeoJSON), go-live switch                                                                                                                                                                                                                           |
|              | Pricing                   | Commission rules, delivery fee rules (with preview calculator)                                                                                                                                                                                                           |
|              | App settings              | Timers, limits, tiers, min app version, feature flags, LLM budget                                                                                                                                                                                                        |
|              | Admin users               | Invite, roles, district scope, reset 2FA, deactivate                                                                                                                                                                                                                     |
| Audit        | Audit log                 | Filter by actor, entity, action, date; before/after JSON diff                                                                                                                                                                                                            |

## 3. UX rules for admin

- Tables: server-side pagination, sortable, filter chips, saved filters, CSV export (permission-checked, audited).
- Dangerous actions (ban, refund, payout approve, rule change) → confirmation dialog that names the target and amount, with mandatory reason.
- KYC images loaded via short-lived signed URLs, watermarked in the UI with the admin's email (deters screenshots leaking), never cached by the browser (`Cache-Control: no-store`).
- Bilingual reason templates so messages to users appear in their language.

<!-- ===== END docs/plan/11-admin-panel.md ===== -->

---

<!-- ===== BEGIN docs/plan/12-notifications.md ===== -->

> **Source file:** `docs/plan/12-notifications.md`

# 12 — Notifications

`notifications` module consumes domain events (from the outbox) and fans out to
channels by a rules table. Templates are bilingual (`ur`, `en`) and chosen by the
recipient's `preferred_lang`. Every send is a BullMQ job with retries; failures are logged.

## 1. Channels

| Channel      | Use                                                  | Notes                                                                                     |
| ------------ | ---------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Push (FCM)   | Everything time-sensitive                            | data + notification payload; Android channel per type ([10](plan/10-mobile-app-ux.md) §5) |
| Socket       | Live screen updates                                  | hint only; clients refetch                                                                |
| SMS          | OTP; critical fallbacks when push isn't acknowledged | costs money → only where listed                                                           |
| In-app inbox | Persistent record                                    | `notifications` table                                                                     |

**Push acknowledgement fallback:** for shop new-order and rider assignment, the app calls
`POST /notifications/ack` when the push is displayed. If no ack within 60 s → SMS.

## 2. Event → notification matrix

| Event                                       | Buyer                                     | Shop                                                   | Rider             | Admin                 |
| ------------------------------------------- | ----------------------------------------- | ------------------------------------------------------ | ----------------- | --------------------- |
| `order.placed`                              | inbox                                     | push MAX + ring; SMS if no ack 60 s; reminder at 2 min |                   |                       |
| `order.confirmed`                           | push                                      |                                                        |                   |                       |
| `order.rejected` / auto-cancel              | push + SMS                                | push (timeout warning)                                 |                   |                       |
| `order.ready`                               | push                                      |                                                        |                   |                       |
| `delivery.offer`                            |                                           |                                                        | push MAX + socket |                       |
| `delivery.assigned`                         | push (rider name, vehicle no.)            | push                                                   |                   |                       |
| `delivery.no_rider_found`                   | push ("finding a rider is taking longer") | push + options                                         |                   | ops alert if 2nd time |
| `delivery.picked_up`                        | push + **SMS with delivery code**         | push                                                   |                   |                       |
| `delivery.arrived_drop`                     | push "Rider is outside"                   |                                                        |                   |                       |
| `order.delivered`                           | push + rate prompt                        | push                                                   | push earning      |                       |
| `delivery.failed`                           | push                                      | push (return coming)                                   |                   | ops alert             |
| `verification.approved/rejected/needs_info` |                                           | push + SMS                                             | push + SMS        |                       |
| `verification.submitted`                    |                                           |                                                        |                   | panel badge           |
| `rider.cash_limit_80/100`                   |                                           |                                                        | push              |                       |
| `cash_deposit.verified/rejected`            |                                           |                                                        | push              |                       |
| `payout.paid`                               |                                           | push + SMS                                             | push + SMS        |                       |
| `ticket.updated`                            | push                                      | push                                                   | push              |                       |
| `order.stuck` / reconciliation failure      |                                           |                                                        |                   | email + panel alert   |

## 3. Template example (`packages/shared/src/i18n/notifications.ts`)

```ts
orderPlacedShop: {
  ur: { title: 'نیا آرڈر! {{orderNo}}', body: '{{count}} اشیاء — Rs {{total}}۔ 5 منٹ میں قبول کریں' },
  en: { title: 'New order! {{orderNo}}', body: '{{count}} items — Rs {{total}}. Accept within 5 minutes' },
}
```

SMS templates stay under 70 Unicode characters where possible (1 segment) or are sent in English/Roman Urdu (160 chars) to save cost — decided per template.

## 4. Device token hygiene

- Token sent on login and whenever FCM refreshes it (`PUT /me/device`).
- Invalid-token responses from FCM delete the token.
- Logout removes the device's token.

<!-- ===== END docs/plan/12-notifications.md ===== -->

---

<!-- ===== BEGIN docs/plan/13-security.md ===== -->

> **Source file:** `docs/plan/13-security.md`

# 13 — Security

Baselines: OWASP ASVS L2 (API & admin), OWASP MASVS L1 (mobile), OWASP API Top 10.

## 1. Threat model (what attackers want here)

| Attacker                           | Goal                                        | Main controls                                                                                                                                             |
| ---------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fraudulent shop                    | Take COD orders and not deliver, sell fakes | KYC + CNIC hash ban list, delivery OTP (no OTP = no money), payouts only after 24 h dispute window, ratings, admin suspension                             |
| Fraudulent rider                   | Steal goods or cash                         | KYC, tiers (value & cash limits), GPS trail, OTP/photo proofs, guarantor, CNIC ban                                                                        |
| Fake buyer / prank orders          | Waste shop & rider time                     | Phone OTP, COD limit for new buyers (e.g. ≤ PKR 10,000 first 3 orders), no-show tracking → COD disabled                                                   |
| SMS pumping                        | Burn SMS budget                             | OTP rate limits per phone/IP/device, +92 mobile only, global spend breaker, Cloudflare bot rules                                                          |
| Account takeover                   | Steal shop payouts                          | OTP + refresh rotation with reuse detection, payout account change requires re-verification + 48 h hold + SMS notice                                      |
| IDOR / data scraping               | Read other people's orders, phones          | Ownership checks everywhere, 404 for not-yours, UUIDs, rate limits, phone shown only during active orders                                                 |
| Insider (admin)                    | Leak CNICs, fake payouts                    | Least-privilege roles, district scope, audited document views, watermarking, two-person approval for payouts/refunds above threshold                      |
| Prompt injection via product names | Manipulate category suggestion              | LLM output constrained to allow-listed category ids, no tools, no secrets, shopkeeper confirms, moderation ([07](plan/07-catalog-and-categories.md) §2.3) |

## 2. Controls checklist

### API

- [ ] Global `ValidationPipe` with Zod; unknown fields rejected; max body 100 KB (uploads go direct to storage).
- [ ] Ownership-scoped repositories; integration tests for cross-tenant access on every resource.
- [ ] Parameterised queries only (Prisma / tagged `$queryRaw`); `$queryRawUnsafe` banned by lint rule.
- [ ] Rate limits: Cloudflare (edge) + `@nestjs/throttler` with Redis store (per user & IP), stricter on auth, search, OTP, accept-offer.
- [ ] Idempotency keys on money/state-changing POSTs.
- [ ] CORS: only admin & web origins; mobile doesn't need CORS.
- [ ] Security headers via Helmet; admin & web: strict CSP, `frame-ancestors 'none'`.
- [ ] Errors never leak stack traces or SQL; request id returned instead.
- [ ] Secrets from environment / secret manager; boot fails on missing or default secrets in prod.
- [ ] Dependency scanning (`pnpm audit`, Renovate), container image scanning, CodeQL.
- [ ] JWT: short expiry, `kid` rotation, algorithm pinned, audience/issuer checked.
- [ ] Webhooks: HMAC signature + timestamp tolerance + replay protection.
- [ ] SSRF: the API never fetches user-supplied URLs (no such feature). Image processing reads only our own bucket keys.

### Data

- [ ] TLS everywhere (Cloudflare → origin with Full (strict) TLS; DB & Redis TLS).
- [ ] Encryption at rest (managed DB/storage) + app-level encryption for CNIC, payout account numbers, TOTP secrets.
- [ ] Private bucket for KYC/proofs; presigned URLs with short TTL; bucket policy denies public access.
- [ ] EXIF stripped from all served images (GPS of homes!).
- [ ] Logs: redact phone (show last 4), tokens, OTPs, CNIC, addresses (pino redact paths). Never log request bodies of auth/KYC endpoints.
- [ ] Backups encrypted; restore tested quarterly.
- [ ] Account deletion & data retention per [04](plan/04-database.md) §6.

### Mobile

- [ ] Tokens in SecureStore only; nothing sensitive in MMKV/AsyncStorage.
- [ ] HTTPS only (`usesCleartextTraffic=false`); consider certificate pinning in R2 (with backup pins and OTA kill-switch).
- [ ] No secrets in the app bundle (only public config: API URL, Sentry DSN, Maps key restricted to package name + SHA-1).
- [ ] R8 obfuscation; disable debug in release; `FLAG_SECURE` on OTP/delivery-code/KYC screens (prevents screenshots & recents thumbnails).
- [ ] Camera-only capture for KYC; validate on server anyway.
- [ ] Play Integrity (R2) for riders/shops.
- [ ] Deep links validated (Android App Links with `assetlinks.json`).

### Admin

- [ ] Cloudflare Access + password + TOTP; session cookie httpOnly/Secure/SameSite=Strict; CSRF token on mutations.
- [ ] Role & district checks on the API (UI hiding is not security).
- [ ] Audit log for every write and every KYC view; audit log table is append-only at DB-grant level.

### Business-logic guards

- [ ] Price & totals always recomputed server-side from DB; client prices ignored.
- [ ] Quantity 1–99, max 50 lines per order, max order value configurable (default PKR 300,000).
- [ ] A rider cannot deliver their own shop's order; a buyer cannot order from their own shop (prevents fake-volume/commission games).
- [ ] OTP/pickup codes: 5 attempts then lock; constant-time compare; not logged.
- [ ] Payout account change → 48 h payout hold + SMS to old number.

## 3. Incident response (short)

1. Detect (Sentry/alerts/reports) → 2. Contain (suspend accounts, rotate keys, feature-flag off) →
2. Investigate with audit logs & request ids → 4. Notify affected users if personal data exposed →
3. Post-mortem in `docs/incidents/`. Keep an on-call phone list and a "kill switch" setting
   for ordering per district.

## 4. Compliance notes (Pakistan)

- Prevention of Electronic Crimes Act (PECA) 2016 and the pending Personal Data Protection law: collect minimum data, get consent, publish privacy policy, allow deletion.
- Google Play: Data safety form, account deletion (in-app + web URL), prominent disclosure for location, CNIC photo use declared, target API level kept current.
- Tax: platform commission invoices; check FBR/provincial sales tax on services with an accountant.

<!-- ===== END docs/plan/13-security.md ===== -->

---

<!-- ===== BEGIN docs/plan/14-infrastructure-and-scaling.md ===== -->

> **Source file:** `docs/plan/14-infrastructure-and-scaling.md`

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

| Layer      | Configuration                                                                                                                                                                                                                                   |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cloudflare | Proxy on; WAF managed rules; rate-limit rules for `/v1/auth/*` (per IP) and `/v1/search/*`; cache `GET /v1/categories` & images; origin locked to Cloudflare IPs (security group)                                                               |
| ALB        | Algorithm: least outstanding requests. Health check `/health/ready` every 10 s, 2 failures = unhealthy. Idle timeout 120 s (websockets). Deregistration delay 30 s. **No sticky sessions** (Socket.IO websocket-only transport + Redis adapter) |
| API tasks  | Stateless; min 2 in different AZs; autoscale on CPU > 60 % or p95 latency; graceful shutdown: stop accepting → finish in-flight (≤ 25 s) → close sockets with `reconnect`                                                                       |
| Workers    | Separate service; autoscale on BullMQ waiting jobs; queues with own concurrency (`notifications` 20, `sms` 5, `dispatch` 10, `images` 2, `ledger` 1 per account key)                                                                            |
| Database   | Connection pooling via RDS Proxy/PgBouncer (transaction mode); read-heavy endpoints (home, categories, product lists, reports) use the replica via Prisma read-replica extension; writes & anything right after a write use primary             |
| Redis      | Cache, rate limits, OTP, BullMQ, socket adapter, rider GEO. Use separate logical DBs or key prefixes; `maxmemory-policy noeviction` for the queue instance (separate instance at Stage 2)                                                       |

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

<!-- ===== END docs/plan/14-infrastructure-and-scaling.md ===== -->

---

<!-- ===== BEGIN docs/plan/15-testing-and-quality.md ===== -->

> **Source file:** `docs/plan/15-testing-and-quality.md`

# 15 — Testing & Quality

## 1. Test pyramid

| Level                 | Tool                                                                               | What                                                                                                                      | Where                                          |
| --------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Unit                  | Vitest                                                                             | pure logic: money/commission math, fee calculator, state machines, text normalisation, category scorer, permission matrix | `packages/shared`, `apps/api/src/**/*.spec.ts` |
| Integration           | Vitest + Supertest + Testcontainers (PostGIS, Redis)                               | each endpoint: happy path, validation, auth, **cross-tenant 404**, state conflicts, idempotency                           | `apps/api/test/`                               |
| Concurrency           | integration                                                                        | 20 riders accept the same delivery in parallel → exactly 1 wins; double order submit with same key → 1 order; stock race  | `apps/api/test/concurrency/`                   |
| Ledger property tests | fast-check                                                                         | random order sequences → invariants of [09](plan/09-payments-commission-ledger.md) §3 always hold                         | `apps/api/test/ledger/`                        |
| Contract              | OpenAPI diff in CI                                                                 | no accidental breaking changes                                                                                            | CI                                             |
| Mobile component      | Jest + RNTL                                                                        | screens render in `ur` & `en`, RTL layout, form validation                                                                | `apps/mobile/**/__tests__`                     |
| Mobile E2E            | Maestro                                                                            | buyer order flow, shop accept → request rider, rider accept → deliver, onboarding wizards                                 | `apps/mobile/.maestro/`                        |
| Admin E2E             | Playwright                                                                         | login + TOTP, approve shop, verify deposit, generate payout                                                               | `apps/admin/e2e/`                              |
| Load                  | k6                                                                                 | browse mix 100 rps, 50 concurrent orders, 300 riders pinging, 3k sockets                                                  | `infra/k6/`                                    |
| Security              | ZAP baseline on staging, `pnpm audit`, CodeQL, manual IDOR checklist before launch | CI + pre-launch                                                                                                           |

Coverage target: 90 % lines for `packages/shared` and `ledger`, `orders`, `delivery` modules; 70 % elsewhere.

## 2. Definition of Done (every roadmap task)

1. Code follows the plan docs; deviations recorded in [17](plan/17-decisions-log.md).
2. `pnpm turbo lint typecheck test` passes with zero warnings.
3. New endpoints: Zod schema in `packages/shared`, OpenAPI regenerated, api-client regenerated, integration tests including auth & ownership.
4. New UI: both languages, RTL checked, 360 dp width checked, loading/empty/error states.
5. Migrations are backward compatible (expand/contract).
6. No secrets, no PII in logs.
7. Roadmap checkbox ticked.

## 3. Field testing (before public launch)

- Pilot with 10 shops, 5 riders, 50 friendly buyers in one town for 2 weeks on **real low-end phones** and local networks.
- Usability sessions: watch 5 shopkeepers add a product unaided (target < 60 s), 5 buyers place an order unaided.
- Measure: OTP delivery rate per operator, push delivery on different phone brands (battery optimisation!), time-to-rider, GPS accuracy in the area.

<!-- ===== END docs/plan/15-testing-and-quality.md ===== -->

---

<!-- ===== BEGIN docs/plan/16-implementation-roadmap.md ===== -->

> **Source file:** `docs/plan/16-implementation-roadmap.md`

# 16 — Implementation Roadmap

Build in **vertical milestones**: each milestone ships backend + mobile + admin for a
slice that can be demoed end to end. Do tasks in order unless marked _(parallel)_.
Tick `[x]` when the task meets its acceptance criteria and the Definition of Done ([15](plan/15-testing-and-quality.md) §2).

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

- [ ] **2.1 Category tree & keyword dictionary.** Produce `packages/category-seed/categories.json` (~150 leaves, EN/UR/Roman, size class, vehicle, restricted) and keywords/synonyms (≥ 10 per leaf). Seed + admin export script.
      Docs: 07 §1. AC: reviewed by owner (Urdu names checked by a native reader).
- [ ] **2.2 Catalog API.** categories (cached, ETag), master products, admin CRUD for both, keyword suggestions queue.
- [ ] **2.3 Category suggester.** Barcode → master → keyword scorer → LLM fallback with allow-list validation, cache, rate limit, cost cap (07 §2). Load the `claude-api` skill before writing the LLM adapter.
      AC: ≥ 80 % top-3 accuracy on a 300-item labelled test set (create it), < 50 ms p95 without LLM, injection test strings never produce a non-allow-listed id.
- [ ] **2.4 Shop onboarding & KYC API.** Draft/submit/needs-info flow, encryption of CNIC, HMAC uniqueness & ban list (05 §4).
- [ ] **2.5 Admin verification UI.** Queue, claim, detail view with checklist, decisions, audited document views, watermark (11).
- [ ] **2.6 Mobile: Open-your-shop wizard + status screen** (10 §3.3).
- [ ] **2.7 Products API.** Shop product CRUD, stock modes, moderation statuses, prohibited keyword filter, price outlier flag.
- [ ] **2.8 Mobile: shop Products tab + Add product (< 60 s flow).**
- [ ] **2.9 Admin: category editor, master products (CSV import), moderation queue.**
- [ ] **2.10 Master catalog content** _(ops task, parallel)_: 1,500 common items with photos.

## M3 — Browsing & ordering

- [ ] **3.1 Browse & search API.** `/home`, `/shops`, `/products`, `/search/suggest` with PostGIS distance & ranking (07 §4), Redis caching.
- [ ] **3.2 Mobile buyer browsing.** Home, categories, product list/detail, shop page, search, offline cache.
- [ ] **3.3 Checkout quote + order placement.** Quote, idempotent order creation, stock locking, commission snapshot, outbox events (02 §4.1).
      AC: concurrency tests (double submit, stock race) pass.
- [ ] **3.4 Shop order handling API + timers.** Accept/reject/ready, shop timeout auto-cancel, reminders (08 §1).
- [ ] **3.5 Notifications module.** FCM provider, templates ur/en, inbox, ack + SMS fallback, Android channels (12).
- [ ] **3.6 Mobile: basket, checkout, order tracking (status only), shop Orders tab with ringing new-order screen.**
- [ ] **3.7 Socket.IO gateway** with Redis adapter, rooms & auth (06 §3).
- [ ] **3.8 Admin: live orders board + order detail + cancel.**

## M4 — Delivery

- [ ] **4.1 Rider onboarding & KYC** (API + mobile wizard + admin queue reuse).
- [ ] **4.2 Rider availability & location ingest** (Redis GEO, pings partition table, cash-limit gate).
- [ ] **4.3 Dispatch engine.** Request rider, waves, offers, atomic accept, revoke, NO_RIDER_FOUND & retry/bump, self-delivery (08 §3).
      AC: 20-parallel-accept test → exactly one winner; wave expansion tested with fake clock.
- [ ] **4.4 Delivery fee calculator** wired into quote & dispatch (08 §4), admin fee rules UI with preview.
- [ ] **4.5 Pickup/drop proofs.** Pickup code, delivery OTP (hash, attempts, lock), photos, GPS-distance check, fail/return flow.
- [ ] **4.6 Mobile rider mode.** Online toggle, job offer full-screen, active job steps, navigation deep links, foreground-service location, buyer-not-available flow.
- [ ] **4.7 Live tracking.** Buyer map after pickup, shop view, throttled socket events.
- [ ] **4.8 Admin: manual assign/redispatch, rider live map, job GPS trail, offers log.**

## M5 — Money

- [ ] **5.1 Ledger core.** Accounts, transactions, balanced-entry constraint, balances table, posting service with idempotency (09 §3).
      AC: property tests for invariants.
- [ ] **5.2 Postings** on delivered (platform & shop delivery), refunds/adjustments.
- [ ] **5.3 Rider cash** — custody display, limits, deposits (API + mobile + admin verification).
- [ ] **5.4 Payouts** — weekly generation, approval (two-person), mark paid, statements (PDF), mobile earnings screens for shop & rider.
- [ ] **5.5 Reconciliation job + finance reports** (09 §3 invariants, 09 §7).
- [ ] **5.6 Reviews & tickets** (API, mobile, admin resolution with ledger adjustments).

## M6 — Hardening & launch

- [ ] **6.1 Security pass** — work through every checkbox in 13 §2; ZAP scan; IDOR review.
- [ ] **6.2 Performance pass** — k6 targets (15 §1), mobile perf budget on a low-end device (10 §6).
- [ ] **6.3 Infrastructure as code & staging/prod** (14 §3, §7), backups, alerts, runbooks (`docs/runbooks/`).
- [ ] **6.4 Play Store readiness** — signing; replace the old demo in `apps/web` with the Play-required pages only (privacy, terms, delete account, support, Get-it-on-Google-Play) and delete the demo code; Data safety form, location disclosure, store listing in Urdu & English, internal → closed testing.
- [ ] **6.5 Pilot** — 2-week field test (15 §3), fix list, then staged production rollout.

## M7 — Release 2 (after launch)

- [ ] Online payments (JazzCash, Easypaisa) — 09 §6
- [ ] Multi-shop basket
- [ ] Voice search & voice product entry (ur-PK)
- [ ] Photo-to-product (vision LLM, same allow-list validation)
- [ ] Play Integrity, certificate pinning, number masking
- [ ] OSRM routing, Meilisearch, order batching for riders
- [ ] Shop staff accounts, promotions/coupons, featured listings
- [ ] Field-agent verification app, NADRA/KYC vendor integration

<!-- ===== END docs/plan/16-implementation-roadmap.md ===== -->

---

<!-- ===== BEGIN docs/plan/17-decisions-log.md ===== -->

> **Source file:** `docs/plan/17-decisions-log.md`

# 17 — Decisions Log & Open Questions

Format: each decision has an id, status (`Accepted`, `Proposed`, `Superseded by D-xxx`),
the choice, and why. Add new entries at the bottom; never delete old ones.

## Decisions

| ID    | Decision                                                                                                                                                                                                                                                                | Status                                                                         | Why                                                                                                                                          |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| D-001 | Modular monolith API (NestJS) + separate worker process                                                                                                                                                                                                                 | Accepted                                                                       | Small team, strong consistency for orders & money; extract services later                                                                    |
| D-002 | One Android app with Buyer / Shop / Rider modes (not three apps)                                                                                                                                                                                                        | Accepted                                                                       | One listing, one codebase, users often hold several roles; rider location uses a foreground service only during jobs                         |
| D-003 | React Native + Expo (EAS Build + EAS Update)                                                                                                                                                                                                                            | Accepted                                                                       | TypeScript shared with backend; OTA fixes without Play review                                                                                |
| D-004 | PostgreSQL + PostGIS as the only system of record; Redis is disposable                                                                                                                                                                                                  | Accepted                                                                       | Geo queries, transactions, ledger integrity                                                                                                  |
| D-005 | Phone + SMS OTP for app users; email + password + TOTP for admins                                                                                                                                                                                                       | Accepted                                                                       | Rural users; SIMs are CNIC-registered                                                                                                        |
| D-006 | Manual admin KYC in R1 (CNIC, selfie, shop/vehicle photos, GPS)                                                                                                                                                                                                         | Accepted                                                                       | No NADRA integration needed to launch; interface ready for automation                                                                        |
| D-007 | Single-shop basket in R1                                                                                                                                                                                                                                                | Accepted                                                                       | One order = one shop = one delivery; simpler UX and fees                                                                                     |
| D-008 | Cash on Delivery only in R1; platform collects via riders, weekly payouts                                                                                                                                                                                               | Accepted (pending Q-05)                                                        | Rural cash economy; commission collected automatically                                                                                       |
| D-009 | Money as integer paisa; double-entry ledger; commission snapshotted per item                                                                                                                                                                                            | Accepted                                                                       | Exact reconciliation, auditable                                                                                                              |
| D-010 | Dispatch = broadcast waves, first-accept-wins, riders may ignore freely                                                                                                                                                                                                 | Accepted                                                                       | Matches owner's requirement "riders can pick or ignore"                                                                                      |
| D-011 | Category suggestion: deterministic first, LLM only as validated fallback                                                                                                                                                                                                | Accepted                                                                       | Cheap, fast, safe against prompt injection                                                                                                   |
| D-012 | Hosting: AWS `me-central-1` default, final choice after latency test from district                                                                                                                                                                                      | Proposed                                                                       | Lowest expected latency; confirm with measurement                                                                                            |
| D-013 | Cloudflare in front + R2 for files                                                                                                                                                                                                                                      | Accepted                                                                       | WAF/CDN, no egress fees                                                                                                                      |
| D-014 | Distance = haversine × road factor in R1, OSRM in R2                                                                                                                                                                                                                    | Accepted                                                                       | Avoid paid APIs early                                                                                                                        |
| D-015 | Existing `qareebgo` Next.js site becomes `apps/web`; admin is a separate Next.js app on its own subdomain                                                                                                                                                               | Superseded by D-023 (web part)                                                 | Reuse brand & Preline; isolate admin                                                                                                         |
| D-016 | Prisma ORM with raw SQL for PostGIS/search                                                                                                                                                                                                                              | Accepted                                                                       | Productivity; raw SQL where needed                                                                                                           |
| D-017 | Default commission 5 % of items, 15 % of delivery fee; fee table per vehicle                                                                                                                                                                                            | Proposed                                                                       | Placeholder numbers; tune with local market (Q-02, Q-03)                                                                                     |
| D-018 | Product name is **QareebGo** everywhere (Play Store, app, web, SMS sender). Logo redrawn as vector with the correct wordmark; assets in `brand/` (→ `packages/brand/` after task 0.2)                                                                                   | Accepted (owner, answers Q-04)                                                 | Supplied artwork said "QasbaGo"                                                                                                              |
| D-019 | One root `.gitignore` for the monorepo; env files, keystores, Firebase/Play credentials and Expo-generated `android/`/`ios/` are never committed                                                                                                                        | Accepted                                                                       | Secrets come from EAS/CI secrets                                                                                                             |
| D-020 | The Android app is built natively (Expo/React Native). The Preline web template is a **visual reference only** — not wrapped in a WebView/Capacitor. Preline stays only in the staff admin panel and the legal-pages site                                               | Accepted (owner clarified the template is web-based but the product is an app) | Wrapped web apps are slow on low-end phones and can't reliably do loud order alerts, rider foreground location, offline use or SMS auto-fill |
| D-021 | Shared design tokens package (`packages/design-tokens`) feeds NativeWind (mobile app) and Tailwind v4 (staff admin panel)                                                                                                                                               | Accepted                                                                       | The app keeps the chosen template's look; colours change in one place                                                                        |
| D-022 | Brand assets live in `packages/brand` (moved from `brand/` in task 0.2)                                                                                                                                                                                                 | Accepted                                                                       | Every app imports the same logo files                                                                                                        |
| D-023 | **QareebGo launches as an Android app only.** No web storefront, ever planned. `apps/web` shrinks to the pages Google Play requires (privacy, terms, delete account, support, download page) in task 6.4; until then its demo pages are only the app's design reference | Accepted (owner)                                                               | Owner: "I have to launch only apps"                                                                                                          |
| D-024 | Staff admin work (KYC review, deposits, payouts, disputes) happens in a computer-based admin panel (`apps/admin`), not inside the Android app                                                                                                                           | Accepted (owner)                                                               | Big screen for CNIC photos and finance tables; lost staff phones can't expose admin powers                                                   |
| D-025 | In TypeScript, money is a `number` of whole paisa checked with `Number.isSafeInteger` (DB stays `bigint`); rounding is half-up everywhere                                                                                                                               | Accepted (M0)                                                                  | Safe up to ~90 trillion PKR; plain numbers work in JSON and on phones                                                                        |
| D-026 | Local file storage uses **RustFS** instead of MinIO; production stays Cloudflare R2                                                                                                                                                                                     | Accepted (M0)                                                                  | MinIO stopped publishing Docker images; all three speak the S3 API                                                                           |
| D-027 | Local Postgres 17 + PostGIS 3.7 on host port **54320**, Redis on 63790                                                                                                                                                                                                  | Accepted (M0)                                                                  | Avoids clashing with a Postgres already installed on the developer machine                                                                   |
| D-028 | Node ≥ 22.12 (CI on Node 24); pnpm only allows esbuild's install script                                                                                                                                                                                                 | Accepted (M0)                                                                  | Vitest 5 needs Node 22.12+; pnpm blocks install scripts by default for supply-chain safety                                                   |
| D-029 | App text scale is phone-sized (body 16 px) instead of the template's 8–13 px; template colours kept, two greys darkened slightly for WCAG AA                                                                                                                            | Accepted (M0)                                                                  | Readability on low-end phones for rural users                                                                                                |
| D-030 | A shop may cancel a delivery after `NO_RIDER_FOUND`                                                                                                                                                                                                                     | Accepted (M0)                                                                  | Plan had no way out of that state for the shop                                                                                               |
| D-031 | Mobile styling uses React Native StyleSheet + design tokens, not NativeWind                                                                                                                                                                                             | Accepted (M1)                                                                  | NativeWind 5 is a release candidate and its SDK 58 support is undocumented; no CSS runtime on low-end phones; certain Expo Go support        |
| D-032 | NestJS 12 (ESM) with a small in-house Zod validation/OpenAPI layer                                                                                                                                                                                                      | Accepted (M1)                                                                  | Nest 12 is current; nestjs-zod only supports Nest ≤ 11                                                                                       |
| D-033 | BullMQ 6 used directly (QueueService), connected by Redis URL; job ids use dots                                                                                                                                                                                         | Accepted (M1)                                                                  | Fewer layers; BullMQ forbids `:` in custom job ids                                                                                           |
| D-034 | Prisma 7.10 (stable, not the 8.0 RC) with the `prisma-client` generator into `apps/api/src/generated`                                                                                                                                                                   | Accepted (M1)                                                                  | SWC builds only `src/`; generated client is ignored by git and rebuilt by `build`/`typecheck`                                                |
| D-035 | `packages/api-client` is hand-written on the shared Zod contracts instead of orval-generated                                                                                                                                                                            | Accepted (M1)                                                                  | Same contracts on both sides; validates requests and responses; no codegen step                                                              |
| D-036 | M1 runs in **Expo Go**; a development build (APK) comes in M3 for SMS auto-fill, loud order ringtone and MMKV                                                                                                                                                           | Accepted (M1)                                                                  | Owner can test on a phone without Android Studio                                                                                             |
| D-037 | TypeScript stays 5.9.3 across the monorepo for now; Expo 58 suggests 6.0                                                                                                                                                                                                | Proposed                                                                       | Upgrade all packages together in a later maintenance task, not mid-milestone                                                                 |
| D-038 | Staff session = one encrypted httpOnly SameSite=Strict cookie; token refresh happens in the Next.js 16 proxy                                                                                                                                                            | Accepted (M1)                                                                  | Pages can only read cookies in Next 16; browser JS never sees API tokens                                                                     |
| D-039 | Account deletion endpoint (`DELETE /me`) deferred to task 6.4 with the Play-required web page                                                                                                                                                                           | Accepted (M1)                                                                  | Must be built together with data anonymisation rules                                                                                         |
| D-040 | Urdu right-to-left via React Native's `direction` style on each screen (no app restart)                                                                                                                                                                                 | Accepted (M1)                                                                  | Native forceRTL needs a restart, awkward in Expo Go                                                                                          |

## Assumptions (correct them if wrong)

- A-01 Launch in **one district in Pakistan**; currency PKR; timezone Asia/Karachi.
- A-02 Android only at launch; iOS later from the same codebase.
- A-03 Urdu and English only (no Punjabi/Sindhi/Pashto UI in R1).
- A-04 Shops are mostly single-owner; staff accounts later.
- A-05 The company can operate a JazzCash/Easypaisa merchant wallet and a bank account for deposits.

## Open questions for the owner

| ID       | Question                                                                                                                                                  | Affects  |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Q-01     | Which district (and towns) launch first? Needed for service areas, latency test, SMS operator mix                                                         | 04, 14   |
| Q-02     | Commission % you want to charge, and does it differ by category (e.g. groceries vs electronics)?                                                          | 09       |
| Q-03     | Local delivery prices today for bike / loader rickshaw / pickup (per trip and per km)                                                                     | 08 §4    |
| ~~Q-04~~ | ~~Brand name~~ — **answered: QareebGo** (D-018)                                                                                                           | branding |
| Q-05     | Have you confirmed (with an accountant/lawyer) that the company may collect cash via riders and pay shops? Otherwise we use a licensed aggregator account | 09 §2    |
| Q-06     | Do you have staff for KYC review and a district office where riders can deposit cash?                                                                     | 05, 09   |
| Q-07     | Should shops be allowed to use their own delivery boys (SHOP_DELIVERY) from day one? (Plan says yes)                                                      | 08       |
| Q-08     | Budget for SMS and hosting per month — decides pilot vs Stage 1 infra                                                                                     | 14       |
| Q-09     | Any categories you do **not** want at all (e.g. medicines, LPG, meat)?                                                                                    | 07 §3    |

<!-- ===== END docs/plan/17-decisions-log.md ===== -->

---

# Part C — Instruction files Claude Code loads (copied in full)

<!-- ===== BEGIN CLAUDE.md ===== -->

> **Source file:** `CLAUDE.md` (repo root, loaded automatically by Claude Code)

# QareebGo — instructions for Claude

QareebGo is a district-level marketplace **Android app** for Pakistan (app only — no web shop):
verified shops list products, buyers order (Cash on Delivery), verified riders /
loader rickshaws / pickups deliver, and the platform earns commission.

## The plan is already made — do not re-plan

The full design lives in [`docs/plan/`](plan/00-README.md). Before building
anything, use the **`qareebgo-build`** skill (`.claude/skills/qareebgo-build/`),
which tells you which plan docs to read for the task and the rules to follow.

- **Work milestone by milestone** (owner's rule): brief the owner on the whole milestone (what was done before,
  where we are, what this milestone does in detail) → wait for go-ahead → implement all its tasks →
  verify & test → owner checks → push only when the owner says → next milestone. Details: the skill's Workflow section.
- Next work item: the current milestone = the one holding the first unchecked task in [`docs/plan/16-implementation-roadmap.md`](plan/16-implementation-roadmap.md).
- If you must deviate from the plan, update the relevant doc and add a row to
  [`docs/plan/17-decisions-log.md`](plan/17-decisions-log.md) in the same change.
- Open questions for the owner are in `17-decisions-log.md` → ask before deciding them yourself.

## Current state (update this section as milestones land)

- **M0 Foundation and M1 Backend & accounts done** (tasks 0.1–1.10, 241 tests).
  - `apps/api`: NestJS 12 (ESM) + Prisma 7 + PostGIS. Phone OTP login, rotating tokens, AuthGuard (@Public,
    @RequireCap, @AdminOnly), photo uploads, staff login (password + TOTP), audit log, districts/addresses,
    outbox + BullMQ worker. Full schema (~45 tables) in `apps/api/prisma`. Tests run against the TEST database.
  - `apps/admin`: staff panel — login + 2-step code, dashboard, audit log; other sections are placeholders.
  - `apps/mobile`: Expo SDK 58 app — onboarding (language → phone → code → name → location) and Buyer/Shop/Rider
    tab shells; runs in Expo Go (development build arrives in M3). Styling = StyleSheet + design tokens (D-031).
  - `packages/shared` (rules + Zod contracts), `packages/api-client` (typed client on the contracts),
    `packages/design-tokens`, `packages/brand`, `packages/config`.
  - `apps/web` is only the old demo / design reference until task 3.2; task 6.4 turns it into the
    Play-required legal pages. It is **not a product**.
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
6. No PII (phone, CNIC, address, OTP, tokens) in logs. CNIC is encrypted + HMAC'd. KYC files are private, served via short-lived signed URLs.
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
pnpm --filter @qareebgo/api db:seed            # settings, launch district, pricing, ledger accounts, super admin
pnpm --filter @qareebgo/api build && pnpm --filter @qareebgo/api start   # API on :4000 (docs at /docs)
pnpm --filter @qareebgo/api worker             # background worker (after build)
pnpm --filter @qareebgo/admin dev              # staff panel on http://127.0.0.1:3100
pnpm --filter @qareebgo/mobile dev             # Expo — scan the QR code with Expo Go
pnpm dev:web                                   # old demo / design reference
```

Add dependencies to the package that uses them (`pnpm --filter @qareebgo/shared add x`), never to the root except
tooling (`pnpm add -Dw`). Install scripts are allowed only for the packages listed under `allowBuilds` in
pnpm-workspace.yaml. Prisma migrations are hand-edited for things Prisma cannot express — read the header of
`apps/api/prisma/migrations/*_init/migration.sql` before writing a new migration.

## Next.js-specific rules (apps/web, apps/admin)

@apps/web/AGENTS.md

<!-- ===== END CLAUDE.md ===== -->

---

<!-- ===== BEGIN .claude/skills/qareebgo-build/SKILL.md ===== -->

> **Source file:** `.claude/skills/qareebgo-build/SKILL.md` (the `qareebgo-build` skill)

```markdown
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
| Push / SMS / inbox                                                | `12-notifications.md`                           |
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
- **Mobile:** strings via i18next (`ur` default, `en`), RTL-safe styles (`start`/`end`, not `left`/`right`), touch targets ≥ 48 dp, loading/empty/error/offline states, `FLAG_SECURE` on OTP/code/KYC screens.
- **Formatting:** Prettier with tabs and single quotes (matches existing code).
- **Brand:** name is always "QareebGo". Use logo files and colours from `packages/brand/` per `packages/brand/README.md`; never the archived "QasbaGo" image.
- **Git hygiene:** new tooling outputs, generated folders or secret files get a rule in the root `.gitignore` in the same change.
- **Authorship:** the owner (Mughees Hiader) is the only author. No `Co-Authored-By` lines or AI attribution in commits or PRs — ever.

## Red lines (stop and ask if a request conflicts with these)

- Floats for money, client-trusted prices, or editing/deleting ledger, audit or order-event rows.
- Logging phone numbers, CNIC, OTPs, tokens or addresses; public URLs for KYC files.
- Endpoints without ownership checks and a cross-tenant test.
- Accepting LLM output that isn't validated against the category allow-list, or sending user PII to an LLM.
- Committing QareebGo work into the parent Preline repository (`../`).
```

<!-- ===== END SKILL.md ===== -->

_End of handover._
