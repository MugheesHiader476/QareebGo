# QareebGo

A district-level marketplace for Pakistan: verified local shops list products, buyers order from
an **Android app**, and verified riders, loader rickshaws and pickups deliver.

## Repository layout

| Path | What it is | Status |
|------|-----------|--------|
| `apps/mobile` | The QareebGo Android app (Expo / React Native) — Buyer, Shop and Rider modes | planned (task 1.10) |
| `apps/api` | NestJS API + background worker | planned (task 1.1) |
| `apps/admin` | Admin panel for staff (Next.js + Preline) | planned (task 1.9) |
| `apps/web` | Public website (Next.js + Tailwind v4 + Preline) — also the design reference for the app | **working** |
| `packages/brand` | Logo, app & store icons | **working** |
| `packages/design-tokens` | Shared colours/fonts/spacing for web and app | planned (task 0.7) |
| `packages/shared` | Shared schemas, enums, money & state machines | planned (task 0.5) |
| `packages/api-client` | Generated typed API client | planned |
| `packages/config` | ESLint / Prettier / tsconfig presets | planned (task 0.3) |
| `packages/category-seed` | Category tree & keywords | planned (task 2.1) |
| `docs/plan/` | The master plan — start at [docs/plan/00-README.md](docs/plan/00-README.md) | |

## Getting started

Requirements: Node.js 20.9+ and pnpm 11 (`corepack enable`).

```bash
pnpm install
pnpm dev:web      # website at the URL Next.js prints
pnpm check        # lint + typecheck + test + build for every package
```

Next work item: first unchecked task in [docs/plan/16-implementation-roadmap.md](docs/plan/16-implementation-roadmap.md).
