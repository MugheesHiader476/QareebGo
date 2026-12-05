# QareebGo

A district-level marketplace **Android app** for Pakistan: verified local shops list products, buyers
order, and verified riders, loader rickshaws and pickups deliver. QareebGo is app-only — there is no web shop.

## Tech stack

| Part           | Tools                                                                                   |
| -------------- | --------------------------------------------------------------------------------------- |
| Android app    | Expo SDK 58, React Native                                                               |
| API and worker | NestJS, Prisma, PostgreSQL, BullMQ, Redis                                               |
| Admin panel    | Next.js                                                                                 |
| Shared         | TypeScript, pnpm workspaces + Turborepo, shared schemas, money rules and state machines |
| Quality        | ESLint, Prettier, commit hooks, GitHub Actions                                          |

## Repository layout

| Path                     | What it is                                                                                                                                     | Status             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| `apps/mobile`            | The QareebGo Android app (Expo SDK 58) — onboarding and Buyer / Shop / Rider shells                                                            | **working (M1)**   |
| `apps/api`               | NestJS API + background worker — login, staff auth, uploads, addresses, full database                                                          | **working (M1)**   |
| `apps/admin`             | Staff-only admin panel used on a computer — login with 2-step code, dashboard, audit log                                                       | **working (M1)**   |
| `apps/web`               | Old demo kept as the app's design reference; becomes the Play-required legal pages (privacy, terms, delete account) in task 6.4. Not a product | working (demo)     |
| `packages/brand`         | Logo, app & store icons                                                                                                                        | **working**        |
| `packages/design-tokens` | The template's colours/fonts/spacing for the app (and admin panel)                                                                             | **working**        |
| `packages/shared`        | Shared schemas, enums, money & state machines (119 tests)                                                                                      | **working**        |
| `packages/api-client`    | Typed API client built on the shared contracts                                                                                                 | **working**        |
| `packages/config`        | ESLint / Prettier / tsconfig presets                                                                                                           | **working**        |
| `packages/category-seed` | Category tree & keywords                                                                                                                       | planned (task 2.1) |
| `docs/plan/`             | The master plan — start at [docs/plan/00-README.md](docs/plan/00-README.md)                                                                    |                    |

## Getting started

Requirements: Node.js 20.9+ and pnpm 11 (`corepack enable`).

```bash
pnpm install
pnpm dev:web      # old demo (design reference) at the URL Next.js prints
pnpm check        # lint + typecheck + test + build for every package
pnpm infra:up     # local database, Redis, file storage, mail catcher (Docker) — see infra/README.md
```

Next work item: first unchecked task in [docs/plan/16-implementation-roadmap.md](docs/plan/16-implementation-roadmap.md).
