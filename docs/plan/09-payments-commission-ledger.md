# 09 — Payments, Commission & Ledger

Goal: know, to the paisa, **who owes whom** for every order, so commission is
collected and riders/shops are paid correctly — even though almost everything is cash.

## 1. Revenue model (defaults, editable in admin)

| Stream           | Default                                                                                | Paid by                             |
| ---------------- | -------------------------------------------------------------------------------------- | ----------------------------------- |
| Sales commission | 5 % of item subtotal (per-category and per-shop overrides; min/max per order optional) | Shop (deducted from payout)         |
| Delivery cut     | 15 % of delivery fee                                                                   | Rider (deducted from rider earning) |
| Service fee      | 0 PKR at launch (switch exists)                                                        | Buyer                               |
| Later            | Featured listings, shop subscription plans                                             | Shop                                |

Commission is **snapshotted per order item** at order time (`commission_bps`, `commission_paisa`).
Changing rules never changes past orders.

Rule resolution order (first match wins): SHOP override → CATEGORY (nearest ancestor with a rate) →
DISTRICT → GLOBAL. Rounding: per line, `line_total × bps / 10000` **rounded half-up** to whole paisa
(0.5 paisa and above rounds up); a rule's optional min/max clamps apply per line, and commission never
exceeds the line total. Implemented and tested in `packages/shared/src/money/commission.ts`.

## 2. Money flow (R1) — owner's model, D-074

> **Current model (M5):** QareebGo never holds order money. The buyer pays the **shop** (cash,
> Easypaisa, JazzCash — as they agree). On rider jobs the **shop pays the rider's fee in cash at
> pickup**; if the shop asked the rider to collect cash from the buyer, the rider brings it back to
> the shop and the shop confirms it in the app. Every Monday each shop gets a **bill** for
> QareebGo's commission (+ the delivery cut on rider jobs) and pays it by Easypaisa/JazzCash; staff
> confirm the payment. The ledger only tracks what shops owe QareebGo:
>
> | Event                                   | Debit                     | Credit                                       |
> | --------------------------------------- | ------------------------- | -------------------------------------------- |
> | Order delivered (`delivered:{orderId}`) | `SHOP:{id}:PAYABLE` C + P | `COMMISSION_REVENUE` C, `DELIVERY_REVENUE` P |
> | Shop pays a bill (`SHOP_PAYMENT`)       | `PLATFORM:CASH` A         | `SHOP:{id}:PAYABLE` A                        |
> | Credit / waived bill (`ADJUSTMENT`)     | `COMMISSION_REVENUE` X    | `SHOP:{id}:PAYABLE` X                        |
>
> A positive shop balance = the shop owes. The design below (platform collects via riders,
> deposits, payouts) is kept for reference and for online payments in R2.

### 2a. Original plan (platform collects — not used in R1)

```mermaid
flowchart LR
    B[Buyer] -- cash: goods + delivery fee --> R[Rider]
    R -- deposits cash minus own earning<br/>JazzCash / Easypaisa / bank / office --> P[QareebGo account]
    P -- weekly payout: goods − commission --> S[Shop]
    R -. keeps delivery fee − platform cut .-> R
```

Why the platform collects (rather than the rider paying the shop at pickup): riders don't need
cash float, shops get one clean weekly payout, and commission is collected automatically.
Risk = riders holding cash → controlled by **cash limits**, trust tiers and daily deposit reminders.

`SHOP_DELIVERY` orders: the shop collects cash itself, so the shop **owes** commission; it's
netted against the shop's next payout, or the shop deposits it when its balance is negative
for > 14 days (listing paused after 30 days).

> ⚠️ Regulatory check before launch: holding and paying out merchant funds may fall under
> State Bank of Pakistan payment rules. Confirm with an accountant/lawyer; a compliant
> alternative is using a licensed payment aggregator's collection/disbursement account. The
> ledger design does not change either way. (Open question Q-05.)

## 3. Double-entry ledger

Every money event = one `ledger_transactions` row with ≥ 2 `ledger_entries` whose debits equal
credits (DB-enforced). Balances are derived, never edited.

### Accounts

| Code                          | Type                                       | Meaning                                                       |
| ----------------------------- | ------------------------------------------ | ------------------------------------------------------------- |
| `PLATFORM:CASH`               | asset                                      | Money in QareebGo's bank/wallet accounts                      |
| `PLATFORM:COMMISSION_REVENUE` | revenue                                    | Sales commission earned                                       |
| `PLATFORM:DELIVERY_REVENUE`   | revenue                                    | Delivery cut earned                                           |
| `PLATFORM:ORDER_CLEARING`     | liability (transient, nets to 0 per order) |                                                               |
| `RIDER:{id}:CASH_CUSTODY`     | asset                                      | Cash the rider holds that belongs to the platform             |
| `RIDER:{id}:EARNINGS`         | liability                                  | What the platform owes the rider                              |
| `SHOP:{id}:PAYABLE`           | liability                                  | What the platform owes the shop (can go negative = shop owes) |
| `PLATFORM:REFUNDS_EXPENSE`    | expense                                    | Goodwill refunds                                              |

### Postings (T = total, G = items subtotal, D = delivery fee, C = commission, P = platform cut of D)

**1. Order delivered, COD, platform rider** (`ORDER_DELIVERED`, idempotency key = order id)

| Account                     | Debit | Credit |
| --------------------------- | ----: | -----: |
| RIDER:CASH_CUSTODY          |     T |        |
| PLATFORM:ORDER_CLEARING     |       |      T |
| PLATFORM:ORDER_CLEARING     |     T |        |
| SHOP:PAYABLE                |       |  G − C |
| PLATFORM:COMMISSION_REVENUE |       |      C |
| RIDER:EARNINGS              |       |  D − P |
| PLATFORM:DELIVERY_REVENUE   |       |      P |

**2. Rider deposits cash, keeping their earnings (netting)** — rider deposits X = custody − earnings:

| Account            |               Debit | Credit |
| ------------------ | ------------------: | -----: |
| PLATFORM:CASH      |                   X |        |
| RIDER:EARNINGS     | E (earnings netted) |        |
| RIDER:CASH_CUSTODY |                     |  X + E |

(Posted only when finance marks the `cash_deposits` row `VERIFIED` against the bank/wallet statement.)

**3. Weekly shop payout** (`PAYOUT`) — amount paid A:

| Account       | Debit | Credit |
| ------------- | ----: | -----: |
| SHOP:PAYABLE  |     A |        |
| PLATFORM:CASH |       |      A |

**4. Shop-delivered order** — Dr `SHOP:PAYABLE` C / Cr `PLATFORM:COMMISSION_REVENUE` C (shop now owes commission).

**5. Refund / adjustment** — explicit transaction kinds, each requiring a ticket or admin reason; amounts above a threshold need a second FINANCE approver.

### Invariants checked by a nightly reconciliation job

1. Σ debits = Σ credits globally and per transaction.
2. `PLATFORM:ORDER_CLEARING` balance = 0.
3. Every `DELIVERED` COD order has exactly one `ORDER_DELIVERED` transaction (and vice versa).
4. `rider_profiles.cash_in_hand_paisa` = balance(CASH_CUSTODY) − balance(EARNINGS) (denormalised value fixed if drifted, alert raised).
5. Commission revenue for period = Σ `orders.commission_paisa` of delivered orders in period.
   Failures → alert to FINANCE + SUPER_ADMIN; report visible in admin panel.

## 4. Rider cash handling

- Rider app shows: **Cash in hand**, **Your earnings**, **To deposit** = in hand − earnings, and limit bar.
- Reaching 80 % of limit → warning; ≥ 100 % → cannot go online / accept until a deposit is verified.
- Deposit methods: JazzCash/Easypaisa to the company wallet (reference no. + screenshot), bank transfer, or cash at the district office (receipt number). Finance verifies against statements.
- Daily 8 pm reminder if "to deposit" > 0; ops alert if not deposited for 48 h.
- When earnings > custody (rider is owed money), weekly payout to rider's wallet.

## 5. Payouts

- Weekly cycle (Monday, covering previous Mon–Sun, `Asia/Karachi`), generated as `DRAFT`.
- Shop payout = `SHOP:PAYABLE` balance for **completed** orders only (24 h dispute window passed) minus open-dispute holds.
- FINANCE reviews, approves (two-person rule above a threshold), pays via JazzCash/Easypaisa/bank (manual in R1, disbursement API in R2), enters the external reference → `PAID` → ledger posting.
- Shops and riders get a statement (in-app + PDF) listing each order, commission and fee.

## 6. Online payments (R2)

JazzCash & Easypaisa (mobile wallets) via `PaymentProvider`:

1. `POST /orders` with `paymentMethod: JAZZCASH` → order `PLACED` with `payment_status=PENDING` → provider checkout.
2. Webhook/callback verified by signature + server-to-server status inquiry → `PAID_ONLINE`.
3. Shop is notified only after payment is confirmed. Unpaid after 15 min → auto-cancel.
4. Ledger: Dr `PLATFORM:CASH` (or `PROVIDER:RECEIVABLE` until settlement) / Cr `ORDER_CLEARING`; rider collects nothing.
5. Refunds via provider API, posted as `REFUND`.

## 7. Reports (admin → Finance)

- Commission by day/week/month, by district, category, shop.
- Delivery revenue by vehicle class, rider earnings.
- Outstanding: riders' cash custody (sorted, with age), shops with negative balance.
- Payout batches and statuses. Export CSV.
- **Transactions (D-100):** every ledger transaction, newest first, with its debit/credit lines in plain words
  (QareebGo commission, delivery share, Shop: name), the order it belongs to, the staff member who made it, and
  what QareebGo earned from it. Filters: dates (Pakistan days), type, shop. Totals for the filter: net commission
  (after credits), delivery share, paid by shops. CSV export (one row per line). Finance staff only, district-scoped.
- **Per-order money (D-100):** the admin order page shows each item's commission rate and amount (snapshot taken at
  order time), what QareebGo earns, the ledger postings (charge at delivery, complaint credits) and the weekly bill the
  charge landed on.
