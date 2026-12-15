# 04 — Database Design

PostgreSQL 17 (PostGIS 3.7) with extensions: `postgis`, `pg_trgm`, `unaccent`, `citext`, `pgcrypto`.
Prisma owns migrations (`apps/api/prisma/migrations`); PostGIS columns, GIN/GiST
indexes, generated `tsvector` columns, partitioning and triggers are added with
hand-written SQL inside Prisma migrations.

## 1. Conventions

- Primary keys: `id uuid` (UUIDv7 generated in app → time-ordered, index friendly).
  Human-facing order numbers are separate (`QG-24-000123`).
- Every table: `created_at timestamptz not null default now()`, `updated_at timestamptz`.
- Money: `bigint` **paisa**. Column names end in `_paisa`. Never `float`/`numeric` for money in app code.
- Rates: integer **basis points** (`_bps`, 1 % = 100 bps).
- Enums: Postgres enums mirrored in `packages/shared/src/enums.ts`.
- Soft delete only where needed (`deleted_at`) — users (for account deletion anonymisation), products. Orders and ledger are **never** deleted or updated destructively.
- Geography: `geography(Point, 4326)` columns named `location`; also keep `lat`/`lng` doubles for easy reads.
- Multi-district: `district_id` on shops, riders, addresses, orders — every list query filters by district.
- Text in two languages: `name_en`, `name_ur`.

## 2. Entity-relationship overview

```mermaid
erDiagram
    users ||--o{ user_roles : has
    users ||--o{ sessions : has
    users ||--o{ devices : has
    users ||--o{ addresses : has
    users ||--o| shops : owns
    users ||--o| rider_profiles : is
    districts ||--o{ shops : contains
    districts ||--o{ service_areas : has
    shops ||--o{ products : lists
    categories ||--o{ categories : parent
    categories ||--o{ products : classifies
    master_products ||--o{ products : template
    products ||--o{ product_images : has
    verification_requests ||--o{ verification_documents : has
    users ||--o{ orders : places
    shops ||--o{ orders : receives
    orders ||--o{ order_items : contains
    orders ||--o{ order_events : history
    orders ||--o| deliveries : shipped_by
    deliveries ||--o{ delivery_offers : offered
    rider_profiles ||--o{ deliveries : carries
    deliveries ||--o{ proof_photos : proves
    ledger_transactions ||--o{ ledger_entries : lines
    ledger_accounts ||--o{ ledger_entries : posts
    orders ||--o{ reviews : rated
    orders ||--o{ tickets : disputes
```

## 3. Tables

### 3.1 Identity & access

**users**

| column            | type                                                         | notes                                                        |
| ----------------- | ------------------------------------------------------------ | ------------------------------------------------------------ |
| id                | uuid pk                                                      |                                                              |
| phone_e164        | citext unique not null                                       | `+923001234567`; normalised                                  |
| full_name         | text                                                         |                                                              |
| preferred_lang    | enum `lang` (`ur`,`en`) default `ur`                         |                                                              |
| status            | enum `user_status` (`ACTIVE`,`SUSPENDED`,`BANNED`,`DELETED`) |                                                              |
| phone_verified_at | timestamptz                                                  |                                                              |
| last_login_at     | timestamptz                                                  |                                                              |
| deleted_at        | timestamptz                                                  | on deletion: phone replaced by `deleted:<uuid>`, name nulled |

**user_roles** — `(user_id, role)` pk; `role` enum `BUYER|SHOP_OWNER|RIDER`; `granted_at`.
A role row exists once the user _starts_ onboarding; _capabilities_ come from KYC status.

**sessions** (refresh tokens)

| column                               | type            | notes                                                  |
| ------------------------------------ | --------------- | ------------------------------------------------------ |
| id                                   | uuid pk         | session id (`sid` claim)                               |
| user_id                              | uuid fk         |                                                        |
| device_id                            | uuid fk devices |                                                        |
| refresh_token_hash                   | bytea           | SHA-256 of opaque token                                |
| family_id                            | uuid            | rotation family; reuse of an old token ⇒ revoke family |
| expires_at, revoked_at, last_used_at | timestamptz     |                                                        |
| ip, user_agent                       | text            |                                                        |

**devices** — `id`, `user_id`, `platform` (`android`), `app_version`, `fcm_token` (unique, nullable), `locale`, `last_seen_at`, `integrity_verdict` (R2).

**admin_users** — separate from `users`: `id`, `email citext unique`, `password_hash` (argon2id),
`totp_secret_enc` (encrypted), `admin_role` enum (`SUPER_ADMIN`,`OPS`,`FINANCE`,`CATALOG`,`SUPPORT`),
`district_ids uuid[]` (scope), `status`, `last_login_at`, `failed_attempts`, `locked_until`.

**audit_logs** (append-only; revoke UPDATE/DELETE from app role)
`id`, `actor_type` (`ADMIN`,`USER`,`SYSTEM`), `actor_id`, `action` (e.g. `shop.approve`),
`entity_type`, `entity_id`, `before jsonb`, `after jsonb`, `ip`, `created_at`.
Index `(entity_type, entity_id)`, `(actor_id, created_at)`.

### 3.2 Geography

**districts** — `id`, `name_en`, `name_ur`, `province`, `is_live bool`, `center geography(Point)`, `timezone` default `Asia/Karachi`.

**service_areas** — `id`, `district_id`, `name` (tehsil/town), `boundary geography(MultiPolygon)` (GiST index), `is_active`.

**addresses** — `id`, `user_id`, `district_id`, `label` (Home/Shop/Other), `landmark_text` (required, free text), `area_name`,
`location geography(Point)` (GiST), `lat`, `lng`, `contact_phone`, `is_default`.

### 3.3 Verification (KYC)

**verification_requests**

| column                          | type                                                                       | notes                                                                                                                                                                                                    |
| ------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id                              | uuid pk                                                                    |                                                                                                                                                                                                          |
| subject_type                    | enum `SHOP`/`RIDER`                                                        |                                                                                                                                                                                                          |
| subject_id                      | uuid                                                                       | shop id or rider_profile id                                                                                                                                                                              |
| user_id                         | uuid fk                                                                    |                                                                                                                                                                                                          |
| status                          | enum `DRAFT`,`SUBMITTED`,`UNDER_REVIEW`,`NEEDS_INFO`,`APPROVED`,`REJECTED` |                                                                                                                                                                                                          |
| cnic_enc                        | bytea                                                                      | AES-GCM encrypted CNIC number                                                                                                                                                                            |
| cnic_hmac                       | bytea                                                                      | HMAC-SHA256(cnic) — **unique per subject_type among SUBMITTED / UNDER_REVIEW / NEEDS_INFO / APPROVED** (one CNIC → one shop / one rider; enforced under an advisory lock); also checked against ban list |
| full_name_on_cnic               | text                                                                       |                                                                                                                                                                                                          |
| date_of_birth                   | date                                                                       | riders must be 18+                                                                                                                                                                                       |
| reviewer_admin_id               | uuid                                                                       |                                                                                                                                                                                                          |
| decision_reason                 | text                                                                       | shown to user when rejected / needs info                                                                                                                                                                 |
| decision_code, decision_details | text, jsonb                                                                | rejection reason code; needs-info item list or the ticked approval checklist (D-049)                                                                                                                     |
| claimed_at                      | timestamptz                                                                | reviewer's claim; lapses after 30 min without a decision (D-052)                                                                                                                                         |
| submitted_at, decided_at        | timestamptz                                                                |                                                                                                                                                                                                          |
| version                         | int                                                                        | a re-application after rejection creates a new row (attempt n+1); NEEDS_INFO fixes stay on the same row                                                                                                  |

**verification_documents** — `id`, `request_id`, `doc_type` enum
(`CNIC_FRONT`,`CNIC_BACK`,`SELFIE`,`SELFIE_WITH_CNIC`,`SHOP_FRONT`,`DRIVING_LICENSE`,`VEHICLE_REGISTRATION`,`VEHICLE_PHOTO`,`GUARANTOR_CNIC`,`OTHER`),
`file_id` fk files, `captured_lat`, `captured_lng`, `captured_at`.

**banned_identities** — `cnic_hmac`, `phone_e164`, `reason`, `banned_by`, `created_at`.

### 3.4 Shops

**shops**

| column                                    | type                                                      | notes                                                    |
| ----------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------- |
| id                                        | uuid pk                                                   |                                                          |
| owner_user_id                             | uuid fk users unique                                      | one shop per owner in R1                                 |
| district_id                               | uuid fk                                                   |                                                          |
| name, name_ur                             | text                                                      |                                                          |
| slug                                      | citext unique                                             |                                                          |
| shop_type                                 | text                                                      | e.g. Kiryana, Hardware, Electronics (free for analytics) |
| phone_public                              | text                                                      | shown to buyers for calls                                |
| address_text, landmark_text               | text                                                      |                                                          |
| location                                  | geography(Point) GiST                                     | captured on-site at registration                         |
| status                                    | enum `PENDING_VERIFICATION`,`ACTIVE`,`SUSPENDED`,`CLOSED` | only `ACTIVE` shops are visible/can list                 |
| suspension_source                         | enum `ACCOUNT`,`STAFF`,`STRIKES` null                     | why SUSPENDED; set only then (D-113)                     |
| suspended_at, suspension_reason           | timestamptz, varchar(500)                                 | set only while SUSPENDED (D-113)                         |
| is_open                                   | bool                                                      | manual toggle                                            |
| auto_accept                               | bool default false                                        |                                                          |
| delivery_mode                             | enum `PLATFORM`,`SELF`,`BOTH`                             |                                                          |
| max_delivery_km                           | int default 10                                            |                                                          |
| min_order_paisa                           | bigint default 0                                          |                                                          |
| commission_override_bps                   | int null                                                  | negotiated rate                                          |
| rating_avg numeric(2,1), rating_count int |                                                           | denormalised                                             |
| logo_file_id, cover_file_id               | uuid                                                      |                                                          |

**shop_hours** — `shop_id`, `weekday 0-6`, `opens_at time`, `closes_at time`, `closed bool`.

**payout_accounts** — `id`, `owner_type` (`SHOP`,`RIDER`), `owner_id`, `method` (`JAZZCASH`,`EASYPAISA`,`BANK`),
`account_title`, `account_number_enc`, `bank_name`, `is_verified`, `created_at`. Changing it requires admin re-verification (fraud control).

### 3.5 Catalog

**categories** (admin-maintained tree, max depth 3)

| column                       | type                                 | notes                                              |
| ---------------------------- | ------------------------------------ | -------------------------------------------------- |
| id                           | uuid pk                              |                                                    |
| parent_id                    | uuid null fk                         |                                                    |
| slug                         | text unique                          | `grocery.cooking-oil` style path                   |
| path                         | ltree or text                        | for subtree queries (`ltree` ext optional)         |
| level                        | smallint 1-3                         |                                                    |
| name_en, name_ur, name_roman | text                                 |                                                    |
| icon_key, image_file_id      |                                      |                                                    |
| default_size_class           | enum `S`,`M`,`L`,`XL`                |                                                    |
| requires_vehicle             | enum `BIKE`,`RICKSHAW`,`PICKUP` null | e.g. freezers → `PICKUP`                           |
| commission_bps               | int null                             | inherit from parent if null                        |
| is_restricted                | bool                                 | needs admin approval (medicines, gas cylinders...) |
| is_active, sort_order        |                                      |                                                    |

**category_keywords** — `id`, `category_id`, `term` (lowercase, stored as written — spelling folding happens when matching, D-049), `lang` (`en`,`ur`,`roman`), `weight smallint`.
GIN trigram index on `term`. Seeded from `packages/category-seed`, grows from admin corrections.

**search_synonyms** — `id`, `group_id`, `term` (normalised), `lang`. GIN trigram on `term`. e.g. group {sugar, cheeni, چینی}.

**category_suggestion_cache** — `normalised_text` pk, `suggestions jsonb`, `source` (`KEYWORD`,`LLM`), `created_at`. 90-day TTL.

**category_suggestion_log** — `id`, `shop_id`, `product_id null`, `input_text`, `suggested_ids uuid[]`, `chosen_id`, `source`, `created_at`. Feeds the learning loop.

**keyword_candidates** (M2, D-049) — `id`, `category_id`, `term`, `source` (`OVERRIDE` = shopkeepers chose this category for these words; `RECATEGORISE` = staff moved a product), `hits`, `status` (`PENDING`,`APPROVED`,`REJECTED`), `decided_by`, `decided_at`. Unique (`category_id`, `term`). Staff approve candidates into `category_keywords`.

**master_products** (global product templates shopkeepers pick from)
`id`, `category_id`, `name_en`, `name_ur`, `name_roman`, `brand`, `unit_label` ("1 kg", "500 ml"),
`barcode` (unique null), `default_image_file_id`, `size_class`, `weight_grams`, `search_tsv` (generated), `is_active`.

**products**

| column                               | type                                                                  | notes                                                    |
| ------------------------------------ | --------------------------------------------------------------------- | -------------------------------------------------------- |
| id                                   | uuid pk                                                               |                                                          |
| shop_id                              | uuid fk                                                               |                                                          |
| district_id                          | uuid                                                                  | denormalised for filtering                               |
| category_id                          | uuid fk (leaf)                                                        |                                                          |
| master_product_id                    | uuid null                                                             |                                                          |
| name, name_ur                        | text                                                                  |                                                          |
| description                          | text                                                                  |                                                          |
| unit_label                           | text                                                                  |                                                          |
| price_paisa                          | bigint not null check > 0                                             |                                                          |
| compare_at_paisa                     | bigint null                                                           | strike-through price                                     |
| stock_mode                           | enum `TOGGLE`,`TRACKED`                                               |                                                          |
| in_stock                             | bool                                                                  | for TOGGLE                                               |
| stock_qty                            | int null                                                              | for TRACKED, check ≥ 0                                   |
| size_class                           | enum                                                                  | default from category                                    |
| weight_grams                         | int null                                                              |                                                          |
| status                               | enum `DRAFT`,`PENDING_REVIEW`,`ACTIVE`,`REJECTED`,`HIDDEN`,`ARCHIVED` | restricted categories & flagged items → `PENDING_REVIEW` |
| moderation_note                      | text null                                                             | why staff rejected it (shown to the shop) — D-049        |
| flag_reason, flagged_at              | text null, timestamptz null                                           | e.g. `PRICE_OUTLIER`: listed but queued for a staff look |
| category_source                      | enum `SHOPKEEPER`,`SUGGESTED`,`MASTER`,`ADMIN`                        | to measure suggester quality                             |
| search_tsv                           | tsvector generated (name + name_ur + category names)                  | GIN                                                      |
| rating_avg, rating_count, sold_count |                                                                       | denormalised                                             |
| deleted_at                           |                                                                       |                                                          |

Indexes: `(shop_id, status)`, `(district_id, category_id, status)`, GIN(`search_tsv`), GIN trigram on `name`.

**product_images** — `id`, `product_id`, `file_id`, `sort_order`. Max 5.

### 3.6 Orders

**orders**

| column                                                                      | type                                                         | notes                                                   |
| --------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------- |
| id                                                                          | uuid pk                                                      |                                                         |
| order_no                                                                    | text unique                                                  | `QG-` + yearly sequence                                 |
| buyer_user_id, shop_id, district_id                                         | uuid                                                         |                                                         |
| status                                                                      | enum — see [08](08-orders-and-delivery.md)                   |                                                         |
| address_snapshot                                                            | jsonb                                                        | landmark, lat/lng, phone at time of order               |
| delivery_location                                                           | geography(Point)                                             |                                                         |
| fulfilment                                                                  | enum `PLATFORM_DELIVERY`,`SHOP_DELIVERY`,`PICKUP_BY_BUYER`   |                                                         |
| items_subtotal_paisa                                                        | bigint                                                       |                                                         |
| delivery_fee_paisa                                                          | bigint                                                       |                                                         |
| service_fee_paisa                                                           | bigint default 0                                             | optional small buyer fee                                |
| discount_paisa                                                              | bigint default 0                                             |                                                         |
| total_paisa                                                                 | bigint                                                       | = subtotal + delivery + service − discount (CHECK)      |
| prep_minutes, vehicle_class, distance_m, cancel_note                        | smallint, enum, int, text                                    | set at accept / quote / cancel (D-065)                  |
| delivery_code_enc, delivery_code_tries                                      | bytea, smallint default 0                                    | buyer's 4-digit handover code, AES-GCM; 5 tries (D-057) |
| commission_paisa                                                            | bigint                                                       | sum of item commissions                                 |
| payment_method                                                              | enum `COD`,`JAZZCASH`,`EASYPAISA`                            |                                                         |
| payment_status                                                              | enum `PENDING`,`COLLECTED`,`PAID_ONLINE`,`REFUNDED`,`FAILED` |                                                         |
| buyer_note                                                                  | text                                                         |                                                         |
| cancel_reason_code, cancelled_by                                            |                                                              |                                                         |
| idempotency_key                                                             | text                                                         | unique per buyer                                        |
| placed_at, confirmed_at, ready_at, delivered_at, completed_at, cancelled_at | timestamptz                                                  |                                                         |

Indexes: `(shop_id, status, placed_at desc)`, `(buyer_user_id, placed_at desc)`, `(district_id, status)`.

**order_items** — `id`, `order_id`, `product_id`, `name_snapshot`, `unit_label_snapshot`, `image_snapshot`,
`unit_price_paisa`, `quantity int check 1..99`, `line_total_paisa`, `commission_bps`, `commission_paisa`, `size_class`.

**order_events** (append-only) — `id`, `order_id`, `from_status`, `to_status`, `actor_type`, `actor_id`, `reason`, `meta jsonb`, `created_at`.

**delivery_events** (append-only, never purged — D-116) — `id`, `delivery_id`, `order_id`, `from_status null`, `to_status`, `actor_type`, `actor_id`, `rider_id`, `previous_rider_id`, `reason`, `meta jsonb`, `created_at`.

**staff_alerts** (D-114, D-117) — `id`, `kind` (`SHOP_OWNER_STOPPED`, `RIDER_STOPPED_WITH_PARCEL`, `SHOP_NOT_ACKNOWLEDGED`, `ORDER_STUCK`, `NO_RIDER_FOUND_AGAIN`, `DELIVERY_FAILED`, `RECONCILIATION_FAILED`), `dedupe_key` (`order:<id>` / `reconciliation:<run id>`), `order_id null`, `reconciliation_run_id null`, `district_id null`, `created_at`, `resolved_at null`, `resolved_by null`, `emailed_at null`, `email_suppressed_at null`; unique (`kind`, `dedupe_key`) — raising it again reopens it (no second email); CHECK: exactly one subject. Bell, orders board and alert email.

**outbox** — `id`, `aggregate_type`, `aggregate_id`, `event_type`, `payload jsonb`, `created_at`, `published_at null`. Relay polls `published_at is null` (with `FOR UPDATE SKIP LOCKED`).

**idempotency_keys** — `key`, `user_id`, `request_hash`, `response jsonb`, `status_code`, `created_at` (TTL 24h via cleanup job).

### 3.7 Delivery

**rider_strikes** (M4, D-069): id, rider_id, delivery_id null, reason, created_at — 3 within 7 days suspend.

**rider_profiles**

| column                                                   | type                                                      | notes                                                                     |
| -------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------- |
| id                                                       | uuid pk                                                   |                                                                           |
| user_id                                                  | uuid unique                                               |                                                                           |
| district_id                                              | uuid                                                      |                                                                           |
| vehicle_class                                            | enum `BIKE`,`RICKSHAW`,`PICKUP`                           |                                                                           |
| vehicle_number                                           | text                                                      |                                                                           |
| vehicle_capacity_kg                                      | int                                                       |                                                                           |
| status                                                   | enum `PENDING_VERIFICATION`,`ACTIVE`,`SUSPENDED`,`BANNED` |                                                                           |
| availability                                             | enum `OFFLINE`,`ONLINE`,`ON_JOB`                          |                                                                           |
| suspension_source                                        | enum `ACCOUNT`,`STAFF`,`STRIKES` null                     | set only while SUSPENDED / BANNED (CHECK); see shops (D-113)              |
| trust_tier                                               | enum `NEW`,`STANDARD`,`TRUSTED`                           | controls max parcel value & cash limit                                    |
| max_parcel_value_paisa                                   | bigint                                                    | from tier, admin can override                                             |
| cash_limit_paisa                                         | bigint                                                    |                                                                           |
| cash_in_hand_paisa                                       | bigint                                                    | **denormalised from ledger**, recomputed by job; source of truth = ledger |
| rating_avg, rating_count, completed_count, decline_count |                                                           |                                                                           |
| last_location                                            | geography(Point)                                          | updated at most every 60 s (fresh value lives in Redis)                   |
| last_seen_at                                             | timestamptz                                               |                                                                           |

**deliveries** — M4 added `cash_to_collect_paisa` (0 = buyer pays the shop, D-067), `cash_collected_paisa`, `pickup_code_enc` / `return_code_enc` + tries (D-068), `wave_started_at`, `arrived_pickup_at`, `arrived_drop_at`, `returned_at`; `delivery_otp_hash` is unused (the order's delivery code is used). `rider_profiles` gained `emergency_contact_name`, `last_job_at`.

| column                                                   | type                                       | notes                                 |
| -------------------------------------------------------- | ------------------------------------------ | ------------------------------------- |
| id                                                       | uuid pk                                    |                                       |
| order_id                                                 | uuid unique                                |                                       |
| status                                                   | enum — see [08](08-orders-and-delivery.md) |                                       |
| required_vehicle                                         | enum                                       |                                       |
| packages_count                                           | smallint                                   |                                       |
| est_weight_kg                                            | numeric(6,1)                               |                                       |
| size_class                                               | enum                                       |                                       |
| is_fragile                                               | bool                                       |                                       |
| declared_value_paisa                                     | bigint                                     |                                       |
| pickup_location, drop_location                           | geography(Point)                           |                                       |
| distance_m                                               | int                                        | estimated                             |
| rider_fee_paisa                                          | bigint                                     | rider earning                         |
| platform_delivery_cut_paisa                              | bigint                                     |                                       |
| bump_paisa                                               | bigint default 0                           | shop-added incentive                  |
| rider_id                                                 | uuid null fk rider_profiles                |                                       |
| pickup_code_hash                                         | bytea                                      | 4-digit code hashed with per-row salt |
| delivery_otp_hash                                        | bytea                                      |                                       |
| otp_attempts                                             | smallint                                   | lock after 5                          |
| current_wave                                             | smallint                                   |                                       |
| searching_since, assigned_at, picked_up_at, delivered_at | timestamptz                                |                                       |
| failure_reason                                           | text                                       |                                       |

**delivery_offers** — `id`, `delivery_id`, `rider_id`, `wave`, `distance_m`, `sent_at`, `expires_at`,
`response` enum (`PENDING`,`ACCEPTED`,`DECLINED`,`EXPIRED`,`LOST` (someone else won)), `responded_at`.
Unique `(delivery_id, rider_id)`.

**location_pings** — **partitioned by day** (`created_at`): `rider_id`, `delivery_id null`, `location geography(Point)`,
`accuracy_m`, `speed_mps`, `created_at`. Retention 90 days (drop old partitions via `pg_partman` or cron job).

**proof_photos** — `id`, `delivery_id`, `kind` (`PICKUP`,`DELIVERY`,`RETURN`,`DAMAGE`), `file_id`, `lat`, `lng`, `taken_at`.

**call_logs** (R1 lightweight) — `delivery_id`, `caller_role`, `callee_role`, `initiated_at` (we log that the in-app call button was tapped; the call itself is a normal phone call).

### 3.8 Money (see [09](09-payments-commission-ledger.md))

**ledger_accounts** — `id`, `code` (e.g. `PLATFORM:COMMISSION_REVENUE`, `SHOP:{id}:PAYABLE`, `RIDER:{id}:CASH_CUSTODY`), `owner_type`, `owner_id`, `type` (`ASSET`,`LIABILITY`,`REVENUE`,`EXPENSE`), `currency` default `PKR`.

**ledger_transactions** — `id`, `kind` (`ORDER_DELIVERED`,`COD_DEPOSIT`,`PAYOUT`,`REFUND`,`ADJUSTMENT`, ...), `reference_type`, `reference_id`, `idempotency_key unique`, `memo`, `created_by`, `created_at`.

**ledger_entries** — `id`, `transaction_id`, `account_id`, `direction` (`DEBIT`,`CREDIT`), `amount_paisa bigint check > 0`, `created_at`.
Deferred constraint trigger: per transaction Σ debits = Σ credits. No UPDATE/DELETE grants.
Balances: materialised `account_balances (account_id, balance_paisa, updated_at)` maintained in the same transaction.

**commission_rules** — `id`, `scope` (`GLOBAL`,`DISTRICT`,`CATEGORY`,`SHOP`), `scope_id`, `rate_bps`, `min_paisa`, `max_paisa`, `valid_from`, `valid_to`, `created_by`.

**delivery_fee_rules** — `id`, `district_id`, `vehicle_class`, `base_paisa`, `per_km_paisa`, `min_paisa`, `free_km`, `platform_cut_bps`, `night_surcharge_bps`, `valid_from`, `valid_to`.

**cash_deposits** — `id`, `rider_id`, `amount_paisa`, `method` (`JAZZCASH`,`EASYPAISA`,`BANK`,`OFFICE`), `reference_no`, `proof_file_id`, `status` (`SUBMITTED`,`VERIFIED`,`REJECTED`), `verified_by`, `verified_at`.

**payouts** — `id`, `owner_type`, `owner_id`, `period_start`, `period_end`, `amount_paisa`, `payout_account_id`, `status` (`DRAFT`,`APPROVED`,`PAID`,`FAILED`), `external_ref`, `paid_at`, `approved_by`.

**payments** (R2 online) — `id`, `order_id`, `provider`, `provider_txn_id unique`, `amount_paisa`, `status`, `raw_callback jsonb`, timestamps.

### 3.9 Engagement & support

**reviews** — `id`, `order_id`, `author_user_id`, `target_type` (`SHOP`,`RIDER`,`PRODUCT`), `target_id`, `stars 1..5`, `comment`, `is_hidden`. Unique `(order_id, author_user_id, target_type, target_id)`.

**tickets** — `id`, `order_id null`, `opened_by_user_id`, `category` (`MISSING_ITEM`,`DAMAGED`,`WRONG_ITEM`,`NOT_DELIVERED`,`RIDER_BEHAVIOUR`,`PAYMENT`,`OTHER`), `status` (`OPEN`,`IN_PROGRESS`,`RESOLVED`,`REJECTED`), `assigned_admin_id`, `resolution`, `resolution_amount_paisa`.
**ticket_messages** — `id`, `ticket_id`, `author_type`, `author_id`, `body`, `attachment_file_id`.

**notifications** — `id`, `user_id`, `type`, `title`, `body`, `data jsonb`, `dedupe_key text unique` (event id + recipient — a retried event never notifies twice, D-065), `read_at`, `created_at`. Index `(user_id, created_at desc)`. Retention 90 days.

### 3.10 Platform

**files** — `id`, `bucket` (`public`,`private`), `key`, `mime`, `size_bytes`, `sha256`, `owner_user_id`, `purpose` (`PRODUCT_IMAGE`,`KYC`,`PROOF`,`DEPOSIT_PROOF`,`TICKET`), `status` (`PENDING_UPLOAD`,`READY`,`REJECTED`), `created_at`.

**app_settings** — `key` pk, `value jsonb`, `updated_by`, `updated_at` (timeouts, limits, feature flags, min supported app version).

## 4. Key queries & their indexes

| Query                                      | Implementation                                                                                                             |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Nearby open shops for a buyer              | `ST_DWithin(shops.location, :point, :radius)` + `status='ACTIVE'`, GiST on `location`, order by `ST_Distance`              |
| Products in a category subtree in district | `category_id = ANY(:leafIds)` + `(district_id, category_id, status)` index                                                 |
| Product search                             | `search_tsv @@ websearch_to_tsquery('simple', unaccent(:q))` OR `name % :q` (trigram), ranked; boosted by distance & stock |
| Eligible riders near shop                  | Redis `GEOSEARCH` on online riders (fast path) → filter in SQL by status/tier/cash limit/vehicle                           |
| Shop's pending orders                      | `(shop_id, status, placed_at desc)`                                                                                        |
| Ledger balance                             | `account_balances` row; full recompute job nightly compares Σ entries                                                      |

## 5. Migrations, seeding, backups

- **Migrations**: `prisma migrate dev` locally; `prisma migrate deploy` in CI/CD before new API version starts. Rules: expand → migrate data → contract (never drop/rename a column in the same release that stops using it).
- **Seed**: districts, service areas, full category tree + keywords (`packages/category-seed`), fee & commission defaults, a SUPER_ADMIN from env, demo shops/products for `local`/`staging` only.
- **Backups**: managed Postgres daily snapshots (≥ 14 days) + point-in-time recovery (WAL) 7 days; weekly logical dump to a different provider/bucket; quarterly restore drill.
- **DB roles**: `app_rw` (no DDL, no UPDATE/DELETE on ledger_*/audit_logs/order_events/delivery_events), `migrator` (DDL), `readonly_analytics` (replica).

## 6. Data retention

| Data                        | Retention                                                                                                                    |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Orders, order_items, ledger | Indefinite (financial records; minimum required by tax law)                                                                  |
| location_pings              | 90 days                                                                                                                      |
| KYC documents               | While account active + 1 year after closure, then delete files, keep hashes                                                  |
| Proof photos                | 180 days unless linked to an open ticket                                                                                     |
| Notifications               | 90 days                                                                                                                      |
| Deleted user                | Anonymise PII within 30 days; keep order/ledger rows with anonymised user                                                    |
| Uploads never completed     | 1 hour: row marked REJECTED and incoming bytes deleted by the hourly cleanup (photos queued for the worker are kept) — D-092 |
