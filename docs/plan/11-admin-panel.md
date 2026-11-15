# 11 — Admin Panel (`apps/admin`)

Next.js + Tailwind v4 + Preline UI. Desktop-first, works on tablets. Hosted at
`admin.<domain>` behind Cloudflare Access; staff log in with email + password + TOTP.
All data via `/v1/admin/*`; every write is audit-logged by the API.

## 1. Layout

Left sidebar (sections filtered by admin role and district scope), top bar with district
switcher, global search (order no., phone, shop name, CNIC last 4), notifications bell
(stuck orders, failed reconciliation, new verifications).

## 2. Pages

| Section      | Page                      | Main features                                                                                                                                                                                                                                                            |
| ------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dashboard    | Overview                  | Today's orders/GMV/commission, live orders by status, avg accept & dispatch times, verification backlog, riders online (map)                                                                                                                                             |
| Verification | Shop queue / Rider queue  | Filter by status/age; **claim** to avoid two admins on one case; SLA timer                                                                                                                                                                                               |
|              | Verification detail       | Side-by-side: typed data vs CNIC images (zoom/rotate), selfie vs CNIC face, shop photo with GPS on a map vs pin, duplicate/ban checks result, checklist (all must be ticked to approve), decision buttons with reason templates (EN/UR), history of previous submissions |
| Users        | Search & profile          | Roles, orders, tickets, sessions (revoke), suspend/ban (with reason, also bans CNIC hash)                                                                                                                                                                                |
| Shops        | List & detail             | Status, KYC, products, orders, ratings, acceptance rate, commission override, payout account verification, suspend                                                                                                                                                       |
| Riders       | List & detail & live map  | Tier, limits, cash custody, deposits, jobs, ratings, decline/cancel rates, GPS trail of a job, suspend, change tier                                                                                                                                                      |
| Catalog      | Category tree editor      | Drag-and-drop ordering, EN/UR/Roman names, icon, size class, required vehicle, commission, restricted flag, activate/deactivate (cannot delete if products exist; must merge)                                                                                            |
|              | Keywords & synonyms       | Per category; "suggested keywords" from learning loop with approve/reject                                                                                                                                                                                                |
|              | Master products           | CRUD, bulk CSV import with image zip, barcode                                                                                                                                                                                                                            |
|              | Product moderation        | Pending review queue, reported products, price outliers; approve / reject (reason) / recategorise                                                                                                                                                                        |
| Orders       | Live board                | Kanban by status, filters (district, stuck, vehicle), auto-refresh via socket                                                                                                                                                                                            |
|              | Order detail              | Timeline (order_events), items, money breakdown, delivery offers log (who was offered, responses), map with pickup/drop/rider trail, proof photos, calls log; actions: cancel, reassign/assign rider, redispatch, contact parties                                        |
| Support      | Tickets                   | Queue, assign, conversation, resolution with optional refund/adjustment (creates ledger transaction)                                                                                                                                                                     |
| Finance      | Cash deposits             | Pending deposits with proof, match to statement, verify/reject                                                                                                                                                                                                           |
|              | Payouts                   | Generate weekly batch, review lines, approve (two-person above threshold), mark paid with reference, export CSV for bulk payment                                                                                                                                         |
|              | Ledger explorer           | Account balances, transactions by reference, manual adjustment (SUPER_ADMIN/FINANCE with reason)                                                                                                                                                                         |
|              | Reports                   | Commission, delivery revenue, outstanding rider cash, negative shop balances, reconciliation results; CSV export                                                                                                                                                         |
| Settings     | Districts & service areas | Draw polygons on map (GeoJSON), go-live switch                                                                                                                                                                                                                           |
|              | Pricing                   | Commission rules, delivery fee rules (with preview calculator)                                                                                                                                                                                                           |
|              | App settings              | Timers, limits, tiers, min app version, feature flags, LLM budget                                                                                                                                                                                                        |
|              | Admin users               | Invite, roles, district scope, reset 2FA, deactivate                                                                                                                                                                                                                     |
| Audit        | Audit log                 | Filter by actor, entity, action, date; before/after JSON diff                                                                                                                                                                                                            |

## 3. UX rules for admin

- Tables: server-side pagination, sortable, filter chips, saved filters, CSV export (permission-checked, audited).
- Dangerous actions (ban, refund, payout approve, rule change) → confirmation dialog that names the target and amount, with mandatory reason.
- KYC images loaded via short-lived signed URLs, watermarked in the UI with the admin's email (deters screenshots leaking), never cached by the browser (`Cache-Control: no-store`).
- Bilingual reason templates so messages to users appear in their language.
