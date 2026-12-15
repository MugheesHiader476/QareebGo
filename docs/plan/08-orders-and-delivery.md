# 08 — Orders, Dispatch, Tracking & Parcel Security

State machines live in `packages/shared/src/state-machines/` as plain transition
tables used by the API (enforcement) and the apps (which buttons to show).
Every transition writes `order_events` and an outbox event in the same transaction.
Illegal transitions → `409 INVALID_STATE_TRANSITION`.

## 1. Order state machine

```mermaid
stateDiagram-v2
    [*] --> PLACED
    PLACED --> CONFIRMED: shop accepts
    PLACED --> REJECTED: shop rejects
    PLACED --> CANCELLED: buyer cancels / auto-timeout (shop silent)
    CONFIRMED --> READY_FOR_PICKUP: shop marks packed
    CONFIRMED --> CANCELLED: buyer (before packed) / shop with reason
    READY_FOR_PICKUP --> OUT_FOR_DELIVERY: rider picked up (pickup code) / shop self-delivery started
    READY_FOR_PICKUP --> CANCELLED: admin only
    OUT_FOR_DELIVERY --> DELIVERED: buyer OTP verified
    OUT_FOR_DELIVERY --> DELIVERY_FAILED: buyer unreachable / refused
    DELIVERY_FAILED --> RETURNED: shop confirms return code
    DELIVERED --> COMPLETED: after 24 h with no open ticket
    DELIVERED --> DISPUTED: ticket opened
    DISPUTED --> COMPLETED: resolved
    REJECTED --> [*]
    CANCELLED --> [*]
    RETURNED --> [*]
    COMPLETED --> [*]
```

Timers (BullMQ delayed jobs, values in `app_settings`):

| Timer                         | Default                                                                       | Action                                                                            |
| ----------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Shop must respond to `PLACED` | 5 min (reminder push at 2 min; second ring + staff alert if not seen in 60 s) | auto-`CANCELLED` (reason `SHOP_TIMEOUT`), counts against shop's acceptance rate   |
| `CONFIRMED` → packed          | prepMinutes + 30 min                                                          | alert shop, then ops                                                              |
| Dispatch searching            | 15 min total                                                                  | `NO_RIDER_FOUND` → shop chooses retry/bump/self-deliver/cancel                    |
| Rider at pickup → picked up   | 20 min                                                                        | ops alert                                                                         |
| Out for delivery              | distance-based ETA × 2                                                        | ops alert ("stuck order")                                                         |
| Waiting at drop               | 10 min after `arrived-drop` with ≥ 2 logged call attempts                     | rider may mark `DELIVERY_FAILED`                                                  |
| `DELIVERED` → `COMPLETED`     | 24 h                                                                          | ledger finalisation already happened at DELIVERED; this closes the dispute window |

Cancellation & stock: on `REJECTED`/`CANCELLED` before pickup, tracked stock is restored.

## 2. Delivery (job) state machine

```mermaid
stateDiagram-v2
    [*] --> SEARCHING: shop requests rider
    SEARCHING --> ASSIGNED: a rider accepts
    SEARCHING --> NO_RIDER_FOUND: all waves exhausted
    NO_RIDER_FOUND --> SEARCHING: shop retries (maybe with bump)
    NO_RIDER_FOUND --> CANCELLED: shop gives up (cancel or deliver itself)
    ASSIGNED --> SEARCHING: rider cancels before pickup (penalty) / admin unassigns
    ASSIGNED --> AT_PICKUP: rider arrived
    AT_PICKUP --> PICKED_UP: pickup code + parcel photo
    PICKED_UP --> AT_DROP: rider arrived
    AT_DROP --> DELIVERED: buyer OTP + photo + cash
    AT_DROP --> FAILED: unreachable / refused
    PICKED_UP --> FAILED: incident (accident, damage)
    FAILED --> RETURNING
    RETURNING --> RETURNED: shop return code
    SEARCHING --> CANCELLED
    ASSIGNED --> CANCELLED
    CANCELLED --> SEARCHING: shop asks for a rider again (same row, D-116)
```

Every delivery status change also writes a permanent `delivery_events` row (D-116).

`SHOP_DELIVERY` fulfilment skips SEARCHING/ASSIGNED; the shop owner acts as the courier
in their app (same OTP handover, so COD and commission are still recorded).

## 3. Dispatch algorithm (rider matching)

The user's requirement: _the shop sends the request with parcel details; riders can pick or ignore._
Implemented as **broadcast waves, first-accept-wins**.

```
on delivery.requested(d):
  requiredVehicle = max(vehicleFor(d.sizeClass, d.estWeightKg), shopChoice)
  radii = [3 km, 6 km, 10 km, district]          # app_settings
  for wave, radius in enumerate(radii):
      candidates = riders where
          availability = ONLINE
          and status = ACTIVE
          and vehicle_class >= requiredVehicle       # PICKUP can take BIKE jobs (opt-in setting)
          and within radius of pickup (Redis GEOSEARCH, then SQL check)
          and max_parcel_value >= d.declaredValue      # trust tier
          and cash_in_hand + d.cashToCollect <= cash_limit
          and active jobs < maxConcurrentJobs (1 in R1)
          and rider.user_id != shop.owner_user_id
          and rider not declined/expired this delivery already
      rank by: distance (60 %), rating (20 %), fairness = time since last job (20 %)
      send offers to top N (5 in wave 0, 10 later) via socket + high-priority push
      wait offerTTL (45 s) or until accepted
      if accepted: stop
  if nobody: delivery → NO_RIDER_FOUND, notify shop (+ ops if repeated)
```

**Accept is atomic** (no double assignment):

```sql
UPDATE deliveries SET status='ASSIGNED', rider_id=$rider, assigned_at=now()
WHERE id=$id AND status='SEARCHING'
RETURNING id;
-- 0 rows → 409 OFFER_TAKEN
```

plus `UPDATE rider_profiles SET availability='ON_JOB' WHERE id=$rider AND availability='ONLINE'`
in the same transaction. Other open offers get `LOST` and `delivery.offer.revoked`.

Ignoring is free for the rider. A decline-rate metric is shown to admins only (to spot riders
who stay online but never work). Accept-then-cancel _does_ count against the rider (penalty strikes).

Manual override: OPS admin can assign any eligible rider from the panel.

## 4. Delivery fee

```
distanceKm = haversine(pickup, drop) × roadFactor(district)       # R2: OSRM route distance
rule = delivery_fee_rules[district][requiredVehicle]
fee  = max(rule.min, rule.base + max(0, distanceKm − rule.freeKm) × rule.perKm)
fee += nightSurcharge if 21:00–07:00
riderFee = fee − platformCut(fee × rule.platformCutBps) + bump
```

Example defaults (to be tuned locally — see decisions log): BIKE base 80 PKR + 20/km,
RICKSHAW base 250 + 40/km, PICKUP base 800 + 80/km; platform cut 15 %.
Quote at checkout uses the same function (`packages/shared/src/pricing/delivery-fee.ts`) so the
buyer sees the exact fee before ordering. If the shop upgrades the vehicle, the **shop** pays the
difference (deducted from shop payable) — buyer's price never changes after ordering.

## 5. Live tracking

- Rider app sends location only while `ONLINE` (every 30 s, to find nearby jobs) and every 10 s
  during an active job (batched upload every 15–30 s to save battery/data).
- Android: during an active job a **foreground service** with a persistent notification
  ("QareebGo delivery in progress") keeps updates flowing with the screen off. Prefer
  "while-in-use" location with the foreground service; if background location permission
  turns out to be required, complete Play Console's location declaration (with video) and
  show the in-app prominent disclosure before asking.
- Server: latest position → Redis `GEOADD riders:{district}`, + `HSET rider:{id}:loc` (TTL 2 min);
  1 in 3 points inserted into `location_pings`; `rider.location` socket event to the order room throttled to 1 / 5 s.
- Buyer UI: status timeline always; map with rider marker only when `PICKED_UP` (saves data).
- Stale location (> 2 min) shows "last seen X min ago"; rider offline > 5 min during a job → ops alert.

## 6. Parcel security

| Risk                                     | Control                                                                                                                                                                    |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fake / unknown rider                     | Admin KYC (CNIC, selfie, licence, vehicle), trust tiers, guarantor for TRUSTED                                                                                             |
| Wrong person collects parcel at shop     | **Pickup code**: 4-digit code shown in the shop app for that order; rider enters it (or scans QR). Shop app also shows rider photo & vehicle number to match               |
| Parcel swapped/opened                    | Shop seals parcel and writes order no. on it; **pickup photo** by rider; declared value; fragile flag                                                                      |
| Rider claims delivery without delivering | **Delivery OTP**: 4-digit code known only to buyer (app + push); hashed in DB; 5 attempts then locked → ops call. Delivery photo + GPS within 200 m of drop point required |
| Buyer claims non-delivery                | OTP proof + photo + GPS trail shown in dispute                                                                                                                             |
| Rider runs with high-value goods or cash | Max parcel value and cash limit by tier; can't take new jobs over cash limit; CNIC & guarantor on file; GPS trail; ban list by CNIC hash                                   |
| Buyer not available / refuses            | Wait timer, logged calls, return-to-shop with **return code** from shop; repeat no-shows lose COD privilege                                                                |
| Damage in transit                        | Rider reports incident with photo → ticket; liability rules in rider T&Cs; R2 optional insurance                                                                           |
| Shop gives wrong/missing items           | Buyer ticket with photo within 24 h; shop payable adjusted                                                                                                                 |
| Off-platform deals (bypass commission)   | Low commission, value from riders/buyers, rating & visibility only for on-app orders; phone shown only during active orders                                                |

Codes are generated with a CSPRNG, stored as `HMAC(code, row salt)`, compared in constant time, and
never logged. The buyer app shows the delivery OTP only after `PICKED_UP` to reduce early sharing.

## 7. Disputes (tickets)

Buyer/shop/rider can open a ticket from the order (category + description + photo). SUPPORT/OPS
resolve with one of: no action, partial/full refund to buyer (R1: cash refund arranged by ops,
recorded as ledger `REFUND` against shop and/or rider), rider penalty, shop warning, ban.
Every resolution is audit-logged and posted to the ledger if money moves.
