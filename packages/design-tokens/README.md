# @qareebgo/design-tokens

The look of the chosen template — colours, corners, shadows — in one place, plus a phone-sized
text scale. Used by the Android app (NativeWind) and the staff admin panel (Tailwind v4). Task 0.7.

## What comes from where

| Token                                                                     | Source                                                                              |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Greens `brand-50…900`, ink, surfaces, lines, gold accent                  | Template `apps/web/app/globals.css`                                                 |
| `logo` green                                                              | Logo artwork (`packages/brand`) — not for small text                                |
| Corner radii (6, 8, 12, 17), card/raised shadows                          | Template                                                                            |
| Text sizes (body 16, min 12), touch sizes (48 / 56), Urdu line height 1.7 | **Changed for phones** — template sizes (8–13 px) are desktop-web sizes; plan 10 §1 |
| `ink-muted`, `accent-dark`                                                | Slightly darkened template colours so small text passes WCAG AA contrast            |
| Mode colours (buyer / shop / rider), status colours                       | **Added** — plan 10 §1 needs them; the template has none                            |

Every text/background pair is tested for WCAG AA contrast (≥ 4.5 : 1).

## Use

```ts
// apps/mobile/tailwind.config.js (task 1.10)
const { nativewindTheme } = require('@qareebgo/design-tokens');
module.exports = { theme: { extend: nativewindTheme } };

// React Native shadow style
import { nativeShadows } from '@qareebgo/design-tokens';
<View style={nativeShadows.card} />
```

```css
/* apps/admin global CSS (task 1.9) */
@import 'tailwindcss';
@import '@qareebgo/design-tokens/theme.css';
```

Change a value in `src/tokens.ts`, run `pnpm --filter @qareebgo/design-tokens build`, and both
the app theme and the admin CSS update.
