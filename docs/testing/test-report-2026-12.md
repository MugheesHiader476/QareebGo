# Test report — pilot gate (2026-12-15)

Plan and per-task notes: [`test-plan-2026-12.md`](test-plan-2026-12.md). Manual phone script:
[`phone-checks.md`](phone-checks.md). Everything ran on the TEST database, throwaway databases (`qareebgo_scan`,
restore drill) and the local Docker stack. Nothing was pushed; production, staging and the dev database were not touched.

**Verdict: GO for the Jhang pilot on the server side**, once the owner finishes the items under
"Needs the owner" (accounts + the phone checks). No open bug is HIGH or MEDIUM.

## Numbers

| check                                                               | result                                                                                                                                                                                           |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm check` (lint, types, tests, build)                            | green at the end of every phase; final: 29/29 tasks, API 43 files / 336 tests (was 38 / 324), mobile 9 / 30, api-client 106, category-seed 13                                                    |
| `pnpm format:check`                                                 | clean                                                                                                                                                                                            |
| `pnpm audit --prod`                                                 | no known vulnerabilities                                                                                                                                                                         |
| Trivy 0.58.1 (DB 2026-12-15), images rebuilt from HEAD              | 0 fixable HIGH/CRITICAL in api, admin, web, backup; api/admin/web keep 1 CRITICAL + 8 HIGH Debian 12 base packages that have no fix (T-09)                                                       |
| OWASP ZAP API scan (232 URLs, signed-in buyer)                      | 0 FAIL, 117 PASS; only warning CORP same-site (accepted in review-2026-11)                                                                                                                       |
| k6 browse, 100 req/s × 2 min, 200 shops / 20k products / 50k orders | p95 109 ms, 0 errors                                                                                                                                                                             |
| k6 orders, 50 buyers × 4 orders, no think time                      | spread over shops: order p95 682 ms, quote p95 250 ms, 0 errors; all on one shop: order p95 806 ms (T-08)                                                                                        |
| k6 rider pings, 300 riders, ~30 req/s × 2 min                       | p95 45 ms, 0 errors                                                                                                                                                                              |
| k6 live sockets, 3,000 `/rt` connections                            | opened over 30 s: join p95 29 ms, 2,995 joined (5 never joined), 0 refused; all at the same instant: join p95 3.5 s from k6 in Docker, 1.74 s from the host (3,000/3,000 joined in 1.9 s) (T-10) |
| Worst hot query (EXPLAIN on 50k orders)                             | 27 ms (product text search); no new index needed                                                                                                                                                 |
| Restore drill (pg_dump → pg_restore)                                | every table count equal, triggers and append-only rules intact                                                                                                                                   |

## Per phase

| phase             | tasks | result                                                                                                                                                                                | fixed                                          | needs owner / blocked                               |
| ----------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------- |
| P1 Auth           | 7     | all passed (password lockout, recovery/reset codes, token rotation and reuse, JWT tampering, staff TOTP, revocation on ban/password change)                                           | —                                              | —                                                   |
| P2 Authorization  | 4     | new generated matrices: every guarded route refuses no/bad token (401); every staff route × 5 roles matches the permission table; district-limited staff swept over every staff route | T-02 `185d63a`, T-03 `2c74771`, T-05 `d7afcf2` | T-01, T-04 NEEDS-OWNER                              |
| P3 Money          | 5     | seeded random flows keep the ledger balanced to the paisa (mutation-checked); races: double "I paid", shop + staff cash confirm, accept vs 5-minute timer, 20 riders on one offer     | —                                              | —                                                   |
| P4 Database       | 6     | migrate from zero with no drift, 7/7 triggers, 31 checks, seed idempotent ×3, EXPLAIN at volume, restore drill                                                                        | —                                              | T-06 BLOCKED-OWNER                                  |
| P5 API pentest    | 7     | no SQL injection, strict bodies (no mass assignment), headers/CORS/errors clean, sockets scoped, signed links expire, no PII in logs, ZAP clean, LLM suggester reviewed               | T-07 `3b42e95`                                 | —                                                   |
| P6 E2E flows      | 2     | all failure paths covered (reject, auto-cancel, no rider, buyer not available, return, drop strike); new: 24-h completion, complaint guard, timer rebuild                             | —                                              | —                                                   |
| P7 Mobile + admin | 4     | Urdu/English key parity; mobile suites green; admin panel driven in a browser against 50k orders (login + 2-step, Pilot numbers, Transactions)                                        | —                                              | phone checks BLOCKED-OWNER                          |
| P8 Performance    | 3     | targets met for normal traffic; missed only in worst-case bursts (all orders on one shop, 3,000 sockets at the same instant: T-08, T-10)                                              | —                                              | T-08, T-10 noted; P8.3 staging re-run BLOCKED-OWNER |
| P9 Release gate   | 2     | all gates green; audit-2026-12 closed (below)                                                                                                                                         | —                                              | T-09 noted                                          |

## Findings

| id   | severity     | what                                                                                                                                   | status           |
| ---- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| T-05 | HIGH         | `?districtId=` widened a district-limited staff member's view of orders, riders, bills and the finance report                          | FIXED `d7afcf2`  |
| T-02 | MEDIUM       | staff cash handover reached another district's deliveries                                                                              | FIXED `185d63a`  |
| T-03 | MEDIUM       | staff could hide reviews in another district                                                                                           | FIXED `2c74771`  |
| T-07 | LOW          | a NUL character in any text answered 500 (also unauthenticated search)                                                                 | FIXED `3b42e95`  |
| T-01 | LOW (doc)    | FINANCE has `orders.view` in code; the role table in plan 05 §3 lacks it and the OPS `audit.view` row                                  | RESOLVED (D-108) |
| T-04 | LOW (design) | user ban / reset-code routes are not district-scoped (accounts have no district)                                                       | RESOLVED (D-108) |
| T-06 | LOW (infra)  | app connects as table owner; needs a separate migrate role and app role on the managed DB                                              | BLOCKED-OWNER    |
| T-08 | INFO         | one API process: 50 orders at once on one shop = p95 806 ms; production runs two API containers behind `api-lb`                        | noted            |
| T-09 | INFO         | Debian base packages with no upstream fix; rebuild images every release                                                                | noted            |
| T-10 | INFO         | 3,000 sockets at the same instant take ~2 s to join on one API process (k6 in Docker 3.5 s); 5 of 3,000 never joined in the ramped run | noted            |

Every fix has its regression test (`district-scope.test.ts`, `money.test.ts`, `input-hygiene.test.ts`).

## Audit 2026-12 status

F-01–F-06 and F-08–F-10: fixed and verified. F-11, R-01 and O-01: closed by D-093. F-07 (images): resolved.
Images rebuilt from HEAD have no fixable HIGH/CRITICAL issue. What remains is T-09.

## Needs the owner

1. **Decide** T-01 (update the role table or remove FINANCE `orders.view`) and T-04 (should user ban/reset be district-limited?).
2. **Accounts** (launch checklist): VPS, domain, Cloudflare, managed DB/Redis, R2, Play Console. With the managed DB,
   create separate migrate and app roles (T-06).
3. **Phone checks**: build the new dev build and run [`phone-checks.md`](phone-checks.md) on at least two phone
   makers (pushes, ringing with the screen off, GPS foreground service, camera, Urdu screens).
4. Re-run `infra/k6/*.js` against staging once it exists (same scripts, `API=` pointing at staging).

## New test assets

`authz-matrix.test.ts`, `district-scope.test.ts`, `money-invariants.test.ts`, `input-hygiene.test.ts`,
`order-timers.test.ts`, `helpers/routes.ts`, `helpers/flows.ts`, `infra/k6/orders.js`, `riders.js`, `sockets.js`.
