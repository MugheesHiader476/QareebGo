# 01 — Product Requirements

## 1. Problem and goal

In a rural/semi-urban district, buyers must physically visit bazaars to find
items, and shopkeepers have no way to reach customers beyond walk-ins. Local
transporters (bike riders, loader rickshaws, Suzuki pickups) have idle time.

**Goal:** one Android app that connects these three groups inside a district,
with trust built through admin-verified identities, and revenue through commission.

## 2. Users and their constraints

| Persona                                | Reality we design for                                                                                                                     |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Buyer** (farmer, housewife, student) | Low-end Android (2–3 GB RAM, Android 8+), patchy 3G/4G, prepaid data, may read Urdu better than English, may be semi-literate, cash-first |
| **Shopkeeper**                         | Busy at the counter, one phone, may not know "categories", needs loud order alerts, prefers calling over typing                           |
| **Rider / loader / pickup driver**     | On the road, one hand free, needs big buttons, navigation via Google Maps app, paid daily/weekly, carries cash                            |
| **Admin / ops staff**                  | Desktop browser, processes verification queues, resolves disputes, settles money                                                          |

## 3. Roles and permissions summary

One phone number = one **user**. A user can hold several roles (a shopkeeper
can also buy). Roles: `BUYER` (default), `SHOP_OWNER`, `RIDER`. Admin staff are
a separate account type (see [05](05-auth-and-identity.md)).

- A `SHOP_OWNER` can list products **only after** the shop's KYC is `APPROVED`.
- A `RIDER` can go online and see jobs **only after** rider KYC is `APPROVED`.
- A user cannot be the rider on an order from their own shop.

## 4. Feature list by role

### Buyer

- Sign up / log in with phone number + password (D-089 — no SMS); a one-time recovery code for a forgotten password. Choose language (اردو / English).
- Set delivery location: GPS pin + landmark text ("near Jamia Masjid, Ward 5") + phone.
- Home: category tiles with pictures, nearby shops, popular products, search.
- Browse by category → sub-category → products. Filters: price, shop, in-stock. Sort: nearest, price.
- Search in Urdu, English or Roman Urdu ("cheeni" = sugar), tolerant to typos.
- Product page: photos, price, unit, shop name + distance, rating, "Add to basket".
- Basket (one shop per basket in v1 — see decisions log D-007), delivery fee shown before checkout.
- Checkout: address, delivery estimate, payment = **Cash on Delivery** (v1); JazzCash/Easypaisa later.
- Order tracking: status timeline, rider name/photo/vehicle number, call shop / call rider buttons, live map when rider is on the way.
- Delivery OTP (4 digits) shown in the app and in the "on the way" push — given to rider at handover.
- Rate shop and rider. Report a problem (missing item, damaged, wrong item).
- Order history, re-order. Notifications inbox. Account deletion (Play Store requirement).

### Shopkeeper

- "Open your shop" flow: shop name, type, address + GPS pin taken at the shop, shop-front photo, CNIC front/back, selfie, opening hours, payout account (JazzCash/Easypaisa/bank).
- Status screen while verification is pending; notified when approved/rejected (with reason).
- Add product in < 60 seconds:
  1. Type or speak the name (or scan barcode / pick from **master catalog**).
  2. App **suggests the category** automatically; shopkeeper just confirms.
  3. Price, unit, stock (simple "In stock / Out of stock" toggle by default; quantity optional).
  4. Photo (camera, auto-compressed) — master catalog items come with a photo.
- Product list: quick price edit, stock toggle, hide/unhide.
- Incoming order: loud ringtone notification (rings again + staff alert if not seen in 60 s), **Accept / Reject** with reason, auto-reject after timeout.
- After accepting: mark "Packed", then **Request rider** (parcel details pre-filled: number of packages, weight estimate, size, fragile, declared value) or choose "I will deliver myself".
- See rider assigned, show **pickup code** to rider at handover.
- Earnings: sales, commission deducted, payouts, statements.
- Shop open/closed toggle, holiday mode.

### Rider / loader / pickup

- Register: vehicle class, vehicle number, CNIC, selfie, driving licence (motor vehicles), vehicle registration photo, vehicle photo with number plate, emergency contact, guarantor (for higher tiers).
- Online / Offline toggle (only when approved).
- Incoming job card: pickup shop & distance, drop area & distance, parcel size/weight, delivery earnings, cash to collect. **Accept** or **Ignore** (card expires in ~45 s).
- Active job: navigate to shop (opens Google Maps), enter pickup code + take parcel photo, navigate to buyer, collect cash, enter buyer's delivery OTP, take delivery photo.
- "Buyer not reachable" flow with call log → return to shop.
- Earnings, cash-in-hand balance, deposit cash instructions, payout history.
- Cannot go online / accept jobs if cash-in-hand exceeds limit.

### Admin (web panel)

- Verification queues for shops and riders (approve / reject / ask for more info).
- Category tree and master catalog management; product moderation queue.
- Live orders board, stuck orders, manual rider assignment, cancellations, refunds.
- Disputes/tickets. Ban/suspend users, shops, riders.
- Commission rules, delivery fee rules, cash limits, district & service-area setup.
- Finance: rider cash deposits, shop/rider payouts, commission reports, reconciliation.
- Audit log of every admin action.

## 5. Key user journeys (happy path)

```mermaid
sequenceDiagram
    actor B as Buyer
    participant App as QareebGo app
    participant API
    actor S as Shopkeeper
    actor R as Rider
    B->>App: Browse, add items, checkout (COD)
    App->>API: POST /orders (idempotent)
    API-->>S: Push + ringtone (second ring + staff alert if not seen)
    S->>API: Accept order
    S->>API: Mark packed + request rider (parcel details)
    API-->>R: Job offer to nearby verified riders (wave)
    R->>API: Accept (first wins)
    R->>S: Arrives, enters pickup code, parcel photo
    R->>B: Delivers, collects cash, enters buyer OTP, photo
    API->>API: Ledger: shop payable, commission, rider earning
    API-->>B: Rate your order
```

## 6. MVP scope (Release 1 — single district)

**In:** everything in section 4 except items marked "later" below.

**Later (Release 2+):** online payments (JazzCash/Easypaisa wallets), multi-shop
basket, voice search, photo-to-product (AI), shop staff accounts, scheduled
deliveries, batching several orders per rider trip, promotions/coupons, buyer
wallet & refunds to wallet, field-agent verification app, standalone courier
(parcel-only) jobs, iOS app.

**Not planned at all:** buying or selling through a website. QareebGo is an **Android app only** (D-023). The only public web pages are the ones Google Play requires (privacy policy, terms, account deletion).

## 7. Non-functional requirements

| Area          | Requirement                                                                               |
| ------------- | ----------------------------------------------------------------------------------------- |
| Devices       | Android 8.0+ (API 26), 2 GB RAM, 720p screens; APK download < 30 MB                       |
| Network       | Usable on 3G (≈ 400 kbps). Home screen < 150 KB of JSON+images on repeat visits (cache)   |
| Performance   | API p95 < 300 ms for reads, < 800 ms for order placement                                  |
| Availability  | 99.5% monthly in R1; order placement must never double-charge/double-create (idempotency) |
| Language      | Urdu (RTL) + English at launch; all strings externalised; Roman-Urdu search               |
| Accessibility | Touch targets ≥ 48 dp, icon + text on every action, font scaling supported                |
| Privacy       | CNIC and KYC images encrypted & access-logged; account deletion in-app and on web         |
| Auditability  | Every order status change and money movement is append-only and attributable              |

## 8. Success metrics (first 90 days)

- ≥ 100 verified shops, ≥ 40 verified riders in the launch district.
- Order acceptance rate by shops ≥ 85 %; rider assigned within 10 min for ≥ 90 % of jobs.
- Delivery completion ≥ 95 %; disputes < 3 % of orders.
- Commission collected reconciles to the paisa with rider deposits each week.
