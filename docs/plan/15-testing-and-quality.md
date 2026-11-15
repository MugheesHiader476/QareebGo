# 15 — Testing & Quality

## 1. Test pyramid

| Level                 | Tool                                                                               | What                                                                                                                      | Where                                          |
| --------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Unit                  | Vitest                                                                             | pure logic: money/commission math, fee calculator, state machines, text normalisation, category scorer, permission matrix | `packages/shared`, `apps/api/src/**/*.spec.ts` |
| Integration           | Vitest + Supertest + Testcontainers (PostGIS, Redis)                               | each endpoint: happy path, validation, auth, **cross-tenant 404**, state conflicts, idempotency                           | `apps/api/test/`                               |
| Concurrency           | integration                                                                        | 20 riders accept the same delivery in parallel → exactly 1 wins; double order submit with same key → 1 order; stock race  | `apps/api/test/concurrency/`                   |
| Ledger property tests | fast-check                                                                         | random order sequences → invariants of [09](09-payments-commission-ledger.md) §3 always hold                              | `apps/api/test/ledger/`                        |
| Contract              | OpenAPI diff in CI                                                                 | no accidental breaking changes                                                                                            | CI                                             |
| Mobile component      | Jest + RNTL                                                                        | screens render in `ur` & `en`, RTL layout, form validation                                                                | `apps/mobile/**/__tests__`                     |
| Mobile E2E            | Maestro                                                                            | buyer order flow, shop accept → request rider, rider accept → deliver, onboarding wizards                                 | `apps/mobile/.maestro/`                        |
| Admin E2E             | Playwright                                                                         | login + TOTP, approve shop, verify deposit, generate payout                                                               | `apps/admin/e2e/`                              |
| Load                  | k6                                                                                 | browse mix 100 rps, 50 concurrent orders, 300 riders pinging, 3k sockets                                                  | `infra/k6/`                                    |
| Security              | ZAP baseline on staging, `pnpm audit`, CodeQL, manual IDOR checklist before launch | CI + pre-launch                                                                                                           |

Coverage target: 90 % lines for `packages/shared` and `ledger`, `orders`, `delivery` modules; 70 % elsewhere.

## 2. Definition of Done (every roadmap task)

1. Code follows the plan docs; deviations recorded in [17](17-decisions-log.md).
2. `pnpm turbo lint typecheck test` passes with zero warnings.
3. New endpoints: Zod schema in `packages/shared`, OpenAPI regenerated, api-client regenerated, integration tests including auth & ownership.
4. New UI: both languages, RTL checked, 360 dp width checked, loading/empty/error states.
5. Migrations are backward compatible (expand/contract).
6. No secrets, no PII in logs.
7. Roadmap checkbox ticked.

## 3. Field testing (before public launch)

- Pilot with 10 shops, 5 riders, 50 friendly buyers in one town for 2 weeks on **real low-end phones** and local networks.
- Usability sessions: watch 5 shopkeepers add a product unaided (target < 60 s), 5 buyers place an order unaided.
- Measure: OTP delivery rate per operator, push delivery on different phone brands (battery optimisation!), time-to-rider, GPS accuracy in the area.
