# 05 — Authentication, Authorization & Identity Verification

## 1. App users: phone + OTP

No passwords for buyers/shops/riders — rural users forget them and SIM = identity in Pakistan
(SIMs are biometrically registered to a CNIC).

### Flow

```mermaid
sequenceDiagram
    participant App
    participant API
    participant Redis
    participant SMS
    App->>API: POST /auth/otp/request {phone, purpose:"login"}
    API->>API: normalise to E.164 (+92), check ban list, rate limits
    API->>Redis: store HMAC(otp), attempts=0, TTL 5 min
    API->>SMS: send "QareebGo code: 4821" (+ Android SMS Retriever hash)
    API-->>App: {requestId, resendAfterSec: 60}
    App->>API: POST /auth/otp/verify {requestId, code, deviceInfo}
    API->>Redis: compare constant-time, attempts++ (max 5)
    API->>API: upsert user, create device + session
    API-->>App: {accessToken (15 min), refreshToken (30 days), user, roles, capabilities}
```

Rules:

- OTP: 6 digits (4 is too guessable at scale), single use, 5-minute TTL, max 5 verify attempts per request.
- Rate limits (Redis sliding window): per phone 3 requests / 10 min and 10 / day; per IP 20 / hour; per device 10 / day. Global SMS budget circuit-breaker (alert + stop if spend spikes — protects against SMS-pumping fraud).
- Only `+92` mobile numbers accepted in R1 (`3xx xxxxxxx`).
- Auto-fill on Android via **SMS Retriever API** (no SMS read permission needed).
- In `local`/`staging`, a fixed OTP for allow-listed test numbers only (never in prod — enforced by config validation).

### Tokens

- **Access token**: JWT, 15 min, signed with EdDSA (Ed25519) or RS256; key id (`kid`) for rotation. Claims: `sub` (user id), `sid` (session id), `roles`, `cap` (capability flags e.g. `shop:active`, `rider:active`), `did` (district id). No PII in token.
- **Refresh token**: 256-bit random opaque string, stored **hashed** in `sessions`. **Rotated** on every use; presenting an already-used token revokes the whole family (theft detection).
- Mobile stores both in `expo-secure-store` (Android Keystore-backed).
- Logout = revoke session. "Log out of all devices" revokes all sessions.
- Capabilities in the token can be stale for ≤ 15 min; **sensitive actions re-check the DB** (shop status before listing a product, rider status before accepting a job). Suspending a user also revokes their sessions immediately.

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
| Manage categories/master catalog, moderate products |      ✓      |     |                                        |    ✓    |         |
| Orders board, reassign rider, cancel                |      ✓      |  ✓  |                                        |         |  view   |
| Tickets / disputes                                  |      ✓      |  ✓  |                                        |         |    ✓    |
| Refunds & adjustments                               |      ✓      |     | ✓ (needs 2nd approver above threshold) |         |         |
| Verify cash deposits, run payouts                   |      ✓      |     |                   ✓                    |         |         |
| Commission & fee rules, app settings                |      ✓      |     |                                        |         |         |
| Manage admin users                                  |      ✓      |     |                                        |         |         |

Admins may be scoped to districts (`district_ids`). Every admin write → `audit_logs`; every KYC document view → audit log entry (`kyc.document.view`).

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
