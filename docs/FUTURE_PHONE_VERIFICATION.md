# Future phone verification (D-089)

QareebGo launches **without SMS**. People sign in with their mobile number and a password, and the
number is **not** proof that the person owns it. This document explains how to add real phone
ownership verification later (SMS one-time code, WhatsApp, a carrier check or flash call) **without
changing sign-in, accounts or business logic**.

## 1. What exists today

| Piece                                                   | Where                                              | State at launch                                              |
| ------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------ |
| `PhoneVerificationProvider` (abstract adapter)          | `apps/api/src/auth/phone-verification.ts`          | No implementation installed                                  |
| `PhoneVerificationPolicy.requiredFor(event)`            | same file                                          | Always `false` (`PHONE_VERIFICATION=off`)                    |
| `PhoneVerificationPolicy.markPhoneVerified(db, id, p)`  | same file                                          | The **only** code allowed to set `users.phone_verified_at`   |
| `PHONE_VERIFICATION` setting                            | `apps/api/src/config/env.ts`                       | Accepts only `off`; anything else stops the API at start-up  |
| `users.phone_verified_at` + `phone_verification_method` | `apps/api/prisma/schema.prisma`                    | New users: `NULL`. SMS-era users: their old date + `SMS_OTP` |
| Database rule                                           | migration `20261208090000_password_auth`           | `CHECK (method IS NULL OR verified_at IS NOT NULL)`          |
| `/me` → `phoneVerified`, staff Users page               | `users.service.ts`, `apps/admin/app/(panel)/users` | Shown read-only; staff can never set it                      |

Verification events the policy already knows: `REGISTER`, `PHONE_CHANGE`, `PASSWORD_RESET`,
`SENSITIVE_ACTION`.

## 2. Rules any provider must follow

1. **Fail closed.** A timeout, provider error or unknown answer means "not verified". Never return a
   fake success, never fall back to "verified".
2. **No fixed or universal codes in production.** Test numbers with fixed codes may exist only in
   local/test configuration, guarded by `NODE_ENV` like `TEST_ACCOUNTS_PASSWORD` is today.
3. **Only `markPhoneVerified`** writes `phone_verified_at` / `phone_verification_method`, and only after
   the provider's `check()` returned the same normalised `+92…` number the account has.
4. Codes are stored as HMACs (reuse `OTP_HMAC_SECRET`), compared in constant time, single use, short
   expiry (≤ 5 min), max 5 tries per challenge, reserved atomically before checking.
5. Rate limits per number, per network and a **daily spend ceiling** (SMS pumping fraud) — the old
   SMS-era design is in git history: commit `fc569e1` and earlier, `apps/api/src/auth/otp.service.ts`
   and `apps/api/src/notifications/sms.provider.ts`.
6. Never log the number in full, the code or the provider's secret. Mask numbers to the last 4 digits.
7. Provider secrets live only in the server's `.env`, never in git, never in the app.

## 3. Steps to add a provider

1. **Adapter.** `apps/api/src/auth/providers/<name>.provider.ts` implementing
   `PhoneVerificationProvider` (`method` e.g. `'SMS_OTP'`, `'WHATSAPP_OTP'`; `start(phone)` →
   `{challengeId}`; `check(challengeId, code)` → `{phoneE164}` or `null`). Add a console/fake adapter
   for tests.
2. **Setting.** Extend `PHONE_VERIFICATION` in `env.ts` (e.g. `z.enum(['off', 'sms'])`) and its
   provider variables; refuse incomplete settings in production. Bind the adapter in `auth.module.ts`
   for that value.
3. **Policy.** Decide per event in `requiredFor()` — e.g. `PASSWORD_RESET` and `PHONE_CHANGE` first,
   `REGISTER` later. Keep `off` working: every event must still work without a provider.
4. **Endpoints.** `POST /auth/phone/verify/start` and `/confirm` (signed in), plus the reset variant
   (`/auth/password/reset/phone`) if resets by phone are wanted. On success call `markPhoneVerified`.
   Add contracts in `packages/shared/src/contracts/auth.ts` first, then the API client.
5. **App.** A "Verify your number" screen (6 boxes, `FLAG_SECURE`, resend timer, Urdu + English),
   reachable from Account and from flows the policy marks as required.
6. **Existing accounts.** Unverified accounts keep working; prompt them to verify. Do not log anyone
   out because they are unverified.
7. **Number-squatting clean-up.** When the real owner verifies a number held by an unverified account,
   follow `docs/runbooks/account-help.md` §3 (never auto-delete or merge accounts).
8. **Docs.** New decision row in `docs/plan/17-decisions-log.md`, update `05 §1`, `12`, `13`, the
   launch checklist and the Play Data safety answers (an SMS provider receives phone numbers).

## 4. Tests a provider change must add

- Start → check with the right code sets `phone_verified_at` and the method; the wrong code, an expired
  code, a reused code and parallel guesses do not (max 5).
- Provider failure or timeout → not verified, clear error, no session change.
- The number in `check()` must equal the account's number.
- Rate limits and the daily spend ceiling.
- `PHONE_VERIFICATION=off` still passes the whole current suite (password sign-in unchanged).
- No code, secret or full number in logs (`test/test-env-safety.test.ts` style checks).
- Existing compatibility checks: `apps/api/src/config/env.test.ts` (only `off` accepted today) and
  `apps/api/test/auth.test.ts` (sign-up never marks a number verified; SMS-era method kept).
