# QareebGo API (`@qareebgo/api`)

NestJS 12 (ESM) + Prisma 7 + PostgreSQL/PostGIS + Redis/BullMQ. One process serves HTTP; a second
process (`worker`) runs background jobs (event relay, timers, photo processing, housekeeping).

## First run

```bash
pnpm infra:up                                  # from the monorepo root (Docker Desktop running)
cd apps/api
cp .env.example .env && pnpm keys:generate     # local secrets
pnpm db:migrate && pnpm db:seed                # schema + starter data (incl. first super admin)
pnpm build && pnpm start                       # http://127.0.0.1:4000/docs
pnpm worker                                    # in a second terminal
```

Sign-in is phone + password (D-089, no SMS). `pnpm --filter @qareebgo/api accounts:test` makes three local
test accounts with the password from `TEST_ACCOUNTS_PASSWORD` (dev default `test-pass-2026`); the script
refuses non-local databases and production refuses that setting.

## Map

| Area                                      | Where                         | Plan         |
| ----------------------------------------- | ----------------------------- | ------------ |
| Env config (validated at boot)            | `src/config`                  | 13 §2        |
| Errors, logging, Zod validation + docs    | `src/common`                  | 06 §1        |
| Database schema + hand-edited migration   | `prisma/`                     | 04           |
| Phone login, tokens, AuthGuard, ownership | `src/auth`                    | 05           |
| Staff login, permissions, audit           | `src/admin`                   | 05 §3, 11    |
| Photo uploads                             | `src/files`                   | 05 §4.3      |
| Districts and addresses                   | `src/geo`                     | 04 §3.2      |
| Outbox, event bus, timers                 | `src/events`                  | 02 §4, 14 §5 |
| Worker and housekeeping                   | `src/worker`, `src/worker.ts` | 14 §5        |

Tests (`pnpm test`) use the separate `qareebgo_test` database and Redis db 15.
