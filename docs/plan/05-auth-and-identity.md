# 05 — Authentication, Authorization & Identity Verification

## 1. App users: phone + password (D-089 — no SMS)

> Until D-089 this section described SMS one-time codes (D-005). QareebGo now sends **no SMS**:
> app users sign in with their Pakistani mobile number and a password. The number is the account
> key and a contact number — **not** proof that the person owns it (see §1.4 and
> `docs/FUTURE_PHONE_VERIFICATION.md`).

### 1.1 Flow

```mermaid
sequenceDiagram
    participant App
    participant API
    participant Redis
    participant DB
    App->>API: POST /auth/register {phone, password, accountType, device}
    API->>API: normalise to +92, ban list, password policy, per-IP limit
    API->>DB: user + one role + argon2id hash + HMAC(recovery code)
    API-->>App: {tokens, user, isNewUser: true, recoveryCode (shown once)}
    App->>API: POST /auth/login {phone, password, accountType?, device}
    API->>Redis: reserve a try (per number+network, per number/day)
    API->>DB: find user; argon2id verify (dummy hash for unknown numbers)
    API-->>App: {tokens, user} | 401 INVALID_CREDENTIALS | 409 ACCOUNT_TYPE_MISMATCH | 429 LOGIN_LOCKED
```

Rules:

- **One account per phone number** (`users.phone_e164` unique, any writing of the number is the same
  account) with **exactly one account type** (D-082; a database trigger refuses a second type). It is
  _not_ "one account per number per role".
- Only `+92` mobile numbers (`3xx xxxxxxx`); spaces, dashes, `0`/`92`/`+92`/`0092` and Urdu digits are
  normalised silently.
- Passwords: 8–128 characters; the server refuses common and local patterns (`pakistan123`,
  `allah786`, years, sequences, keyboard runs, repeats) and the phone number. Stored only as argon2id.
- Wrong passwords (a "network" = IPv4 address or IPv6 /64): **5 per number + network in 15 minutes**,
  checked first (a locked network adds nothing more); **at most 10 per network per day** count towards
  the **50-per-number daily lock**. Locking a number for everyone therefore needs at least 5 networks
  guessing for a day; phones already signed in keep working; the recovery or staff code clears the
  lock. Per-IP limits: login 30 / 10 min, sign-up 10 / hour, reset 10 / hour; reset also 5 per number +
  network / hour, 20 per network / day, 200 per number / day (codes have 50–80 random bits).
- Unknown number, wrong password and "no password yet" give the same answer with the same argon2 work.
  `ACCOUNT_TYPE_MISMATCH` (with `registeredAs`) is returned only after the password matched.
  Sign-up answers 409 `PHONE_TAKEN` for a registered number — unavoidable with unique numbers; the
  per-IP sign-up limit slows anyone listing numbers this way.
- Old app builds still calling `/auth/otp/*` get 426 `UPGRADE_REQUIRED`.

### 1.2 Recovery without SMS

1. **Recovery code** (self-service): 16 characters (80 random bits) shown once at sign-up, after a reset
   and when an SMS-era account sets its first password; stored as an HMAC; screenshots blocked; single
   use; "Account → New recovery code" (needs the password) replaces it. `POST /auth/password/reset
{phone, code, newPassword}`.
2. **Staff reset code** (lost both): staff with `users.login_reset` (super admin, ops) check identity —
   **KYC selfie** against the approved shop / rider KYC, or **order details** for buyers, or "other"
   (super admin only, written note) — then issue a 10-character code valid **30 minutes**, single use,
   one active at a time, max 3 per account per day and 10 per staff member per hour. The audit log keeps
   who, which check and the note — never the code. Every phone of the account is pushed "a reset code
   was issued". Staff read the code by voice call or in person.
3. A reset revokes every session, issues a new recovery code and pushes "your password was changed".
   Knowing the phone number alone never resets anything.

### 1.3 Accounts from the SMS era

Existing accounts keep `phone_verified_at` with `phone_verification_method = 'SMS_OTP'` (the SMS
check really happened). They have no password: login with any password fails. While their phone is
still signed in (refresh token), the app forces **Set a password** (no skip) and shows a recovery code.
If they are signed out, they use the staff reset path. Sign-up with their number answers `PHONE_TAKEN`.

### 1.4 What the phone number does NOT prove

`phone_verified_at` is set only by a phone-verification provider through `PhoneVerificationPolicy`
(none at launch, `PHONE_VERIFICATION=off`); staff actions never set it. Someone can therefore sign up
with a number they do not own (**number squatting**). Mitigations: shop and rider KYC (CNIC + selfie),
staff number-release disputes and bans (`docs/runbooks/account-help.md`), and adding a provider later
(`docs/FUTURE_PHONE_VERIFICATION.md`).

### Tokens

- **Access token**: JWT, 15 min, signed with EdDSA (Ed25519) or RS256; key id (`kid`) for rotation. Claims: `sub` (user id), `sid` (session id), `roles`, `cap` (capability flags e.g. `shop:active`, `rider:active`), `did` (district id). No PII in token.
- **Refresh token**: 256-bit random opaque string, stored **hashed** in `sessions`. **Rotated** on every use; presenting an already-used token revokes the whole family (theft detection).
- Mobile stores both in `expo-secure-store` (Android Keystore-backed).
- Logout = revoke session. "Log out of all devices" revokes all sessions.
- Capabilities in the token can be stale for ≤ 15 min; **sensitive actions re-check the DB** (shop status before listing a product, rider status before accepting a job). Suspending a user also revokes their sessions immediately.
- Changing or resetting the password revokes the other sessions.

### Device trust (R2)

Google **Play Integrity API** verdict on login and on rider job acceptance; store verdict on `devices`. Riders/shops on rooted/emulated devices get flagged for review rather than hard-blocked initially.

## 2. Authorization

### 2.1 Role & capability model

| Capability         | Granted when                                                                 |
| ------------------ | ---------------------------------------------------------------------------- |
| `buyer`            | any active user                                                              |
| `shop:onboarding`  | has `SHOP_OWNER` role, shop not yet approved — can edit their KYC draft only |
| `shop:active`      | shop `ACTIVE` — can manage products, orders, request riders                  |
| `rider:onboarding` | `RIDER` role, profile pending                                                |
| `rider:active`     | rider `ACTIVE` — can go online, accept jobs                                  |

### 2.2 Enforcement layers (NestJS)

1. `JwtAuthGuard` (global) — validates token; `@Public()` for open routes.
2. `CapabilityGuard` with `@RequireCap('shop:active')`.
3. **Ownership checks in the service layer** (prevents IDOR): every query for a shop resource is scoped `WHERE shop_id = currentUser.shopId`; every order read checks the caller is the buyer, the shop owner, the assigned rider, or an admin. Never trust an id from the client alone.
4. Postgres row-level security is _not_ used in R1 (complexity), but repository helpers make scoping mandatory (`shopScoped(ctx)`), and integration tests assert cross-tenant access returns 404.

### 2.3 What each party can see about the others (privacy)

| Data                           | Buyer sees         | Shop sees               | Rider sees                              |
| ------------------------------ | ------------------ | ----------------------- | --------------------------------------- |
| Buyer name                     | —                  | first name              | first name                              |
| Buyer phone                    | —                  | yes, while order active | yes, only from assignment to completion |
| Buyer exact location           | —                  | yes (for distance)      | after accepting the job                 |
| Rider name, photo, vehicle no. | after assignment   | after assignment        | —                                       |
| Rider phone                    | while order active | while order active      | —                                       |
| Shop phone, location           | yes                | —                       | yes                                     |
| CNIC / KYC docs                | never              | never                   | never                                   |

R2 option: number masking (call through a virtual number) if harassment reports appear.

## 3. Admin authentication (separate system)

- Email + password (argon2id) + **mandatory TOTP** 2FA. Optional WebAuthn later.
- Admin panel hosted on `admin.<domain>` behind **Cloudflare Access** (allow-listed staff emails / identity provider) — a second wall before the app login.
- Session: httpOnly, Secure, SameSite=Strict cookie held by the Next.js server; idle timeout 30 min, absolute 12 h.
- Staff refresh tokens rotate like app tokens, with a **20-second grace window** (D-041): parallel refreshes with the same token (several admin pages loading at once) all get the same new session, cached encrypted in Redis. Reuse after the window revokes the whole family, and a session ended by logout is never handed back.
- Lockout after 5 failed attempts (15 min), alerts on new-country login.
- Admin roles & permissions:

| Permission                                          | SUPER_ADMIN | OPS |                FINANCE                 | CATALOG | SUPPORT |
| --------------------------------------------------- | :---------: | :-: | :------------------------------------: | :-----: | :-----: |
| Review/approve KYC                                  |      ✓      |  ✓  |                                        |         |         |
| View KYC documents                                  |      ✓      |  ✓  |                                        |         |         |
| Suspend/ban users, shops, riders                    |      ✓      |  ✓  |                                        |         |         |
| Account help: look up, one-time reset code (D-089)  |      ✓      |  ✓  |                                        |         |         |
| Manage categories/master catalog, moderate products |      ✓      |     |                                        |    ✓    |         |
| Orders board, reassign rider, cancel                |      ✓      |  ✓  |                  view                  |         |  view   |
| Tickets / disputes                                  |      ✓      |  ✓  |                                        |         |    ✓    |
| Refunds & adjustments                               |      ✓      |     | ✓ (needs 2nd approver above threshold) |         |         |
| Verify cash deposits, run payouts                   |      ✓      |     |                   ✓                    |         |         |
| Commission & fee rules, app settings                |      ✓      |     |                                        |         |         |
| Manage admin users                                  |      ✓      |     |                                        |         |         |
| Audit log                                           |      ✓      |  ✓  |                                        |         |         |

Admins may be scoped to districts (`district_ids`). Banning/suspending an **account** and issuing reset codes need all-district staff (accounts have no district — D-108); shop and rider actions stay district-scoped. Every admin write → `audit_logs`; every KYC document view → audit log entry (`kyc.document.view`).

## 4. Identity verification (KYC)

### 4.1 Shop verification

```mermaid
stateDiagram-v2
    [*] --> DRAFT: user taps "Open your shop"
    DRAFT --> SUBMITTED: all required docs uploaded
    SUBMITTED --> UNDER_REVIEW: admin opens it
    UNDER_REVIEW --> APPROVED
    UNDER_REVIEW --> REJECTED: reason shown
    UNDER_REVIEW --> NEEDS_INFO: what is missing
    NEEDS_INFO --> SUBMITTED: user resubmits
    REJECTED --> DRAFT: may reapply after 7 days
    APPROVED --> [*]
```

**Required from shop owner**

1. Full name as on CNIC, CNIC number (13 digits, format-checked `XXXXX-XXXXXXX-X`), date of birth.
2. CNIC front & back photos (camera only in-app, no gallery — reduces reuse of others' images).
3. Selfie holding the CNIC.
4. Shop front photo showing the signboard — **GPS location and timestamp captured at the same moment**; must be inside a live service area.
5. Shop name, type, phone, opening hours, payout account (title must match CNIC name; mismatch → flagged).

**Admin checklist (shown in panel, all must be ticked)**

- CNIC photo is clear, not edited; name/number match typed values; age ≥ 18.
- Selfie face matches CNIC photo.
- Shop photo GPS matches the pin and is inside the district; signboard name matches.
- CNIC HMAC not in `banned_identities` and not linked to another approved shop.
- Phone call to the shop owner (optional in R1, required for shops in restricted categories).
- Approve → shop `ACTIVE`, user notified, capability granted; reject requires a reason code + text.

### 4.2 Rider verification

Same flow, documents: CNIC front/back, selfie with CNIC, **driving licence** (required for motor vehicles), vehicle registration book (front/back), vehicle photo with readable number plate, emergency contact. For `TRUSTED` tier additionally: guarantor's name, phone, CNIC photo (admin calls guarantor), and optionally a police character certificate.

**Trust tiers**

| Tier     | How to reach                                             | Max parcel value | COD cash limit |
| -------- | -------------------------------------------------------- | ---------------- | -------------- |
| NEW      | approved                                                 | PKR 5,000        | PKR 10,000     |
| STANDARD | 20 completed deliveries, rating ≥ 4.3, no open incidents | PKR 25,000       | PKR 30,000     |
| TRUSTED  | 100 deliveries + guarantor verified + admin approval     | PKR 150,000      | PKR 75,000     |

(Values are defaults in `app_settings`, editable by SUPER_ADMIN.)

### 4.3 Data protection for KYC

- Files go to the **private** bucket via presigned PUT (5 min, exact content-type & max size), never through the API body. Server validates magic bytes & dimensions after upload, strips EXIF _except_ we first copy GPS/time to DB.
- Staff never get a storage link: the API streams a **watermarked** copy (staff email + time) to staff with `kyc.documents.view`, and every view is audit-logged as `kyc.document.view` (D-048).
- CNIC number: AES-256-GCM encrypted (`cnic_enc`) with a data key from the secret manager; uniqueness via `cnic_hmac` (HMAC-SHA256 with a separate secret). Admin UI shows masked `35202-*****12-3` unless "reveal" (audited).
- Future automation (R3): NADRA Verisys / licensed KYC vendor & selfie liveness — behind `KycProvider` so the flow stays the same.
