# 18 — Feature review & improvement plan (2026-12)

**Status: proposal — nothing here is approved.** The owner picks what goes ahead; each approved item
becomes a roadmap task in [16](16-implementation-roadmap.md) and a row in [17](17-decisions-log.md),
following the normal milestone rhythm (briefing → go-ahead → build → verify → owner check → push).

How this review was done: every feature in [01 §4](01-product-requirements.md) and [10 §3–§5](10-mobile-app-ux.md)
was checked against the code in `apps/mobile`, `apps/api` and `apps/admin` (2026-12-13).

---

## 1. Where the app stands

| Area                 | State       | Notes                                                                                                      |
| -------------------- | ----------- | ---------------------------------------------------------------------------------------------------------- |
| Sign-in & account    | Built       | Phone + password, recovery code, staff reset codes, change password, delete account (D-089, D-093)         |
| Buyer browsing       | Built, gaps | Home, categories, search (Urdu/English/Roman, typo-tolerant via `similarity`), sort. **No filters** (§2.2) |
| Basket & checkout    | Built       | One shop per basket, server quote, idempotent order, COD                                                   |
| Order tracking       | Built       | Timeline, delivery code, live map, chat with shop (D-084), "Shop again" on the order page                  |
| Ratings & complaints | Built       | Stars + quick tags for shop and rider, complaints with staff resolution                                    |
| Shop onboarding      | Built       | 6-step wizard, KYC, status screen                                                                          |
| Shop products        | Built       | Master catalog, barcode scan, category suggester, inline price, stock switch                               |
| Shop orders          | Built       | Ringing full-screen new order, accept/reject, request rider, self-delivery                                 |
| Shop settings        | Built, gaps | Pause, hours, delivery radius, min order. **No holiday mode, no auto-accept** (§2.1)                       |
| Shop money           | Built       | Balance, weekly bill, pay with reference + screenshot, rider cash back                                     |
| Rider                | Built       | KYC, online switch, ringing offers, active job steps, proofs, earnings, cash limit                         |
| Admin panel          | Built, gaps | Verification, catalog, orders, riders map, finance, support, users. **No KPI dashboard** (§2.6)            |
| Offline              | Partial     | Browsing cache + local basket. **Stock-switch queue and low-data mode missing** (§2.3, §2.4)               |
| Reliability helpers  | Missing     | **No battery-optimisation guide** for shops/riders (§2.5)                                                  |

---

## 2. Improvements to existing features (gaps against our own spec)

These are already in the plan (01 / 10) but not built. They are small, low-risk and fit before or during the pilot.

### 2.1 Shop settings: holiday mode + auto-accept — _priority: high_

- **Why:** A shop closed for a wedding or Eid must "pause" by hand every day and remember to un-pause.
  Busy shops lose orders to the 5-minute auto-cancel.
- **What:**
  - _Holiday mode_: "Closed from [date] to [date]" with a reason shown to buyers ("Closed for Eid, back on 14th"). Shop is hidden from Home, its page shows the return date; reopens by itself.
  - _Auto-accept_: switch (off by default). New orders are accepted straight away and still ring once. Only offered to shops with ≥ 20 delivered orders and acceptance ≥ 90 %; staff can turn it off.
- **API:** `shops.holiday_from/holiday_to/holiday_note`, `shops.auto_accept`; browse filters out shops on holiday; the order-placed handler accepts via the shared state machine (writes `order_events` + outbox, rule 3).
- **Mobile:** two new rows in Shop settings; buyer shop page banner.
- **Admin:** shows both on the shop page; staff switch-off for auto-accept (audited).
- **Size:** ~2–3 days. **Tests:** holiday window edges (time zone Asia/Karachi), auto-accept still respects stock.

### 2.2 Buyer filters on product lists — _priority: medium_

> **Built** (2026-12, D-104).

- **Why:** Sort exists, but there is no way to say "in stock only" or "under Rs 500". The spec lists price / shop / in-stock filters.
- **What:** Filter bottom sheet: in-stock only (on by default), price range chips (auto-built from the list's prices), "open shops only".
- **API:** add `inStock`, `minPricePaisa`, `maxPricePaisa`, `openOnly` to `/products` contract in `packages/shared` first.
- **Size:** ~2 days.

### 2.3 Offline queue for shop stock switches — _priority: medium_

> **Built** (2026-12, D-106).

- **Why:** Spec 10 §4 says stock toggles are queued and replayed; today they fail when the shop's signal drops, and the shopkeeper thinks it saved.
- **What:** TanStack Query paused mutations, persisted; replayed in order when back online; a small "2 changes waiting to send" bar.
- **Size:** ~1–2 days.

### 2.4 Low-data mode — _priority: medium_

> **Built** (2026-12, D-107).

- **Why:** Prepaid data is the buyer's biggest cost (01 §2).
- **What:** Account → "Save data": load 200 px thumbnails only, no product photo carousels until tapped, no map tiles until the rider has picked up.
- **Size:** ~1–2 days.

### 2.5 Battery-optimisation guide — _priority: high (before pilot)_

- **Why:** On Xiaomi/Oppo/Vivo/Infinix phones (common in Jhang), the system kills background apps, so **shops miss order rings and riders miss job offers**. This directly hurts the success metrics (acceptance ≥ 85 %, rider within 10 min).
- **What:** After shop approval / rider approval and from Account: a screen that detects the phone maker, shows 2–3 picture steps in Urdu, and a button that opens the right Android setting (`REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` where allowed, else app settings). A "Test ring" button that sends a test push.
- **Size:** ~2–3 days (needs a dev build, not Expo Go).

### 2.6 Admin KPI dashboard — _priority: high (needed to run the pilot)_

- **Why:** The pilot's exit criteria and 01 §8 metrics (acceptance rate, time-to-rider, completion, dispute rate) are today only reachable with SQL. `docs/runbooks/pilot.md` has the daily queries.
- **What:** Dashboard cards per day/week: orders, GMV, shop acceptance rate, median time to rider, % rider within 10 min, completion %, disputes %, auto-cancelled orders by shop (the "who is missing orders" list), active shops/riders. Read-only, from a nightly + hourly rollup table.
- **Size:** ~3–4 days.

### 2.7 Smaller polish items

> **Built** (2026-12, D-101, D-102, D-103, D-105).

| Item                                                     | Why                                                            | Size     |
| -------------------------------------------------------- | -------------------------------------------------------------- | -------- |
| "Shop again" card on Buyer Home (last delivered basket)  | Spec 10 §3.2; today only on the order page                     | 0.5 day  |
| Low-stock alert for quantity-tracked products            | Shop sells out without noticing; stock goes negative-by-cancel | 1 day    |
| Shop statement download (PDF/share) in the app           | Shops ask "what did I pay for?"; the bill data already exists  | 1–2 days |
| Clear "why was my order cancelled" text for every reason | Auto-cancels confuse buyers and drive complaints               | 0.5 day  |

---

## 3. New features

Ranked by value for a cash-first rural district and by risk. "R1.1" = soon after the pilot; "R2" = after launch is stable.

### 3.1 Buyer reliability & COD protection — _R1.1, priority: high_

- **Problem:** Since D-089 phone numbers are not verified, anyone can make an account. With cash on delivery, fake or prank orders waste the shop's goods and the rider's trip and the shop still owes the rider.
- **What:**
  - Shop sees a **buyer trust line** on each new order: "12 orders delivered · 0 not received" (no name/phone shown beyond today's rules).
  - **New-buyer limit:** first order capped (setting, e.g. Rs 3,000) until 1 order is delivered.
  - **No-show strikes:** when a delivery ends in "buyer not available → returned", the buyer gets a strike; 2 strikes in 30 days → ordering blocked for 7 days with a message and a staff-review path.
  - Staff can see strikes in Users and clear them (audited).
- **Data:** `buyer_stats` (delivered, returned, cancelled-by-buyer), `buyer_strikes`; updated from existing order events.
- **Decisions needed (owner):** cap amount, strike rule, whether returned-trip delivery fee is charged to anyone.
- **Size:** ~4–5 days.

### 3.2 "Send your list" order (parchi order) — _R1.1, priority: high_

- **Problem:** Many buyers shop with a handwritten list (parchi) and won't search item by item; some cannot type.
- **What:** On a shop's page: "Send your list" → take a photo of the paper list or type/speak it → shop gets a ringing **list request**, fills in the items and prices from its own products (or free lines), sends a quote → buyer sees the priced basket and taps "Place order". From there it is a normal order (same state machine, commission, delivery).
- **API:** new `list_requests` (photo file purpose `LIST`, note, status `SENT → PRICED → ACCEPTED/EXPIRED`); the priced list becomes an order through the existing quote → `POST /orders` path so all money rules stay on the server.
- **Mobile:** buyer: request + "priced list" screen; shop: list request in the Orders tab with an item picker.
- **Risks:** abuse with photos → reuse chat moderation/report (D-085); expiry timers (30 min to price, 30 min to accept).
- **Size:** ~6–8 days. Strong fit for semi-literate users (01 §2).

### 3.3 Favourite shops & "notify me when back in stock" — _R1.1, priority: medium_

- Heart on a shop → "My shops" row on Home (rural buyers return to the same 2–3 shops).
- "Notify me" on out-of-stock products → one push when the shop switches it back on (rate-limited, expires in 7 days).
- **Size:** ~3 days.

### 3.4 Share a shop or product on WhatsApp + invite codes — _R1.1, priority: medium_

- **Why:** WhatsApp is how news travels in the district; it is the cheapest growth channel.
- **What:** "Share" on shop and product pages → message with a link (`https://<domain>/s/<code>`) that opens the app at that page or the Play Store if not installed (Android App Links via `apps/web`, which stays non-shop — the page only redirects). Shops get a printable QR poster ("Order from us on QareebGo").
- **Invite rewards** (optional, needs owner decision and a money rule): e.g. shop gets one week commission-free for each new shop it brings that completes 10 orders — booked in the ledger as a normal adjustment.
- **Size:** ~3 days (share + links), +2 days for rewards.

### 3.5 Shop insights — _R1.1, priority: medium_

- In the shop's Earnings tab: today/this week sales, number of orders, **missed orders** (auto-cancelled) with "turn on battery guide / auto-accept" tips, top 5 products, average rating trend.
- Uses the same rollups as §2.6. **Size:** ~2–3 days after §2.6.

### 3.6 Spoken order status (text-to-speech) — _R1.1, priority: low–medium_

- A speaker button on order tracking reads the current status in Urdu ("Rider is on the way, he will reach in about 10 minutes"). Already planned for R2 in 10 §7; cheap with `expo-speech` and big for semi-literate users. **Size:** ~1 day.

### 3.7 Delivery time choice (scheduled delivery) — _R2_

- "Deliver now" or "Deliver this evening (5–8 pm)" / "Tomorrow morning". Useful for heavy goods (cement, flour bags) by loader. Needs timers for scheduled dispatch and shop hours checks. **Size:** ~5–6 days.

### 3.8 Shop credit book (udhaar/khata) — _R2, needs owner decision_

- Shopkeepers already keep paper credit books for regular customers. A simple record in the app: "Ali — Rs 2,400 owed", add/settle entries, WhatsApp reminder. **Kept outside the QareebGo ledger** (it is the shop's own record, no platform money moves), so it doesn't change commission rules.
- Strong reason for shops to open the app every day. Privacy: visible only to that shop. **Size:** ~5 days.

### 3.9 Already planned for Release 2 (from 16 §M7) — suggested order

1. **Online payments (JazzCash/Easypaisa)** — after Q-12 is decided; removes cash handling for some orders.
2. **Shop staff accounts** — busy shops need a second phone to ring; conflicts with D-082 "one number = one type", so staff would be a sub-account of the shop.
3. **Photo-to-product** (vision LLM, same allow-list rule 8) and **voice search/entry (ur-PK)** — speed up product entry and search for low-literacy users.
4. **Promotions/coupons & featured listings** — revenue, but only after there is enough supply.
5. **Multi-shop basket, rider batching, OSRM, Meilisearch** — only when order volume needs them (14 §6).
6. **Play Integrity, certificate pinning, number masking** — becomes more important once §3.1 is live and fraud patterns are known.

---

## 4. Suggested sequence

| Phase                   | When                        | Items                                                              | Approx. effort |
| ----------------------- | --------------------------- | ------------------------------------------------------------------ | -------------- |
| **A — Pilot readiness** | Now, alongside 6.3/6.4      | 2.5 battery guide · 2.6 KPI dashboard · 2.1 holiday + auto-accept  | ~8–10 days     |
| **B — Pilot fixes**     | During the 2-week pilot     | Fix list from the pilot first; then 2.2, 2.3, 2.4, 2.7             | ~6–8 days      |
| **C — Release 1.1**     | After production rollout    | 3.1 buyer reliability · 3.2 send your list · 3.3 · 3.4 · 3.5 · 3.6 | ~4–5 weeks     |
| **D — Release 2**       | When the district is stable | 3.9 in the order shown, plus 3.7 and 3.8 if the owner approves     | per item       |

Phase A should not delay the launch accounts (6.3/6.4) — those are owner tasks and can run in parallel.
Every item keeps the non-negotiable rules (CLAUDE.md): contracts in `packages/shared` first, server-side money,
state-machine status changes, ownership-scoped queries with cross-tenant tests, Urdu + English with RTL.

---

## 5. Decisions the owner needs to make

| #    | Question                                                                                    | Affects |
| ---- | ------------------------------------------------------------------------------------------- | ------- |
| P-01 | Which items from §2 and §3 go ahead, and in which phase?                                    | all     |
| P-02 | Auto-accept: allowed at all? Minimum delivered orders / acceptance rate to unlock it?       | 2.1     |
| P-03 | New-buyer first-order cap (amount) and the no-show strike rule                              | 3.1     |
| P-04 | Who pays the delivery fee when a buyer is not available and the parcel returns?             | 3.1     |
| P-05 | "Send your list": allow free-text lines that are not in the shop's product list?            | 3.2     |
| P-06 | Invite rewards: yes/no, and what the reward is (commission-free week, cash credit, nothing) | 3.4     |
| P-07 | Credit book (udhaar): build it or not?                                                      | 3.8     |
| Q-12 | (still open) Easypaisa/JazzCash collection account — also blocks online payments            | 3.9     |
| Q-13 | (still open) auto-pause shops with unpaid bills                                             | money   |
