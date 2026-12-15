# Test plan — pilot gate (2026-12)

Owner of this file: whoever runs the testing phase. **Resume from PROGRESS**: the first row that is not DONE,
BLOCKED-OWNER or NEEDS-OWNER is the next task. Every task: run its tests → update the tables → `test(scope): …` commit.
Every phase ends with a green `pnpm check`. Only the TEST database (`qareebgo_test`), throwaway databases and the
local Docker stack are used. Nothing is pushed.

## PROGRESS

| task                                                                                                    | status | commit  | note                                                                                                |
| ------------------------------------------------------------------------------------------------------- | ------ | ------- | --------------------------------------------------------------------------------------------------- |
| P0.1 env: install, infra up/check, test DB migrated, baseline API suite                                 | DONE   | —       | 38 files, 324 tests green, 650 s                                                                    |
| P1.1 password login, lockout per number+network, IPv6 /64, parallel guesses                             | DONE   | earlier | auth.test.ts (lock*, IPv6, parallel)                                                                |
| P1.2 recovery code + staff reset code (once, 30 min, races, per-network limits)                         | DONE   | earlier | auth.test.ts, users-admin.test.ts                                                                   |
| P1.3 token rotation, reuse detection, logout/logout-all, admin≠app token                                | DONE   | earlier | auth.test.ts, admin-auth.test.ts                                                                    |
| P1.4 JWT tampering: alg none, foreign key, issuer, expiry, edited payload                               | DONE   | earlier | auth-attacks.test.ts (TH-05)                                                                        |
| P1.5 account-type mismatch + no account discovery + timing                                              | DONE   | earlier | auth-attacks.test.ts, account-type.test.ts                                                          |
| P1.6 staff TOTP (setup, replay, brute force 429), lock, idle expiry                                     | DONE   | earlier | admin-auth.test.ts, auth-attacks.test.ts                                                            |
| P1.7 gaps: access-token expiry window, refresh after password change/ban, staff token after role change | DONE   | —       | ban/password change revoke access tokens (users-admin:182, auth:368); no staff role-change endpoint |
| P2.1 endpoint × role sweep (anonymous, buyer, shop, rider, staff on app routes)                         | DONE   | earlier | role-isolation.test.ts discovers every route                                                        |
| P2.2 anonymous caller on every non-public route = 401 (generated from routes)                           | DONE   | 0e22788 | authz-matrix.test.ts: no/garbage token on every guarded route = 401                                 |
| P2.3 staff permission matrix: every admin route × every role vs ROLE table (05 §3)                      | DONE   | 0e22788 | authz-matrix.test.ts: every admin route x 5 roles matches ROLE_PERMISSIONS; no 5xx                  |
| P2.4 district-limited staff: every admin id route with another district's id = 404, lists empty         | TODO   |         |                                                                                                     |
| P3.1 ledger balanced/append-only/idempotent, bills, handover, reconciliation                            | DONE   | earlier | money.test.ts, integrity-races.test.ts                                                              |
| P3.2 race: last item bought by two buyers at once (stock never negative, one wins)                      | TODO   |         |                                                                                                     |
| P3.3 race: two shops/buyers double-submit, offer accept by many riders, bill pay double submit          | TODO   |         | partly in orders/delivery tests                                                                     |
| P3.4 ledger property test: random postings keep every invariant (fast-check)                            | TODO   |         |                                                                                                     |
| P3.5 events/outbox written inside the same transaction as status changes                                | TODO   |         |                                                                                                     |
| P4.1 migrate an empty database from zero (throwaway DB) + drift check vs schema                         | TODO   |         |                                                                                                     |
| P4.2 grants/triggers/constraints present after migrate                                                  | TODO   |         |                                                                                                     |
| P4.3 EXPLAIN hot queries (browse, orders board, dispatch, bills)                                        | TODO   |         |                                                                                                     |
| P4.4 seed twice on a throwaway DB = idempotent                                                          | TODO   |         |                                                                                                     |
| P4.5 backup + restore drill (pg_dump/pg_restore to throwaway DB, row counts match)                      | TODO   |         |                                                                                                     |
| P5.1 SQL injection in search/browse/raw queries                                                         | TODO   |         |                                                                                                     |
| P5.2 mass assignment (extra fields refused on every write body)                                         | TODO   |         |                                                                                                     |
| P5.3 headers, CORS, error leaks (no stack, no SQL text)                                                 | TODO   |         |                                                                                                     |
| P5.4 Socket.IO: no token, bad token, joining other rooms                                                | TODO   |         |                                                                                                     |
| P5.5 signed URL expiry + private bucket                                                                 | TODO   |         |                                                                                                     |
| P5.6 PII in logs: run suite with log capture, grep phones/CNIC/tokens                                   | TODO   |         |                                                                                                     |
| P5.7 OWASP ZAP API scan against local API, triage                                                       | TODO   |         |                                                                                                     |
| P6.1 flow failure paths: reject, timeout auto-cancel, no rider, buyer not available, return             | TODO   |         | check coverage in orders/delivery tests                                                             |
| P6.2 holiday + auto-accept + second ring                                                                | DONE   | earlier | shop-holiday, auto-accept, notifications tests                                                      |
| P7.1 i18n key parity ur/en (mobile, admin)                                                              | TODO   |         |                                                                                                     |
| P7.2 mobile/admin unit suites green                                                                     | TODO   |         |                                                                                                     |
| P7.3 docs/testing/phone-checks.md (manual script per role)                                              | TODO   |         |                                                                                                     |
| P8.1 k6 browse 100 rps locally                                                                          | TODO   |         |                                                                                                     |
| P8.2 k6 orders (50 concurrent) + rider pings                                                            | TODO   |         |                                                                                                     |
| P9.1 pnpm check, format:check, audit --prod, Trivy, final report                                        | TODO   |         |                                                                                                     |

## FINDINGS

| id   | severity  | task | file:line                                                                                                                                         | status      |
| ---- | --------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| F-01 | LOW (doc) | P2.3 | apps/api/src/admin/permissions.ts:38 FINANCE has orders.view (since 1.5); 05 §3 table lacks it and the OPS audit.view row                         | NEEDS-OWNER |
| F-02 | MEDIUM    | P2.4 | apps/api/src/money/money.module.ts:537 staff cash-handover ignored the staff member's districts (cross-district write to rider cash)              | FIXED       |
| F-03 | MEDIUM    | P2.4 | apps/api/src/money/reviews-tickets.service.ts:502 staff review hide ignored the staff member's districts (changes another district's shop rating) | FIXED       |

## Coverage map (API module → tests, 2026-12-15)

| module        | tests                                                                                      | gaps to check                                  |
| ------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| auth          | auth (33), auth-attacks (5), account-type, phone-verification, account-deletion, client-ip | expiry edges                                   |
| users-admin   | users-admin (5)                                                                            | permission matrix, district                    |
| shops         | shops (18), shop-holiday (5), auto-accept (10)                                             | —                                              |
| catalog       | catalog (21) incl. prompt injection + allow-list                                           | —                                              |
| products      | products (12)                                                                              | staff district scope                           |
| browse        | browse (10), shop-again (4)                                                                | SQLi in search, EXPLAIN                        |
| orders        | orders (15), integrity-races (3)                                                           | last-item race, district scope                 |
| delivery      | delivery (25)                                                                              | district scope on staff routes                 |
| money         | money (28), money-trail (4)                                                                | property test, district scope on bills/tickets |
| chat          | chat (5)                                                                                   | district scope on staff chat                   |
| notifications | notifications (12)                                                                         | —                                              |
| files         | files (10)                                                                                 | signed URL expiry                              |
| geo           | geo (11)                                                                                   | —                                              |
| kpi           | kpi (6)                                                                                    | —                                              |
| realtime      | notifications (socket parts)                                                               | room join by other user                        |
| admin         | admin-auth (13), role-isolation sweep                                                      | staff role matrix sweep                        |
