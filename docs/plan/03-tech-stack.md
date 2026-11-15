# 03 — Technology Stack

**Version policy:** use the latest _stable_ release of each tool at the time the
task is implemented. Before writing code against a library, fetch its current docs
(Context7 MCP / official docs) — APIs change. Pin exact versions in lockfiles.
TypeScript everywhere, `strict: true`.

## 1. Mobile app — `apps/mobile`

| Need            | Choice                                                                                                                                                              | Why                                                                                                                                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework       | **React Native + Expo** (managed workflow, dev builds)                                                                                                              | One TypeScript codebase shared with backend schemas; EAS Build produces Play Store AAB; **EAS Update** pushes JS fixes over-the-air without a Play review — vital when users rarely update apps                       |
| Routing         | Expo Router                                                                                                                                                         | File-based, deep links (`qareebgo://order/123`)                                                                                                                                                                       |
| Server state    | TanStack Query (+ persisted cache to MMKV)                                                                                                                          | Caching, retries, offline reads                                                                                                                                                                                       |
| Local state     | Zustand (basket, current mode, settings)                                                                                                                            | Tiny, simple                                                                                                                                                                                                          |
| Storage         | `react-native-mmkv` (cache), `expo-secure-store` (tokens)                                                                                                           | Fast; tokens in Android Keystore                                                                                                                                                                                      |
| Forms           | react-hook-form + Zod (schemas from `packages/shared`)                                                                                                              | Same validation as server                                                                                                                                                                                             |
| Styling         | NativeWind (Tailwind for RN) + `@qareebgo/design-tokens`                                                                                                            | Same Tailwind class mental model as the web template. **Preline UI itself cannot run in the app** (it is HTML + browser JavaScript); its look is re-created with native components — see [10 §0](10-mobile-app-ux.md) |
| i18n            | i18next + react-i18next, `I18nManager` for RTL                                                                                                                      | Urdu RTL + English                                                                                                                                                                                                    |
| Fonts           | Noto Nastaliq Urdu (headings optional) + Noto Sans Arabic/Naskh for body, Inter for Latin                                                                           | Nastaliq is beautiful but heavy & slow — use Naskh-style for dense UI                                                                                                                                                 |
| Images          | `expo-image` (disk cache, WebP)                                                                                                                                     | Low data                                                                                                                                                                                                              |
| Camera / picker | `expo-image-picker`, `expo-image-manipulator` (resize to 1080px, WebP/JPEG q≈0.7)                                                                                   | Uploads < 250 KB                                                                                                                                                                                                      |
| Barcode         | `expo-camera` barcode scanning                                                                                                                                      | Master catalog match                                                                                                                                                                                                  |
| Location        | `expo-location` (+ `expo-task-manager` foreground service for riders on active job)                                                                                 |                                                                                                                                                                                                                       |
| Maps            | `react-native-maps` (Google provider) for display; **deep link to Google Maps app** for navigation                                                                  | Navigation is free & familiar                                                                                                                                                                                         |
| Push            | Firebase Cloud Messaging via `expo-notifications` (use **FCM device tokens** directly, not Expo push service, so backend controls delivery & custom sound channels) | High-priority channel with custom ringtone for shop orders                                                                                                                                                            |
| Errors          | Sentry React Native                                                                                                                                                 | Crash + JS error reporting                                                                                                                                                                                            |
| Testing         | Jest + React Native Testing Library; **Maestro** for E2E flows                                                                                                      |                                                                                                                                                                                                                       |

Minimum Android: API 26 (8.0). Target SDK: whatever Google Play currently requires.
Enable Hermes, R8/ProGuard, ABI splits via AAB.

## 2. Backend — `apps/api`

| Need                    | Choice                                                                                                       | Why                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Runtime                 | Node.js LTS                                                                                                  | Same language as apps                                                                 |
| Framework               | **NestJS**                                                                                                   | Modules, DI, guards (RBAC), interceptors, built-in Socket.IO gateway, well understood |
| Validation / contracts  | Zod schemas in `packages/shared`, `nestjs-zod` for DTOs + OpenAPI generation                                 | One schema → server validation, OpenAPI, mobile forms                                 |
| ORM                     | **Prisma** (migrations + typed queries) + `$queryRaw`/TypedSQL for PostGIS & search                          | Productive; raw SQL where Prisma can't express geography                              |
| DB                      | PostgreSQL 16+ with **PostGIS**, `pg_trgm`, `unaccent`, `citext`                                             | Geo, fuzzy Roman-Urdu search                                                          |
| Cache / queues          | Redis 7 + **BullMQ**                                                                                         | Delayed jobs (timeouts, offer TTL), retries, rate limits                              |
| Realtime                | Socket.IO + `@socket.io/redis-adapter`                                                                       | Rooms per order / rider                                                               |
| Auth                    | Own implementation: SMS OTP → JWT access (15 min, EdDSA/RS256) + opaque rotating refresh tokens              | Phone-first; no vendor lock-in. See [05](05-auth-and-identity.md)                     |
| Passwords (admin only)  | argon2id + TOTP (otplib)                                                                                     |                                                                                       |
| Encryption at app level | AES-256-GCM envelope encryption for CNIC numbers; key from secret manager/KMS                                |                                                                                       |
| Files                   | S3-compatible: **Cloudflare R2** (prod), MinIO (local) via AWS SDK v3 presigned URLs                         | R2 has no egress fees                                                                 |
| Image processing        | `sharp` in a worker (thumbnails 200/400/800 px WebP, strip EXIF/GPS metadata)                                |                                                                                       |
| Logging                 | `pino` JSON logs with request id; ship to Grafana Loki / Better Stack                                        |                                                                                       |
| Metrics / tracing       | OpenTelemetry → Prometheus/Grafana (or Grafana Cloud free tier)                                              |                                                                                       |
| Errors                  | Sentry Node                                                                                                  |                                                                                       |
| API docs                | OpenAPI 3.1 generated at build → `packages/api-client` via **orval** (typed fetchers + TanStack Query hooks) |                                                                                       |
| Testing                 | Vitest (unit), Supertest + **Testcontainers** (Postgres/PostGIS, Redis) for integration                      | Real DB in tests                                                                      |
| Load tests              | k6                                                                                                           |                                                                                       |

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
| Category suggestion | Keyword dictionary + trigram first; LLM (Claude, smallest/cheapest current model) only as fallback — see [07](07-catalog-and-categories.md)                        | `CategorySuggester`     | —                                                         |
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
