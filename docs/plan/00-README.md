# QareebGo — Master Plan (index)

QareebGo ("qareeb" = near) is a **district-level marketplace** for Pakistan:
verified local shops list products, buyers order from their phone, and verified
riders / loaders / pickups deliver. The platform earns commission on every order.

This folder is the **single source of truth** for how the system is built.
Implementation must follow it. When reality forces a change, update the doc
_and_ add an entry to [17-decisions-log.md](17-decisions-log.md) in the same change.

## Reading order

| #   | Document                                                          | What it decides                                      |
| --- | ----------------------------------------------------------------- | ---------------------------------------------------- |
| 01  | [Product requirements](01-product-requirements.md)                | Roles, features, journeys, MVP scope                 |
| 02  | [Architecture](02-architecture.md)                                | System components, monorepo layout, data flow        |
| 03  | [Tech stack](03-tech-stack.md)                                    | Every technology and why                             |
| 04  | [Database](04-database.md)                                        | Full schema, indexes, migrations, retention          |
| 05  | [Auth & identity verification](05-auth-and-identity.md)           | Phone + password login, tokens, RBAC, shop/rider KYC |
| 06  | [API specification](06-api-spec.md)                               | REST endpoints, websocket events, conventions        |
| 07  | [Catalog & categories](07-catalog-and-categories.md)              | Category tree, auto-categorisation, search           |
| 08  | [Orders & delivery](08-orders-and-delivery.md)                    | State machines, dispatch, tracking, parcel security  |
| 09  | [Payments, commission & ledger](09-payments-commission-ledger.md) | Money flow, commission, settlement                   |
| 10  | [Mobile app UX](10-mobile-app-ux.md)                              | Rural-first design, every screen per role            |
| 11  | [Admin panel](11-admin-panel.md)                                  | Verification queues, ops, finance                    |
| 12  | [Notifications](12-notifications.md)                              | Push / in-app matrix (no SMS)                        |
| 13  | [Security](13-security.md)                                        | Threat model and controls                            |
| 14  | [Infrastructure & scaling](14-infrastructure-and-scaling.md)      | Hosting, load balancing, realtime, DR, cost          |
| 15  | [Testing & quality](15-testing-and-quality.md)                    | Test pyramid, CI gates, load tests                   |
| 16  | [Implementation roadmap](16-implementation-roadmap.md)            | **Ordered build tasks with acceptance criteria**     |
| 17  | [Decisions log & open questions](17-decisions-log.md)             | ADRs, assumptions, questions for the owner           |

## How to use this plan when implementing

1. Pick the next unchecked task in [16-implementation-roadmap.md](16-implementation-roadmap.md).
2. Read the docs that task links to. Do not re-plan; the decisions are made.
3. Build it, meet the acceptance criteria, run the checks in [15](15-testing-and-quality.md).
4. Tick the task, and record any deviation in [17](17-decisions-log.md).

## Glossary

| Term          | Meaning                                                                                                                                   |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Buyer         | Customer who browses and orders                                                                                                           |
| Shop / Seller | Verified shopkeeper who lists products                                                                                                    |
| Rider         | Verified delivery partner. Has a **vehicle class**: `BIKE`, `RICKSHAW` (loader rickshaw / Qingqi), `PICKUP` (Suzuki pickup / small truck) |
| Admin         | QareebGo staff (ops, finance, catalog, support)                                                                                           |
| District      | A launch area (e.g. one district). Every shop, rider and address belongs to one                                                           |
| KYC           | Identity verification done by admin before a shop can sell or a rider can deliver                                                         |
| Size class    | `S`, `M`, `L`, `XL` — how big a product is; decides which vehicle can carry it                                                            |
| Delivery job  | The delivery side of an order; offered to riders who accept or ignore it                                                                  |
| Paisa         | Money is stored as integer **paisa** (1 PKR = 100 paisa). Never floats                                                                    |
| Ledger        | Double-entry money record used to compute commission and payouts                                                                          |
