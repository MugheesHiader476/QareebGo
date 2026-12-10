# Mobile redesign ledger (2026-12)

Resumable record for the mobile UI redesign (brief: `~/Downloads/QareebGO_Refined_Redesign/MASTER_PROMPT.md`).
UI presentation only — no API, contract, state-machine, money or permission change. Nothing committed or pushed.

Statuses: pending · implemented/unverified · verified · blocked · N/A.
"verified" = typecheck + lint + tests + Android bundle export pass and code re-read; **no runtime screenshots**
(no adb/emulator on this machine, no react-native-web — see Blockers).

## Phase status

| Phase      | Status            | Evidence                                                      |
| ---------- | ----------------- | ------------------------------------------------------------- |
| A Discover | done              | baseline below; findings F1–F8                                |
| B Decide   | done              | decision record below; HTML sketches N/A (no renderer — B1)   |
| C Slice    | done              | tokens, primitives, 6 slice screens; tests 12→18              |
| D Rollout  | done              | 44/44 rows accounted (1 N/A); all implemented/unverified (B1) |
| E Verify   | done (code-level) | see Verification                                              |

## Baseline (before any change, 2026-12-10)

- `pnpm --filter @qareebgo/mobile typecheck` 0 · `lint` 0 · `test` 0 (3 files, 12 tests).
- Android bundle: see `bundle` row in Verification.
- Repo state: `?? docs/marketing/`, `?? packages/brand/png/tiktok-profile-1080.png` — owner's, untouched.

## Findings (verified in code)

| ID  | Sev    | Finding                                                                                                                                                                               | Source                                 | Resolution                               |
| --- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ---------------------------------------- |
| F1  | P1→N/A | Grey gear in screenshots is not app code (no gear/cog icon in `app/` or `src/`); it is the Expo Go / dev-client floating dev-tools button, absent from release builds. Left in place. | grep                                   | N/A for release                          |
| F2  | P2     | `/kit` design-kit route ships in release and is deep-linkable; only the Account link is `__DEV__`-gated.                                                                              | `app/kit.tsx`                          | gate route                               |
| F3  | P0     | Order tracker maps `READY_FOR_PICKUP` to the "Packing" stage while the pill says "Packed" — two competing states.                                                                     | `src/components/market.tsx` `STAGE_OF` | one 5-stage mapping                      |
| F4  | P1     | "1 items": only bare `items` keys, no `_one` plural forms (en + ur).                                                                                                                  | `src/i18n/*.ts`                        | add `_one` keys                          |
| F5  | P1     | `ink.subtle` #7a817c = 3.99:1 on white, used for readable hints.                                                                                                                      | tokens                                 | mobile `ink.subtle` remap                |
| F6  | P1     | Icon buttons 44 dp, chips/segments 40 dp min — under 48 dp.                                                                                                                           | `ui.tsx`                               | raise to 48                              |
| F7  | P1     | Shadow on every Card/ListGroup/StatTile/IconButton/Segment/Button + tab bar → repetitive floating boxes.                                                                              | `ui.tsx`, `mode.tsx`                   | flat, hairline groups                    |
| F8  | —      | `@qareebgo/design-tokens` also feeds `apps/admin` (theme.css) and its tests pin `brand-600`.                                                                                          | package                                | remap in `apps/mobile/src/theme.ts` only |

## Phase B — decision record

Palette mapping (no "Ocean" token exists in the repo): **Ocean** = D-080 Pine Green ramp (action `#0F766E`, warm grey
canvas `#F6F6F3`, gold accent); **Deep Ocean** = brief candidate (`#123D35` deep, `#126C56` action, `#F7F8F5` canvas,
`#E0E5E1` divider, `#65716B` muted).

| Test                                             | Ocean `#0F766E`                                  | Deep Ocean `#126C56`        | Note                                                     |
| ------------------------------------------------ | ------------------------------------------------ | --------------------------- | -------------------------------------------------------- |
| White text on action                             | 5.47 : 1                                         | 6.35 : 1                    | both AA                                                  |
| Hue vs done/success green (`#106B33`, hue ≈143°) | ≈175° (32° apart)                                | ≈163° (20° apart)           | Deep Ocean blurs into "Delivered / Allowed / Paid" pills |
| Fit with logo green `#16921B` (≈122°)            | contrasting teal, reads as a second brand colour | closer, but neither matches | logo stays artwork-only                                  |
| Deep anchor                                      | ramp 800 `#094642` (10.7 : 1)                    | `#123D35` (12.0 : 1)        | near-identical role                                      |
| Owner record                                     | D-080 explicit choice                            | —                           |                                                          |

**Chosen: "Deep Ocean on the Ocean ramp".** Keep the Ocean hue for every action (owner's D-080 choice, clearer
separation from success state), adopt the Deep Ocean _structure_: one deep anchor tone (ramp 800/900) reserved for the
single most important status/figure per screen, cooler neutral canvas `#F7F8F5`, divider `#E0E5E1`, ink `#141C19`,
muted `#5F6A64`; readable "subtle" text raised to AA. Gold accent retired from UI chrome. Remapped in
`apps/mobile/src/theme.ts` only (F8); admin keeps its tokens.

Directions compared:

| Direction                                                                                    | Task clarity                         | Originality                                      | Urdu                                | Contrast           | Asset cost                                                | Maintain          | Verdict                                      |
| -------------------------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------ | ----------------------------------- | ------------------ | --------------------------------------------------------- | ----------------- | -------------------------------------------- |
| 1 Compact utility — flat grouped lists, type-led hierarchy, one deep anchor panel per screen | high                                 | medium-high (anchor panel + numbered stage rail) | high (no text in images, rows grow) | high               | none                                                      | high (primitives) | **selected**                                 |
| 2 Image-selective market — photo category tiles, shop covers                                 | medium                               | medium                                           | medium                              | risk on photo text | high: no licensed category photos, APK/data cost on 2G/3G | low               | rejected: no truthful assets, heavier        |
| 3 Local graphic language — truck-art patterns, multi-accent                                  | low (decoration competes with tasks) | high                                             | low (busy behind Nastaliq/Naskh)    | risk               | medium                                                    | low               | rejected; conflicts with D-080 single accent |

System rules: zero default elevation (shadow only on real overlays: sheets, ring/offer alarms); groups = white surface +
hairline border + hairline row dividers; 16 dp gutter; 48 dp min targets (icon buttons, chips, segments), 56 dp primary;
screen title 28 semibold, section 20 semibold, body 16, metadata 14 (nothing below 14 for instructions; tab labels 12);
money display 34 bold, tabular where Inter supports it. Inter 500 not loaded → 600 (bundle size). Filters = chips with
explicit selected fill **and** check icon. Status = word + dot + tone, never colour alone. One primary action per
viewport.

## Route / state coverage

| Route                                          | Role   | Status                 | Notes                                                                                                                                                                                                                           |
| ---------------------------------------------- | ------ | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| app/_layout.tsx                                | shared | N/A                    | root providers, no UI of its own                                                                                                                                                                                                |
| app/index.tsx                                  | shared | implemented/unverified | redirect/spinner; primitives                                                                                                                                                                                                    |
| app/onboarding/language.tsx                    | shared | implemented/unverified | shadow removed, radii                                                                                                                                                                                                           |
| app/onboarding/welcome.tsx                     | shared | implemented/unverified | brand panel → deep anchor; lang pills 48 dp                                                                                                                                                                                     |
| app/onboarding/phone.tsx                       | shared | implemented/unverified | sign-in/up tabs 48 dp; password toggle 48 dp                                                                                                                                                                                    |
| app/onboarding/recovery-code.tsx               | shared | implemented/unverified | inherits system styling (primitives); not individually reviewed; FLAG_SECURE untouched                                                                                                                                          |
| app/onboarding/name.tsx                        | shared | implemented/unverified | inherits system styling (primitives); not individually reviewed; forward arrow flips in Urdu                                                                                                                                    |
| app/onboarding/location.tsx                    | shared | implemented/unverified | reviewed: denied GPS / GPS failure / outside area / API error already distinct; added Open settings when permission is permanently denied                                                                                       |
| app/onboarding/forgot.tsx                      | shared | implemented/unverified | inherits system styling (primitives); not individually reviewed                                                                                                                                                                 |
| app/onboarding/set-password.tsx                | shared | implemented/unverified | inherits system styling (primitives); not individually reviewed                                                                                                                                                                 |
| app/security/password.tsx                      | shared | implemented/unverified | inherits system styling (primitives); not individually reviewed                                                                                                                                                                 |
| app/security/recovery-code.tsx                 | shared | implemented/unverified | inherits system styling (primitives); not individually reviewed; FLAG_SECURE untouched                                                                                                                                          |
| app/account.tsx + */account.tsx                | shared | implemented/unverified | identity → missing-critical-permission warning → settings (notification history vs OS alerts) → security → permissions → about → sign-out; recovery hint states old code stops working (auth.service)                           |
| app/inbox.tsx                                  | shared | implemented/unverified | flat group, 'read all' 48 dp                                                                                                                                                                                                    |
| app/complaints.tsx                             | shared | implemented/unverified | inherits system styling (primitives); not individually reviewed                                                                                                                                                                 |
| app/ticket/[id].tsx                            | shared | implemented/unverified | inherits system styling (primitives); not individually reviewed                                                                                                                                                                 |
| app/chat/[orderId].tsx                         | shared | implemented/unverified | attach/send/input 48 dp, radii                                                                                                                                                                                                  |
| app/kit.tsx                                    | dev    | implemented/unverified | F2: release redirects to /                                                                                                                                                                                                      |
| app/buyer/home.tsx                             | buyer  | implemented/unverified | greeting hero removed; logo+address+inbox → search → address step / shops; address-error & home-error retry states                                                                                                              |
| app/buyer/categories.tsx                       | buyer  | implemented/unverified | 3/2/1 adaptive columns by width+fontScale, wrapping labels, retry                                                                                                                                                               |
| app/buyer/basket.tsx                           | buyer  | implemented/unverified | 48 dp clear/shop targets; stepper a11y names                                                                                                                                                                                    |
| app/buyer/orders.tsx                           | buyer  | implemented/unverified | live: status headline + next step + 5-stage tracker; past: pill; ID/date kept                                                                                                                                                   |
| app/browse/search.tsx                          | buyer  | implemented/unverified | flat field/list                                                                                                                                                                                                                 |
| app/browse/category/[id].tsx                   | buyer  | implemented/unverified | was blank without address → explicit address step                                                                                                                                                                               |
| app/browse/shop/[id].tsx                       | buyer  | implemented/unverified | flat storefront card                                                                                                                                                                                                            |
| app/browse/product/[id].tsx                    | buyer  | implemented/unverified | flat shop row; sticky add bar unchanged                                                                                                                                                                                         |
| app/checkout.tsx                               | buyer  | implemented/unverified | step numbers deep, radii; idempotency + loading-disabled submit unchanged                                                                                                                                                       |
| app/order/[id].tsx                             | buyer  | implemented/unverified | headline + next step (live) or pill + cancel reason (ended: buyer/shop/SHOP_TIMEOUT codes); delivery code = deep anchor, FLAG_SECURE kept                                                                                       |
| app/shop/_layout.tsx                           | shop   | implemented/unverified | inherits system styling (primitives); not individually reviewed                                                                                                                                                                 |
| app/shop/orders.tsx                            | shop   | implemented/unverified | 5 filters wrap (all visible), per-filter empty copy, flat queue; keep-app-open copy kept (real push not yet verified, QA B4)                                                                                                    |
| app/shop/products.tsx                          | shop   | implemented/unverified | labelled Add, edit vs stock separate targets, stock switch named per product + pending spinner + error, status line on every row incl. Live, filter/search empty copy                                                           |
| app/shop/earnings.tsx                          | shop   | implemented/unverified | anchor: 'Your balance with QareebGo' + state; week = delivered orders + net charges (traced to money.service summarise); billing note kept                                                                                      |
| app/shop/settings.tsx                          | shop   | implemented/unverified | switch+state+pause help; 7 compact day rows (state/time, per-day Open switch, tap to edit); missing day = Closed, no-schedule note, equal times = Open all day, earlier close = closes next day (shared isShopOpenAt/dayCovers) |
| app/shop-order/[id].tsx                        | shop   | implemented/unverified | duplicate status heading removed (pill once); actions unchanged (server can())                                                                                                                                                  |
| app/shop-product/add.tsx                       | shop   | implemented/unverified | partly reviewed (restricted-category notice, errors); inherits system styling                                                                                                                                                   |
| app/shop-onboarding/index.tsx                  | shop   | implemented/unverified | inherits system styling (primitives); not individually reviewed; arrows flip in Urdu                                                                                                                                            |
| app/shop-onboarding/wizard.tsx                 | shop   | implemented/unverified | inherits system styling (primitives); not individually reviewed; arrows flip in Urdu                                                                                                                                            |
| app/bill/[id].tsx                              | shop   | implemented/unverified | reviewed: labels come from API fields (commission, delivery share, credits, carried, total); status in words; no change beyond primitives                                                                                       |
| app/rider/jobs.tsx                             | rider  | implemented/unverified | one status group (anchor when online, confirmed by server), location-denied → Open settings, cash-over-limit notice, cash/level rows                                                                                            |
| app/rider/earnings.tsx                         | rider  | implemented/unverified | explicit segmented period, own earnings display, separate 'cash you hold for shops' + limit meter, both cash instructions kept                                                                                                  |
| app/rider/active.tsx                           | rider  | implemented/unverified | stage banner = deep anchor; map card edge; transitions/codes/photos unchanged                                                                                                                                                   |
| app/rider-onboarding/index.tsx                 | rider  | implemented/unverified | inherits system styling (primitives); not individually reviewed                                                                                                                                                                 |
| overlays: ring, offer alarm, shop-switch sheet | shared | implemented/unverified | alarms keep bright brand fill on purpose (urgent full-screen, 5.47 : 1); sheet uses new radii                                                                                                                                   |

## Verification (2026-12-10, this machine, same environment as baseline)

| Check                                                                     | Before                                | After                                                                                 |
| ------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------- |
| `pnpm --filter @qareebgo/mobile typecheck`                                | pass                                  | pass                                                                                  |
| `… lint` (max-warnings 0)                                                 | pass                                  | pass                                                                                  |
| `… test`                                                                  | 12 passed                             | 18 passed (+4 tracker mapping F3, +2 plurals F4)                                      |
| `… bundle:check` (Android, `--clear`)                                     | 6.6 MB hbc, 2100 modules, 24.6 s wall | 6.7 MB hbc, 2101 modules, 30.9 s wall (cold-cache build time, noise; not app runtime) |
| Prettier on changed files                                                 | —                                     | pass                                                                                  |
| `packages/design-tokens`                                                  | untouched (admin unaffected)          | untouched                                                                             |
| Runtime screenshots, TalkBack, font 200 %, 320/360/412 dp, startup/memory | NOT RUN (B1)                          | NOT RUN (B1)                                                                          |

Protected behaviour (re-read in diff): API calls, mutations, idempotency keys, order/delivery transitions, money values
(all from server), cash rules, permission requests, FLAG_SECURE screens, testIDs — unchanged. Presentation changes
that follow server rules: shop-hours missing day shown Closed / no-schedule note (`isShopOpenAt`); Money labels traced
to `money.service.summarise`; recovery-code hint traced to `auth.service` (old code stops working).

Manual device checks still owed (Expo dev build, Android, en + ur): Buyer address → category → basket → checkout →
order tracker at each status; shop New → accept → packed → request rider; products stock switch success/failure;
shop hours toggle + save; rider go online (allow/deny location) → offer → active → earnings; account permission
warning; system font 200 % on Categories, Products, Settings; 320 dp width (5 order filters wrap to 2 lines).

## V3 — Emerald & Saffron (owner-approved 2026-12-10, D-091)

Palette (measured on the exact pairs): deep `#0B4D3B`, action `#0E7A5F`, saffron `#E8A33D`, ivory `#FBF8F1`,
ink `#1A2420`, success `#247A4D`. White/action 5.29 · white/deep 9.82 · ink/saffron 7.39 · saffron/deep 4.55 (bold
only) · success/white 5.30 · muted/ivory 5.30 · control edge/ivory 3.61. Saffron/white 2.16 → never saffron text.

Layout changes (not just recolour):

- `HeaderBand` (deep, behind the status bar; renders `<StatusBar style="light" />` only while its screen is focused) on **Buyer Home** (address, inbox,
  white search, cash-on-delivery mark (reuses `checkout.cod` copy) + department shortcuts below), **Shop Orders** (title, shop name, live
  Open/Paused pill), **Rider Jobs** (title, Online/Offline success pill, help, one saffron decisive action). Other
  screens stay ivory + ink titles (Money keeps its single anchor panel).
- Saffron only as a fill/mark: basket tab count, shop page basket bar count, new-order edge + countdown chip, COD
  mark, rider Go online / Active job, unread dot on a band. Prices: deep emerald or ink.
- Buttons: `accent` (saffron + ink) and `inverse` (outlined white on deep). Tracker shows one line
  ("Step 3 of 5: Packed") under 360 dp or large text. Tab labels 11 px under 360 dp.
- Fixes found from real renders: stray "· shop" when a product has no unit; "My products" title wrapping; checkout
  button wrapping; basket bar arrow not mirrored in Urdu; black basket bar → deep emerald; dev test-account
  address label `'Home'` failed the `HOME|SHOP|WORK|OTHER` contract and broke Buyer Home for that account
  (`apps/api/scripts/test-accounts.ts` fixed + local row corrected; the Prisma column default is still `"Home"` —
  app traffic always sends `HOME`, so left for the owner).

Rendered evidence: web preview (react-native-web, phone viewport, real local API + test accounts) — Buyer home,
categories, orders, order detail, shop page, product, search, inbox, basket, checkout; Shop orders, products,
money, settings, account; Rider jobs, earnings; welcome, sign-in; English + Urdu; 390 dp and 320 dp. Screenshots kept outside both repos in the session scratchpad (`/tmp/claude-1000/s/063878018132/scratchpad/screens/`, temporary). Not rendered: maps, camera, ring/offer alarms (now on the emerald ramp), rider active job, shop new-order card (no
PLACED order — saffron edge/countdown unseen), shop-order detail, bill detail, status-bar icon colour, 200 % text,
TalkBack, push. Web-only artefacts ignored: RN-web Switch in RTL, `direction` style
warning, nested-button warning.

## Blockers

- B1 No Android device/emulator (`adb` absent) and no `react-native-web`; installing either is outside the brief. Runtime
  screenshots, TalkBack, font-scale 200 % and 320/360/412 dp checks are **NOT RUN** — manual steps in final report.

## Next task

V3 rendered on web preview; owner: device pass (list above) → feedback → commit when approved. Nothing committed or pushed.
