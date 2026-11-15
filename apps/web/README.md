# QareebGo website (`@qareebgo/web`)

**Not a product.** QareebGo is an Android app only (D-023). This folder holds the original Preline demo, kept as the **design reference** while the app screens are built (until task 3.2). In task 6.4 it is replaced by the pages Google Play requires: privacy policy, terms, account deletion, support and a "Get it on Google Play" page. Do not add shopping features here.

Built with Next.js App Router, React, strict TypeScript, Tailwind CSS, and free Preline UI components.

## Run locally

Requirements: Node.js 20.9 or newer (verified on Node 24.21.0) and pnpm 11 (`corepack enable` picks the version from the root `package.json`).

```bash
# from the monorepo root
pnpm install
pnpm dev:web
```

Open the local URL printed by Next.js. The server binds to `127.0.0.1`. Port 3000 is the default; Next.js selects another port when it is occupied. To choose a port, run `pnpm --filter @qareebgo/web dev --port 3001`.

## Checks and production

```bash
# from the monorepo root (runs every package through Turborepo)
pnpm check                              # lint + typecheck + test + build
# only this app
pnpm --filter @qareebgo/web typecheck
pnpm --filter @qareebgo/web lint
pnpm --filter @qareebgo/web build
pnpm --filter @qareebgo/web start
pnpm audit --prod
```

`typecheck` generates App Router route types before invoking TypeScript. Linting runs separately because Next.js 16 does not run ESLint as part of `next build`. Type errors and lint warnings are not suppressed.

## Structure

- `app/page.tsx`: marketplace homepage with four featured products.
- `app/shop/page.tsx`: complete eight-product sample catalog.
- `app/how-it-works/page.tsx`: introduction and free Preline FAQ accordion.
- `components/preline-client.tsx`: browser-only Preline initialization on every pathname change.
- `components/basket-provider.tsx`: basket and demo location state shared across routes.
- `components/header.tsx`: free Preline location/menu dropdowns and basket drawer.
- `lib/products.ts`: sample catalog, categories, and PKR formatting.
- `public/images/`: locally served marketplace photos.
- `public/brand/`, `app/icon.svg`, `app/apple-icon.png`: QareebGo logo files used by the site (copies from `packages/brand`, refreshed with `pnpm --filter @qareebgo/brand sync:web`).
- `docs/`: image sources and the original setup/verification report (written before the monorepo move, so it mentions npm).

## Preline integration

This follows the [official Next.js installation guide](https://preline.co/docs/frameworks-nextjs.html) and [App Router lifecycle guide](https://preline.co/docs/guides/nextjs.html):

- Tailwind v4 uses `@tailwindcss/postcss`; global CSS imports `tailwindcss`, `preline/variants.css`, and `preline/theme.css`.
- `@source "../node_modules/preline/dist/*.js"` includes Preline's runtime classes.
- `@tailwindcss/forms` is enabled with the `class` strategy.
- `preline/non-auto` is dynamically imported from `useEffect`, after hydration. It is never evaluated on the server.
- The root loader uses `usePathname()` and calls `cleanCollection()` followed by `autoInit()` on every route change.
- Header elements controlled by Preline remount with the pathname to avoid duplicate listeners. The basket provider remains mounted so quantities survive client-side navigation.
- The basket overlay is force-closed and destroyed during cleanup, removing its body-level backdrop and scroll lock even when browser history changes with the drawer open.
- Preline's built-in TypeScript definitions are used. No ambient window declarations or optional third-party globals are needed for these components.

Only free component patterns are used. No Pro templates, premium components, icon libraries, state management packages, jQuery globals, or optional plugin integrations were added. Preline itself declares some third-party dependencies, which npm still installs transitively.

## Branding and demo behavior

The product name is **QareebGo**. The logo is a vector redraw of the originally supplied artwork (whose wordmark wrongly read "QasbaGo") with the correct QareebGo wordmark. Sources and exports live in `packages/brand/`; the old image is kept only for reference in `packages/brand/archive/` and is not served by the site.

Search matches product names, categories, and shop names. Category filters and price sorting combine. Basket quantities are capped at 99 and remain available across App Router navigation; refreshing clears them.

All shops, products, prices, and locations are sample content. Location selection changes the browsing label and uses the same catalog for each city. Checkout, payments, accounts, real inventory, and delivery are outside this homepage setup and are not connected.

## Security

The original repository audits clean. The application has zero production vulnerabilities and seven moderate development dependency findings, all tracing to the same `minimatch` advisory in TypeScript ESLint. `npm audit fix` was attempted without `--force`; an upstream major-version dependency change is needed to clear the remaining advisory. See [the full setup report](docs/setup-report.md).
