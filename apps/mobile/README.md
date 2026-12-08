# QareebGo Android app (`@qareebgo/mobile`)

Expo SDK 58 / React Native. One app with three modes: **Buyer**, **My Shop**, **Rider**.
Urdu (right-to-left) by default, English one tap away.

## Run it on your phone (Expo Go)

1. Install **Expo Go** from the Play Store on an Android phone on the **same Wi-Fi** as this computer.
2. Start the local services and the API (from the monorepo root):
   ```bash
   pnpm infra:up
   pnpm --filter @qareebgo/api build && pnpm --filter @qareebgo/api start
   ```
3. Put your computer's Wi-Fi address in `apps/mobile/.env` (copy from `.env.example`):
   `EXPO_PUBLIC_API_URL=http://<your-computer-ip>:4000/v1`
4. Start the app server and scan the QR code with Expo Go:
   ```bash
   pnpm --filter @qareebgo/mobile dev
   ```

Sign in with a phone number and password (D-089, no SMS). For ready-made local test accounts run
`pnpm --filter @qareebgo/api accounts:test` and log in with the password it prints about
(`TEST_ACCOUNTS_PASSWORD`, dev default `test-pass-2026`).

## What is in M1

Language → phone → 6-digit code → name → location (GPS + landmark) → home, plus the mode switcher
(Account tab) and empty tabs for every mode. **Account → Design kit** shows the building blocks
converted from the web template (buttons, chips, quantity stepper, product card, bottom sheet).

## Structure

| Path                      | What                                                                             |
| ------------------------- | -------------------------------------------------------------------------------- |
| `app/`                    | Screens (Expo Router): `onboarding/*`, `buyer/*`, `shop/*`, `rider/*`, `kit.tsx` |
| `src/components/ui.tsx`   | Base components (RTL-aware, 48 dp touch targets)                                 |
| `src/components/mode.tsx` | Mode tabs, placeholders, Account screen, mode switcher                           |
| `src/i18n/`               | Urdu and English texts — keys must match (tested)                                |
| `src/state/session.ts`    | Login tokens in secure storage; language and mode preferences                    |
| `src/theme.ts`            | Template colours/sizes from `@qareebgo/design-tokens`                            |
| `src/api.ts`              | The API client (`@qareebgo/api-client`)                                          |

## Checks

```bash
pnpm --filter @qareebgo/mobile typecheck
pnpm --filter @qareebgo/mobile test          # translation completeness
pnpm --filter @qareebgo/mobile bundle:check  # builds the Android JS bundle
```

Notes: styling uses React Native StyleSheet with the design tokens instead of NativeWind
(decision D-031). The loud order ringtone needs a development build (task in M3).
