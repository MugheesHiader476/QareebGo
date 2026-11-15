# QareebGo setup report

Date: November 13, 2026 (Asia/Karachi).

## Existing project and preservation

`/home/mughees-haider/market/preline` was the Preline UI 5.1.0 library repository, not a Next.js application. It included library source, distributed bundles, TypeScript/webpack build tools, an installed `preline` dependency, and a Python virtual environment in `market/`.

The root `package.json` and `package-lock.json` already had uncommitted changes before this work. They have been left intact. No existing source or configuration was moved or overwritten. The new independent application is in `qareebgo/`, with its own package manifest and lockfile. `QAREEBGO.md` provides entry-point instructions from the original directory.

## Installed application stack

| Package                       | Verified version |
| ----------------------------- | ---------------- |
| Next.js / eslint-config-next  | 16.4.6           |
| React / React DOM             | 19.3.1           |
| TypeScript                    | 5.9.3            |
| Tailwind CSS / PostCSS plugin | 4.3.5            |
| Preline UI                    | 5.1.0            |
| Tailwind Forms                | 0.5.11           |
| ESLint                        | 9.39.5           |

These are new application dependencies; no original dependency was upgraded across a major version. Most new dependency ranges are restricted to compatible patches. No `--force`, dependency overrides, or premium components were used.

## Security results

| Scope                                         | Info | Low | Moderate | High | Critical |
| --------------------------------------------- | ---- | --- | -------- | ---- | -------- |
| Existing repository, initial and final audit  | 0    | 0   | 0        | 0    | 0        |
| New application, before compatible fixes      | 0    | 0   | 7        | 0    | 0        |
| New application, after `npm audit fix`        | 0    | 0   | 7        | 0    | 0        |
| New application, production dependencies only | 0    | 0   | 0        | 0    | 0        |

All seven remaining entries are development dependencies affected by one underlying advisory, [GHSA-g3hv-75wg-m249 / CVE-2026-118764](https://github.com/advisories/GHSA-g3hv-75wg-m249): potential denial of service through glob pattern amplification in `minimatch`.

| Flagged package                               | Severity | Dependency cause                            |
| --------------------------------------------- | -------- | ------------------------------------------- |
| `minimatch` 10.2.6                            | Moderate | Directly affected by the advisory           |
| `@typescript-eslint/typescript-estree` 8.72.2 | Moderate | Depends on `minimatch ^10.2.2`              |
| `@typescript-eslint/parser` 8.72.2            | Moderate | Depends on affected typescript-estree       |
| `@typescript-eslint/type-utils` 8.72.2        | Moderate | Depends on affected typescript-estree/utils |
| `@typescript-eslint/utils` 8.72.2             | Moderate | Depends on affected typescript-estree       |
| `@typescript-eslint/eslint-plugin` 8.72.2     | Moderate | Depends on affected type-utils/utils        |
| `typescript-eslint` 8.72.2                    | Moderate | Aggregates the affected tooling             |

`npm audit fix` completed dependency reconciliation but did not remove these findings. npm still advertises an automatic fix, but rerunning the compatible resolver leaves the affected chain installed. Registry inspection confirmed that 8.72.2 is the latest published TypeScript ESLint release and still requests `minimatch ^10.2.2`. The advisory's patched range starts at 11.0.1, outside that dependency range. A forced major-version override was therefore not applied. These findings are absent from `npm audit --omit=dev`.

Raw evidence is retained in:

- `audit-existing-repository.json`
- `audit-before-fix.json`
- `audit-final.json`
- `audit-production.json`

ESLint 9.39.5 also emitted an upstream deprecation/support notice during installation. It remains compatible with this configuration and its current plugin ecosystem. A move to ESLint 10 is deferred under the request to avoid unnecessary major upgrades; it does not by itself resolve the separate TypeScript ESLint advisory.

## Preline and application behavior

The setup follows the [official Next.js guide](https://preline.co/docs/frameworks-nextjs.html), [App Router guide](https://preline.co/docs/guides/nextjs.html), and [Tailwind PostCSS guide](https://tailwindcss.com/docs/installation/using-postcss). It includes strict TypeScript, root metadata, local images, responsive layouts, a skip link, labeled controls, reduced-motion support, and a custom missing-page screen.

The homepage includes a branded hero, categories, featured products, combined search/filter/sort controls, and a basket with quantity controls and PKR totals. `/shop` and `/how-it-works` provide real App Router navigation targets. The latter uses a free Preline accordion. Dropdown radio items include Preline's required `.group` wrapper. The browser-only loader resets and initializes Preline for each pathname, and closes/destroys the overlay during cleanup to prevent an orphaned backdrop or body scroll lock.

## Verification

- `npm run typecheck`: passed, including generated App Router route types.
- `npm run lint`: passed with `--max-warnings=0`.
- `npm run build`: passed; `/`, `/shop`, `/how-it-works`, and the missing-page route were prerendered.
- Development server started successfully and the homepage returned HTTP 200.
- `npm start -- --port 3002`: production smoke checks returned HTTP 200 for `/`, `/shop`, and `/how-it-works`, and HTTP 404 for an unknown route. The temporary production server was stopped after the checks.
- Browser checks covered search, category selection, price sorting, adding items, changing quantities, and subtotal updates.
- Client-side navigation from the homepage to the FAQ initialized the accordion, and the basket remained available across routes.
- Browser back navigation while the drawer was open left zero backdrop elements and restored body scrolling after the cleanup fix.
- Mobile navigation to `/shop` and the reinitialized sort dropdown worked.
- Desktop and mobile layout checks showed no horizontal overflow.

## Remaining limits

The seven moderate tooling findings and ESLint support notice above remain. The homepage is a demo; checkout, authentication, order storage, inventory, and delivery integrations are not implemented. The basket is held in memory and resets on refresh. The supplied logo's original wordmark differs from the requested project name, so the original symbol is shown alongside QareebGo text without altering the source image.

Port 3000 was occupied by another application during verification. QareebGo used `http://127.0.0.1:3001`; the other application was left untouched. Always use the local URL printed by `npm run dev`.
