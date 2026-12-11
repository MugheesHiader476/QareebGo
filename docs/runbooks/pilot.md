# Pilot field test (task 6.5) — 2 weeks in Jhang

Goal (docs/plan/15 §3): **10 shops, 5 riders, 50 friendly buyers**, one town, two weeks, on **real low-end
phones** and local networks (Jazz / Zong / Telenor 4G). At the end: a fix list, then a staged production
rollout (deploy.md "Mobile app": 10 % → 50 % → 100 %).

Start only when the launch checklist is done (`launch-checklist.md` rows 1–9, 11–12) and the app is on the
Play **closed testing** track. Q-12 (QareebGo's Easypaisa/JazzCash account) must be answered before the
first Monday bill; Q-13 (auto-pause) can stay off.

## 1. Before day 1

| Step | Who   | Done when                                                                                                                                                                                               |
| ---- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Owner | Production stack up, `/health/ready` green, uptime alert reaches your phone                                                                                                                             |
| 2    | Owner | 10 shops recruited (mix: grocery, medical store, hardware, mobile shop, bakery); KYC approved in Verification                                                                                           |
| 3    | Owner | 5 riders recruited (at least 1 loader rickshaw / pickup); KYC approved; each has done one test job with you                                                                                             |
| 4    | Owner | 50 buyers invited to closed testing (Play Console tester list, by Gmail address — not phone numbers)                                                                                                    |
| 5    | Owner | **Phone sheet** filled for every shop and rider: brand, model, Android version, network (see §4) — no phone numbers                                                                                     |
| 6    | Owner | Battery optimisation turned **off** for QareebGo on every shop and rider phone (Settings → Apps → Battery → "Unrestricted") — and the brand's own "auto-start" switch on Xiaomi/Oppo/Vivo/Infinix/Tecno |
| 7    | Owner | Every shop has at least 20 products with photos and prices                                                                                                                                              |
| 8    | Owner | WhatsApp group "QareebGo pilot" for shops and riders (problems go here, then onto the fix list)                                                                                                         |

## 2. Usability sessions (first 3 days)

Watch, don't help. Time with a stopwatch. Note where the person hesitates or asks. Say this first
(Urdu / English):

> یہ آپ کا امتحان نہیں، ایپ کا امتحان ہے۔ جو مشکل لگے، بلند آواز سے بتائیں۔
> This tests the app, not you. Please say out loud whatever feels hard.

**Shopkeeper — add a product (5 shops, target < 60 s, unaided):**

> ایک نئی چیز اپنی دکان میں ڈالیں — تصویر، نام، قیمت اور اسٹاک کے ساتھ۔
> Add a new item to your shop — with a photo, name, price and stock.

Record: seconds from tapping "Add product" to saved · did the suggested category match · any step where
they stopped for > 10 s · did they need help (yes / where).

**Buyer — place an order (5 buyers, unaided):**

> قریب کی کسی دکان سے کوئی ایک چیز منگوائیں اور آرڈر کو ٹریک کریں۔
> Order any one item from a nearby shop and track the order.

Record: seconds from opening the app to "Order placed" · did they find the product by search or by
browsing · did they understand the delivery code · any confusion (screen + what they said).

## 3. Daily routine (every day of the 2 weeks)

1. Morning: admin dashboard — stuck orders, open complaints, riders online. `docker compose ps` all healthy.
2. Run the queries in §5 for yesterday and copy the numbers into the daily sheet.
3. Read the WhatsApp group; every problem gets one row in the fix list (§6) the same day.
4. Evening: Sentry new errors; `docker compose logs --since 24h api-1 api-2 worker | grep -i error | head`.
5. Monday: check the weekly bills went out and payments are being confirmed (Finance).

## 4. What to measure and where it comes from

| Measure (15 §3)                        | Source today                                                                                                  | Gap                                                                                                            |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Push reaches the shop, per phone brand | `orders.placed_at` → `orders.confirmed_at` (shop accepted), joined by hand to the **phone sheet** (§1 step 5) | The server does not store phone brand/model or a "push delivered" time. Brand comes from the phone sheet only. |
| Shops that needed the second ring      | Staff alert in the admin dashboard when a new order is not acknowledged in 60 s                               | Count by hand from the dashboard each day                                                                      |
| Time-to-rider                          | `deliveries.searching_since` → `deliveries.assigned_at`; waves needed: `deliveries.current_wave`              | —                                                                                                              |
| Offers ignored / declined              | `delivery_offers.response`, `sent_at`, `responded_at`                                                         | —                                                                                                              |
| GPS accuracy in the area               | `location_pings.accuracy_m` (kept 90 days)                                                                    | —                                                                                                              |
| Orders, cancellations, delivery times  | Admin → Orders; Finance report + CSV                                                                          | —                                                                                                              |
| Usability (§2)                         | Stopwatch sheet                                                                                               | —                                                                                                              |

Adding device brand/model to `devices` or a "push opened" time would be a new feature: brief it as its
own change after the pilot if the phone sheet turns out not to be enough.

## 5. Daily queries (read-only; run with the `backup_reader` user)

Times in the database are UTC; the queries convert to Pakistan time.

```sql
-- Shop response: minutes from order placed to shop accepted, yesterday (PKT).
SELECT s.name AS shop,
       count(*) AS orders,
       round(avg(extract(epoch FROM o.confirmed_at - o.placed_at)) / 60, 1) AS avg_min,
       round(max(extract(epoch FROM o.confirmed_at - o.placed_at)) / 60, 1) AS max_min,
       count(*) FILTER (WHERE o.confirmed_at IS NULL) AS never_accepted
FROM orders o JOIN shops s ON s.id = o.shop_id
WHERE (o.placed_at AT TIME ZONE 'Asia/Karachi')::date = (now() AT TIME ZONE 'Asia/Karachi')::date - 1
GROUP BY s.name ORDER BY avg_min DESC NULLS FIRST;

-- Time-to-rider and waves, yesterday.
SELECT count(*) AS deliveries,
       round(avg(extract(epoch FROM assigned_at - searching_since)) / 60, 1) AS avg_min_to_rider,
       percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM assigned_at - searching_since) / 60) AS p90_min,
       count(*) FILTER (WHERE assigned_at IS NULL) AS no_rider,
       round(avg(current_wave), 1) AS avg_waves
FROM deliveries
WHERE searching_since IS NOT NULL
  AND (searching_since AT TIME ZONE 'Asia/Karachi')::date = (now() AT TIME ZONE 'Asia/Karachi')::date - 1;

-- Offer answers per rider, yesterday.
SELECT rider_id, response, count(*),
       round(avg(extract(epoch FROM responded_at - sent_at)), 0) AS avg_seconds_to_answer
FROM delivery_offers
WHERE (sent_at AT TIME ZONE 'Asia/Karachi')::date = (now() AT TIME ZONE 'Asia/Karachi')::date - 1
GROUP BY rider_id, response ORDER BY rider_id, response;

-- GPS accuracy per rider, yesterday (metres; lower is better).
SELECT rider_id, count(*) AS pings,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY accuracy_m) AS median_m,
       percentile_cont(0.9) WITHIN GROUP (ORDER BY accuracy_m) AS p90_m,
       count(*) FILTER (WHERE accuracy_m > 50) AS worse_than_50m
FROM location_pings
WHERE accuracy_m IS NOT NULL
  AND (created_at AT TIME ZONE 'Asia/Karachi')::date = (now() AT TIME ZONE 'Asia/Karachi')::date - 1
GROUP BY rider_id ORDER BY p90_m DESC;
```

Match `rider_id` to a name in Admin → Riders. Never paste the results into a public chat (they are
business data).

## 6. Fix list

One row per problem, newest at the bottom. Keep it in `docs/pilot/fix-list.md` (no names, phone numbers
or addresses — use "shop 3", "rider 2").

| #   | Day | Who saw it | Phone (from sheet) | What happened | Severity (blocker / major / minor) | Fix / decision | Status |
| --- | --- | ---------- | ------------------ | ------------- | ---------------------------------- | -------------- | ------ |

**Blocker** = money wrong, order lost, cannot sign in, app crash on a common path → fix and ship within
the pilot (`eas update` for JS-only fixes). **Major** = workaround exists → fix before the staged rollout.
**Minor** = after launch.

## 7. Exit criteria (go / no-go for the staged rollout)

- No open **blocker**; every **major** fixed or accepted by the owner in the decisions log.
- Shopkeepers add a product in < 60 s (median of the 5 sessions) and buyers ordered unaided.
- New orders reach shops on every phone brand in the pilot (no brand with repeated second rings after
  battery settings were fixed).
- Nightly reconciliation clean for the whole two weeks; every weekly bill paid or explained.
- k6 browse run on the production server meets 15 §1 (closes 6.2 with the low-end phone timing).

Then tick 6.5 in the roadmap and follow deploy.md "Mobile app" for the staged rollout.
