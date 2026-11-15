# @qareebgo/shared

The business rules that the API, the Android app and the staff admin panel must all agree on.
Written once, tested once (roadmap task 0.5).

| Module                    | What it does                                                                                             | Plan      |
| ------------------------- | -------------------------------------------------------------------------------------------------------- | --------- |
| `enums.ts`                | Every fixed list (order status, vehicle class, size class, roles …) as tuple + Zod schema + type         | 04        |
| `money/paisa.ts`          | Money as whole paisa: `toPaisa`, `formatPKR` ("Rs 1,250.50"), `applyBps` (round half-up), `roundToRupee` | 04 §1, 09 |
| `money/commission.ts`     | Which commission rule applies (shop → category → district → global) and per-line commission              | 09 §1     |
| `pricing/delivery-fee.ts` | Delivery fee, night surcharge, platform cut, rider earning; default fee table                            | 08 §4     |
| `pricing/vehicle.ts`      | Which vehicle a parcel needs (bike / loader rickshaw / pickup)                                           | 07 §1     |
| `geo/haversine.ts`        | Straight-line distance in metres                                                                         | 08 §4     |
| `state-machines/*`        | Allowed order and delivery status changes and who may make them                                          | 08 §1–2   |
| `text/normalise.ts`       | Urdu/Roman-Urdu normalisation for search, quantity extraction                                            | 07 §2.1   |
| `text/identity.ts`        | Pakistani mobile numbers (+92), CNIC format and masking                                                  | 05        |
| `schemas/common.ts`       | Reusable Zod schemas (phone, CNIC, paisa, pagination, error body)                                        | 06 §1     |
| `i18n`                    | Urdu/English basics: RTL, fallback, `{{placeholder}}` filling                                            | 10 §1     |

```bash
pnpm --filter @qareebgo/shared test        # 119 tests + coverage (must stay ≥ 90 %)
pnpm --filter @qareebgo/shared build       # dist/ as ESM (apps) + CommonJS (API)
```

Examples:

```ts
import {
	formatPKR,
	toPaisa,
	orderMachine,
	deliveryFee,
	DEFAULT_DELIVERY_FEE_RULES,
} from '@qareebgo/shared';

formatPKR(toPaisa('1,250.50')); // "Rs 1,250.50"
orderMachine.next('PLACED', 'SHOP'); // ['CONFIRMED', 'REJECTED'] → the buttons the shop sees
orderMachine.assert('PLACED', 'DELIVERED', 'ADMIN'); // throws INVALID_STATE_TRANSITION
```

Rules: money is never a float; no I/O (no database, network or file access) in this package — pure
functions only, so it runs identically on the server and on a phone.
