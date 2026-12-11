# 06 — API Specification

Base URL: `https://api.<domain>/v1`. JSON, UTF-8. OpenAPI is generated from code
(`/v1/openapi.json`, disabled publicly in prod) and turned into `packages/api-client`.

## 1. Conventions

| Topic       | Rule                                                                                                                                                                                                                                                       |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth        | `Authorization: Bearer <access>`; `@Public` routes listed below                                                                                                                                                                                            |
| IDs         | UUID strings                                                                                                                                                                                                                                               |
| Money       | integer paisa fields `*_paisa`; clients format with `formatPKR()` from `packages/shared`                                                                                                                                                                   |
| Time        | ISO-8601 UTC; clients display in `Asia/Karachi`                                                                                                                                                                                                            |
| Language    | `Accept-Language: ur` or `en` → localised category names, error messages                                                                                                                                                                                   |
| Pagination  | cursor-based: `?limit=20&cursor=<opaque>` → `{ items, nextCursor }` (max limit 50)                                                                                                                                                                         |
| Idempotency | `Idempotency-Key` header **required** on `POST /orders`, `POST /deliveries/:id/accept`, payout & deposit creation, refunds                                                                                                                                 |
| Errors      | `{ "error": { "code": "ORDER_NOT_CANCELLABLE", "message": "localised text", "details": {...}, "requestId": "..." } }` with proper HTTP status (400 validation, 401, 403, 404 for both not-found and not-yours, 409 state conflict, 422 business rule, 429) |
| Versioning  | URL `/v1`; breaking change ⇒ `/v2`. App sends `X-App-Version`; API returns `426` + `minVersion` if too old (forced update screen)                                                                                                                          |
| Rate limits | Headers `RateLimit-*`; Cloudflare edge + Redis per user/IP                                                                                                                                                                                                 |
| Request ID  | `X-Request-Id` echoed; logged everywhere                                                                                                                                                                                                                   |

## 2. Endpoints

### Auth (`@Public` except where noted)

| Method | Path                                    | Notes                                                                                                                                                                     |
| ------ | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/auth/register`                        | `{phone, password, accountType, device}` → tokens + one-time `recoveryCode` (D-089)                                                                                       |
| POST   | `/auth/login`                           | `{phone, password, accountType?, device}` → tokens; 401 `INVALID_CREDENTIALS`, 409 `ACCOUNT_TYPE_MISMATCH` (after the right password), 429 `LOGIN_LOCKED`                 |
| POST   | `/auth/password/reset`                  | `{phone, code, newPassword, device}` — recovery code or staff reset code → tokens + new `recoveryCode`                                                                    |
| POST   | `/auth/password`                        | `{currentPassword?, newPassword}` (signed in; first password needs none)                                                                                                  |
| POST   | `/auth/recovery-code`                   | `{password}` → new `recoveryCode`                                                                                                                                         |
| POST   | `/auth/otp/request`, `/auth/otp/verify` | removed (D-089): always 426 `UPGRADE_REQUIRED` for old app builds                                                                                                         |
| POST   | `/auth/refresh`                         | `{refreshToken}` → rotated pair                                                                                                                                           |
| POST   | `/auth/logout`                          | auth; revokes current session                                                                                                                                             |
| GET    | `/me`                                   | profile, roles, capabilities, shop/rider summary                                                                                                                          |
| PATCH  | `/me`                                   | name, preferred_lang                                                                                                                                                      |
| PUT    | `/me/device`                            | update FCM token / app version                                                                                                                                            |
| POST   | `/me/delete`                            | account deletion: body `{ confirm: 'DELETE', password }` (password required — R-01, D-093; 5 tries / 15 min); blocks if open orders / unpaid balance; otherwise anonymise |

### Geo & addresses

| GET | `/districts` | live districts (`@Public`) |
| GET | `/geo/resolve?lat&lng` | which district / service area a point is in |
| GET/POST/PATCH/DELETE | `/me/addresses[/:id]` | |

### Catalog & browsing (`@Public`, cached)

| GET | `/categories?districtId` | full tree with product counts (ETag, cache 10 min) |
| GET | `/home?districtId&lat&lng` | tiles, nearby shops, popular products (one call = one screen) |
| GET | `/shops?districtId&lat&lng&categoryId&cursor` | nearby, open first |
| GET | `/shops/:id` | shop + categories it sells |
| GET | `/products?districtId&categoryId&shopId&q&sort&cursor` | sort: `nearest`,`price_asc`,`price_desc`,`popular` |
| GET | `/products/:id` | |
| GET | `/search/suggest?q&districtId` | instant suggestions (products, categories, shops) |

### Buyer orders

| POST | `/checkout/quote` | `{shopId, items:[{productId, qty}], addressId, fulfilment}` → re-priced lines, unavailable items, delivery fee, required vehicle, ETA, `quoteId` |
| POST | `/orders` | `{quoteId, paymentMethod:"COD", note}` + Idempotency-Key |
| GET | `/orders?role=buyer&cursor` | |
| GET | `/orders/:id` | full detail incl. timeline, rider card, delivery OTP (buyer only) |
| POST | `/orders/:id/cancel` | allowed until `READY_FOR_PICKUP` |
| POST | `/orders/:id/reviews` | `{shop:{stars,tags,comment?}, rider?:{stars,tags}}` once, within 7 days of delivery |
| GET | `/orders/:id/after-sales` | can rate / complain; my rating; complaint id |
| POST | `/orders/:id/tickets` | complaint within 24 h of delivery → order DISPUTED · GET/POST `/tickets/:id(/messages)` |
| GET | `/shops/:id/reviews` | public, first names only |
| POST | `/orders/:id/tickets` | report a problem (with photo) |

### Shop onboarding & management

| POST | `/shop/onboarding` | create draft shop + verification request — sent at the wizard's location step with name, type, landmark and GPS (D-050) |
| PATCH | `/shop/onboarding` | update draft fields: shop details, hours, CNIC (encrypted + HMAC), name on CNIC, date of birth, payout account (only DRAFT / NEEDS_INFO) |
| PUT | `/shop/onboarding/documents` | `{docType, fileId, capturedLat?, capturedLng?, capturedAt?}` attach / replace one KYC photo (D-050) |
| POST | `/shop/onboarding/reapply` | after REJECTED + 7 days: new attempt (new verification row) |
| POST | `/files/upload-url` | `{purpose, mime, sizeBytes}` → `{fileId, url, headers}` (presigned PUT) |
| POST | `/files/:id/complete` | server verifies upload |
| POST | `/shop/onboarding/submit` | 422 `VERIFICATION_INCOMPLETE` (`details.missing`), `UNDERAGE`, `SHOP_PHOTO_LOCATION`; 403 `CNIC_BLOCKED`; 409 `CNIC_IN_USE` |
| GET | `/shop` | my shop + verification status |
| PATCH | `/shop` | `{isOpen?, hours?, deliveryMode?, minOrderPaisa?, maxDeliveryKm?}` — pause switch + working hours decide when the shop takes orders (D-056). Auto-accept is not built |
| GET | `/shop/products?status&q&cursor` | |
| POST | `/shop/products` | create (status ACTIVE or PENDING_REVIEW) |
| PATCH | `/shop/products/:id` | price, stock, hide |
| POST | `/shop/products/bulk-stock` | `[{id, inStock}]` quick toggles |
| DELETE | `/shop/products/:id` | archive |
| POST | `/catalog/suggest-category` | `{text, description?, barcode?}` → `{suggestionId, source, masterProduct, suggestions[≤3]}` (approved shops; D-051) |
| GET | `/catalog/master-products?q&barcode&categoryId` | pick a template |
| GET | `/shop/orders?tab&cursor` | tabs `new, preparing, ready, out, done`; each order lists the `actions` allowed now |
| POST | `/shop/orders/:id/accept` | `{prepMinutes}` |
| POST | `/shop/orders/:id/reject` | `{reasonCode}` |
| POST | `/shop/orders/:id/ready` | marks packed |
| POST | `/shop/orders/:id/request-rider` | `{packagesCount, estWeightKg, sizeClass, isFragile, vehicleClass?, declaredValuePaisa?, bumpPaisa, cashToCollectPaisa}` → creates delivery & starts dispatch (once accepted: CONFIRMED or READY). `cashToCollectPaisa` 0 = buyer pays the shop directly (D-067); 422 `CASH_TOO_HIGH` |
| POST | `/shop/orders/:id/self-deliver` | shop delivers; same OTP handover |
| POST | `/shop/orders/:id/dispatch/retry` | after `NO_RIDER_FOUND`, optionally with higher bump |
| POST | `/shop/orders/:id/dispatch/cancel` | stop searching (then deliver yourself or ask again) |
| GET | `/shop/money` | balance owed to QareebGo, this week, bills, where to pay, cash still with riders (M5, D-074) |
| GET | `/shop/bills/:id` | weekly bill with its order lines |
| POST | `/shop/bills/:id/pay` | `{method, referenceNo, proofFileId?}` — staff confirm |
| POST | `/shop/orders/:id/rider-cash` | the rider brought the collected cash back |
| GET | `/shop/tickets` · `/shop/tickets/:id` · POST `/shop/tickets/:id/messages` | complaints about my orders |

### Rider

| POST | `/rider/onboarding` / PATCH / PUT `/documents` / `/submit` / `/reapply` | like shop; documents CNIC front/back, selfie with CNIC, **driving licence (all vehicles)**, registration book, vehicle photo; emergency contact |
| GET | `/rider` | profile, tier, cash-in-hand, limits |
| POST | `/rider/availability` | `{online: true}` → 422 `CASH_LIMIT_EXCEEDED` / `NOT_APPROVED` |
| POST | `/rider/location` | `{points:[{lat,lng,accuracyM,speedMps,at}]}` batched (≤ 500); only while ONLINE / ON_JOB → 409 `NOT_ONLINE` |
| GET | `/rider/offers` | currently open offers (fallback when socket is down) |
| POST | `/deliveries/:id/accept` | Idempotency-Key; 409 `OFFER_TAKEN` if lost |
| POST | `/deliveries/:id/decline` | `{reasonCode?}` — free |
| POST | `/deliveries/:id/drop` | `{reasonCode}` give an accepted job back before pickup → strike, search restarts |
| POST | `/deliveries/:id/arrived-pickup` | |
| POST | `/deliveries/:id/pickup` | `{code, photoFileId, lat, lng}` → order OUT_FOR_DELIVERY; 409 `NOT_PACKED`, 422 `CODE_INVALID`, 429 `CODE_LOCKED` |
| POST | `/deliveries/:id/arrived-drop` | starts wait timer |
| POST | `/deliveries/:id/deliver` | `{code, photoFileId, cashCollectedPaisa, lat, lng}` — buyer's code (D-057/D-068), within 200 m of the pin (422 `TOO_FAR_FROM_DROP`), cash exactly as asked (422 `CASH_MISMATCH`) |
| POST | `/deliveries/:id/fail` | `{reasonCode, note?, photoFileId?}` → return-to-shop flow; "buyer unreachable" only after 10 min at the drop and 2 logged calls (422 `WAIT_FOR_BUYER`) |
| POST | `/deliveries/:id/returned` | `{code, lat, lng}` — shop's return code → order RETURNED (stock back) |
| POST | `/deliveries/:id/call-log` | log call button tap |
| GET | `/rider/jobs/active` · `/rider/jobs/:id` | current job (buyer phone/pin only while active) |
| GET | `/rider/jobs?cursor` | history |
| GET | `/rider/earnings` | |
| POST | `/rider/cash-deposits` | `{amountPaisa, method, referenceNo, proofFileId}` — M5, depends on Q-10 |

### Notifications

| GET | `/notifications?cursor` | |
| POST | `/notifications/read` | `{ids}` or `{all:true}` |
| POST | `/notifications/ack` | `{notificationId}` — app confirms a push was displayed; cancels the second ring and staff alert |

### Admin (`/admin/*`, admin token, permission-checked, audited)

| Area           | Endpoints                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Verification   | `GET /admin/verifications?status&districtId`, `GET /admin/verifications/:id`, `POST .../:id/claim`, `POST .../:id/approve`, `.../reject`, `.../needs-info`, `POST .../:id/reveal-cnic` (audited), `GET .../:id/documents/:documentId/image` (watermarked JPEG, audited — replaces view-url, D-048)                                                                                                                                                                                                                                               |
| Users          | `GET /admin/users?q`, `POST /admin/users/:id/suspend` / `ban` / `reinstate`                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Shops / riders | list, detail, suspend, set commission override, set tier/limits                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Catalog        | `GET/POST /admin/categories`, `PATCH /admin/categories/:id` (switch off instead of delete), `GET /admin/categories/:id/keywords`, `POST/DELETE /admin/category-keywords`, `GET /admin/keyword-candidates`, `POST .../:id/approve` · `reject`, `GET/POST /admin/master-products`, `PATCH /admin/master-products/:id`, `POST /admin/master-products/import` (≤ 200 CSV rows per call), `GET /admin/products/review-queue?kind=pending\|flagged`, `POST /admin/products/:id/approve` · `reject` · `recategorise`                                    |
| Orders         | `GET /admin/orders?status&stuck=true`, `GET /admin/orders/:id` (incl. delivery: offers log, proofs, calls, GPS trail), `POST .../cancel`, `POST /admin/deliveries/:id/assign {riderId, reason}`, `POST .../redispatch {reason, bumpPaisa}`; riders: `GET /admin/riders`, `/admin/riders/map`, `/admin/riders/:id`, `PATCH /admin/riders/:id {status?, trustTier?, reason}`, `POST /admin/riders/:id/strikes`; prices: `GET/POST /admin/fee-rules`, `POST /admin/fee-rules/preview`; rider applications: `GET /admin/verifications?subject=RIDER` |
| Tickets        | list, detail, reply, resolve (with optional adjustment)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Finance        | `GET /admin/cash-deposits?status`, `POST .../:id/verify                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | reject`, `POST /admin/payouts/generate {period}`, `POST /admin/payouts/:id/approve | mark-paid`, `GET /admin/reports/commission?from&to&districtId`, `GET /admin/reports/reconciliation` |
| Config         | `GET/PUT /admin/settings`, CRUD commission & fee rules, districts & service areas                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Audit          | `GET /admin/audit-logs?entity&actor`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

### Health

`GET /health/live` (process up), `GET /health/ready` (DB + Redis reachable) — used by load balancer.

## 3. Realtime (Socket.IO, namespace `/rt`)

Connect with `auth: { token }`. Server joins the socket to rooms automatically:
`user:{userId}`, `shop:{shopId}` (if shop active), `rider:{riderId}` (if rider active), and
`order:{orderId}` on `subscribe:order` after an access check.

A connection lives only as long as its login: the server re-checks the session every 60 s and closes the
socket when the access token expires or the session is ended (logout everywhere, password change/reset,
ban, account deletion). The app then refreshes its token and reconnects, or signs out (D-092).

| Event (server → client)  | Payload                                                                                                             | Who           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- | ------------- |
| `order.updated`          | `{orderId, status, at}`                                                                                             | buyer, shop   |
| `order.new`              | `{orderId, orderNo, total, itemsCount}`                                                                             | shop          |
| `delivery.offer`         | `{deliveryId, riderFeePaisa, cashToCollectPaisa}` — hint; the app reads `GET /rider/offers` (to `user:{id}`, D-072) | rider         |
| `job.updated`            | `{orderId, deliveryId, status}` — the rider's job changed                                                           | rider         |
| `delivery.offer.revoked` | `{deliveryId, reason:"TAKEN"                                                                                        | "CANCELLED"}` | rider |
| `delivery.assigned`      | `{orderId, rider{name, photoUrl, vehicleNo, vehicleClass, phone}}`                                                  | buyer, shop   |
| `rider.location`         | `{orderId, lat, lng, at}` (throttled to 1 / 5 s)                                                                    | buyer, shop   |
| `notification`           | `{id, title, body, data}`                                                                                           | all           |

Client → server: `subscribe:order {orderId}`, `unsubscribe:order`, `rider:location {lat,lng,...}` (alternative to REST batch).

Events are **hints**: clients refetch the resource over REST after receiving them, so a missed event never corrupts state.

## 4. Webhooks in (R2)

`POST /webhooks/jazzcash`, `/webhooks/easypaisa`, `/webhooks/sms-dlr` — signature verified, idempotent on provider txn id, raw body stored.
