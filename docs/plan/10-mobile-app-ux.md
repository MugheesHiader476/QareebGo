# 10 — Mobile App UX (rural-first)

## 0. From the web template to a real app (read this first)

The current QareebGo design is a **website template** (Next.js + Tailwind + Preline UI).
The product is an **Android app**. These are different technologies:

|                                                  | Web template (today)      | Android app (what we ship)                              |
| ------------------------------------------------ | ------------------------- | ------------------------------------------------------- |
| Runs in                                          | A browser                 | Natively on the phone (React Native)                    |
| UI building blocks                               | HTML `div`, `button`, CSS | Native `View`, `Text`, `Pressable`, `FlatList`          |
| Preline UI (dropdowns, drawers, accordions)      | Works                     | **Does not work** — it needs a browser DOM              |
| Tailwind classes                                 | Tailwind CSS v4           | NativeWind (Tailwind classes compiled to native styles) |
| Phone features (push, GPS in background, camera) | Limited                   | Full access                                             |

**Decision (D-020):** the app is built natively with Expo/React Native, **not** by wrapping the
website in a WebView/Capacitor shell. Wrapped websites are slow on 2 GB phones, work poorly
offline, and can't reliably do loud order alerts, foreground location for riders, or
— all core to QareebGo. The web template is used as the **visual reference**:

1. **Design tokens** (task 0.7): colours, fonts, radii, spacing, shadows are moved out of
   `apps/web/app/globals.css` into `packages/design-tokens`, which the app (NativeWind theme) and the
   staff admin panel read.
2. **Component conversion**: each web pattern gets a native equivalent in `apps/mobile/components`:

| Web template piece                  | Native app version                                         |
| ----------------------------------- | ---------------------------------------------------------- |
| Top header + desktop nav links      | Bottom tab bar (Home, Categories, Basket, Orders, Account) |
| Preline location **dropdown**       | Bottom sheet with district/area list + "Use my location"   |
| Preline basket **offcanvas drawer** | Basket tab screen with sticky checkout button              |
| Preline sort **dropdown**           | Bottom sheet with radio options                            |
| Preline **accordion** (FAQ)         | Native collapsible rows (Reanimated layout animation)      |
| Hero section with big image         | Compact home banner card (smaller image to save data)      |
| Category chips row                  | Horizontal scroll of picture tiles                         |
| Product card grid (CSS grid)        | 2-column `FlashList` product cards with − qty + stepper    |
| Search input + filter bar           | Search screen with recent searches, filter bottom sheet    |
| Footer                              | Account tab (help, privacy, language, delete account)      |
| Hover effects                       | Pressed states + light haptics (no hover on phones)        |

3. **Customers, shopkeepers and riders only ever use the Android app.** Preline is used only in the
   staff admin panel (`apps/admin`, on a computer) and in the small legal-pages site Google Play
   requires (`apps/web`). The old demo pages in `apps/web` stay only as a design reference until the
   app's buyer screens are built (task 3.2), then task 6.4 replaces them with the legal pages.

## Modes

One Android app, three **account types**: Buyer, Shop owner, Rider — **one phone number = one
account type** (D-082). The first screen after language asks "How will you use QareebGo?" (Buyer /
Shop owner / Rider); the number is created as that type and always opens into that part of the app.
A number that already has another type is refused at login (the app offers "Continue as …" or
"Use another number"). There is no mode switcher. Each part has its own bottom tabs, icon and name
(one shared accent colour — D-080).

## 1. Design principles

1. **Urdu first.** Default language Urdu (RTL); English one tap away on the first screen and in settings. All strings via i18next; no hard-coded text. Numbers shown in Western digits (more familiar for prices) — configurable.
2. **Pictures + words.** Every category, action and status has an icon/photo _and_ a short label. Never icon-only.
3. **Big and few.** Touch targets ≥ 48 dp (primary actions 56 dp, full width). Max one primary action per screen. Body text ≥ 16 sp; honour system font scale.
4. **Minimal typing.** Phone number + password (D-089, no SMS), GPS pin + landmark, pickers, steppers, master catalog, voice input (R2).
5. **Always tell status.** Order timeline with plain words ("Shop is packing your order"), colours + icons, and a phone button to call shop/rider.
6. **Forgiving.** Undo for remove-from-basket, confirmation for destructive actions, clear error messages in Urdu with "Try again".
7. **Works on bad networks.** Skeletons not spinners, cached data shown immediately with "updated 5 min ago", retries with backoff, offline banner, queued actions where safe (stock toggles, location pings).
8. **Cheap phones.** FlashList for lists, images 200/400 px WebP thumbnails, no heavy animations, no maps unless needed, Hermes, JS bundle < 6 MB.
9. **Familiar patterns.** WhatsApp-like lists and bottom tabs, Daraz/Foodpanda-like product cards.
10. **Trust signals.** "Verified shop ✓" / "Verified rider ✓" badges, rider photo and number plate, OTP explanation ("Give this code only when you receive your parcel").

### Visual system

- Colours, radii, spacing and font sizes come from `packages/design-tokens` (extracted from the web template's `globals.css`), so the app matches the chosen design. Logo and icons from `packages/brand`.
- ~~Mode accents: Buyer = brand green, Shop = blue, Rider = orange.~~ Superseded by D-080 (one accent).
- **Emerald & Saffron (D-091, supersedes D-090 colours):** deep emerald `#0B4D3B` header bands on Buyer Home, Shop Orders and Rider Jobs only; action `#0E7A5F`; saffron `#E8A33D` only as a fill/mark (basket count, new order, cash on delivery, rider Go online); warm ivory canvas `#FBF8F1`; success `#247A4D`.
- **Redesign 2026-12 (D-090):** one accent (`#0F766E`) for actions, one deep anchor panel (`#094642`) per screen at most, flat hairline groups (no shadows except overlays), 48 dp minimum targets, title 28 / section 20 / money 34. Mobile palette lives in `apps/mobile/src/theme.ts`.
- Status colours: pending = amber, in progress = blue, done = green, problem = red — always paired with an icon & word.
- Fonts: Noto Naskh Arabic (Urdu UI), Inter (English). Line height for Urdu ≥ 1.6.

## 2. Navigation map

```
Onboarding: Language → Welcome (buy / sell / deliver) → Phone + password (log in or new account) → recovery code (new accounts, shown once) → Name → Location (GPS + landmark) → Home. Forgot password: recovery code or staff reset code. SMS-era accounts: Set a password (no skip). Account → Login & security: change password, new recovery code.

BUYER tabs:      Home | Categories | Basket (badge) | Orders | Account
SHOP tabs:       Orders (badge) | Products | Earnings | Shop
RIDER tabs:      Jobs (online toggle) | Active job | Earnings | Account
```

## 3. Screens

### 3.1 Common

| Screen              | Key elements                                                                                                                                                                                                                       |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Language picker     | Two huge buttons "اردو" / "English"                                                                                                                                                                                                |
| Phone + password    | +92 prefix fixed, numeric keypad; Log in / New account tabs; password with show/hide; "Forgot password?"; ACCOUNT_TYPE_MISMATCH → "Continue as …" (D-089)                                                                          |
| Recovery code       | Shown once, large, screenshots blocked (FLAG_SECURE), "I have written it down" before continuing                                                                                                                                   |
| Forgot password     | Phone + recovery code (or staff reset code) + new password; how to get staff help                                                                                                                                                  |
| Location            | "Use my location" (GPS) → map pin confirm → landmark text (required, with examples) → saved                                                                                                                                        |
| Account             | Name, phone, account type; permissions (location, notifications, camera — status + allow / open settings); notifications, sound & alerts, addresses (buyers), language; help, privacy, terms, app version; log out, delete account |
| Forced update       | When API returns 426                                                                                                                                                                                                               |
| Notifications inbox | Grouped by day                                                                                                                                                                                                                     |

### 3.2 Buyer

| Screen         | Key elements                                                                                                                                                                                                               |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home           | Location bar (district/area), search bar (with mic R2), category picture grid (2×4, "More"), nearby open shops carousel, popular products, re-order last basket                                                            |
| Categories     | Department list with pictures → sub-category chips → product grid                                                                                                                                                          |
| Product list   | 2-column cards: photo, name, unit, price (strike-through), shop + distance, `+` button that becomes a − qty + stepper; filters sheet (price, in-stock, shop); sort                                                         |
| Product detail | Photo carousel, price, unit, shop card (verified, rating, distance, call), description, similar items, sticky "Add to basket"                                                                                              |
| Shop page      | Cover, verified badge, open/closed, hours, rating, categories, products                                                                                                                                                    |
| Basket         | Single-shop basket; lines with steppers; unavailable lines flagged; delivery fee & ETA from quote; "Change shop?" dialog when adding from another shop                                                                     |
| Checkout       | Address card (change), delivery estimate, payment "Cash on delivery" (selected), note, total breakdown, big "Place order" — disabled while quoting                                                                         |
| Order placed   | Success animation (light), order no., "Track order"                                                                                                                                                                        |
| Order tracking | Timeline (Placed → Accepted → Packed → Rider on the way → Delivered), rider card (photo, name, vehicle no., call), map when picked up, **delivery code** card, **chat with the shop** (D-084), cancel (when allowed), help |
| Order history  | List with status chips; re-order                                                                                                                                                                                           |
| Rate order     | Stars for shop & rider, quick tags ("Fast", "Polite", "Fresh"), optional comment                                                                                                                                           |
| Report problem | Category tiles, photo, text                                                                                                                                                                                                |

### 3.3 Shop

| Screen                                         | Key elements                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open your shop (wizard, 6 steps with progress) | 1 Shop info → 2 Location at shop (GPS check) → 3 Shop front photo → 4 CNIC front/back (camera with frame overlay) → 5 Selfie with CNIC → 6 Payout account → Review & submit                                                                                                                                             |
| Verification status                            | Pending (expected time), Needs info (what to fix, button), Rejected (reason, re-apply date), Approved (celebration → add first product)                                                                                                                                                                                 |
| Orders                                         | Tabs: New (ringing, accept/reject big buttons, countdown) / Preparing / Ready / Out / Done. New-order screen takes over full screen with sound until acted on                                                                                                                                                           |
| Order detail (shop)                            | Items checklist to pack, buyer first name + area + distance, call buyer, "Packed" → "Request rider" sheet (pre-filled parcel details: packages, weight, size, fragile, declared value, optional bonus) or "I'll deliver" → status of search → rider card + **pickup code** big display; **chat with the buyer** (D-084) |
| Products                                       | Search, filter by status, each row: photo, name, price (tap to edit inline), in-stock switch                                                                                                                                                                                                                            |
| Add product                                    | Step 1: search master catalog / scan barcode / type name → Step 2: category suggestion cards (3) + "Something else" → Step 3: price, unit, stock, photo → Save. Target < 60 s                                                                                                                                           |
| Earnings                                       | This week: sales, commission, net; payouts list; statements                                                                                                                                                                                                                                                             |
| Shop settings                                  | Open/closed big toggle, hours, holiday mode, auto-accept, delivery mode, payout account (change → re-verify)                                                                                                                                                                                                            |

### 3.4 Rider

| Screen                  | Key elements                                                                                                                                                                                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Become a rider (wizard) | Vehicle class (picture cards: bike / loader rickshaw / pickup) → vehicle details & photos → CNIC → licence → selfie → emergency contact → (guarantor optional) → submit                                                                                                                           |
| Jobs (home)             | Huge Online/Offline switch; cash-in-hand bar with limit; when online: "Waiting for jobs…" + incoming **job offer card** full-screen with sound & vibration: shop name & distance, drop area & distance, size/weight icon, **You earn PKR X**, **Collect PKR Y**, 45 s ring, Accept (big) / Ignore |
| Active job              | Step cards: 1 Go to shop (Navigate → Google Maps, Call shop, "I've arrived") → 2 Pick up (enter pickup code, take parcel photo) → 3 Go to buyer (Navigate, Call buyer) → 4 Hand over (collect PKR Y, enter buyer code, photo) → Done. "Problem?" button on each step                              |
| Buyer not available     | Call buttons (logged), wait timer, then "Return to shop"                                                                                                                                                                                                                                          |
| Earnings                | Today/week, jobs list, cash to deposit, deposit instructions + submit deposit (amount, method, reference, screenshot), payout history                                                                                                                                                             |

## 4. Offline & network behaviour

| Feature              | Offline behaviour                                                                                                                               |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Browsing             | Show cached home/categories/products (TanStack Query persisted, 24 h) with "offline" banner                                                     |
| Basket               | Fully local (Zustand + MMKV)                                                                                                                    |
| Place order          | Requires network; button disabled with message; retries are safe (Idempotency-Key generated once per checkout attempt)                          |
| Shop stock toggles   | Queued and replayed in order                                                                                                                    |
| Rider location       | Buffered (max 500 points) and uploaded when back online                                                                                         |
| Rider pickup/deliver | Requires network for OTP check; if offline at drop → show "Move to better signal" + ops phone; R2: offline OTP verification using a signed code |
| Images               | Disk cache; low-data mode setting loads thumbnails only                                                                                         |

## 5. Notifications UX (Android channels)

| Channel            | Importance              | Sound                     |
| ------------------ | ----------------------- | ------------------------- |
| `orders_shop`      | MAX, full-screen intent | custom loud ring, repeats |
| `job_offers_rider` | MAX                     | custom ring + vibration   |
| `order_updates`    | HIGH                    | default                   |
| `promotions` (R2)  | LOW                     | none                      |

Request `POST_NOTIFICATIONS` permission with a pre-prompt explaining why (Android 13+).
Battery-optimisation guidance screen for shops/riders (some Android skins kill background apps) with device-specific instructions.

## 6. Performance budget

| Metric                                  | Budget (on a 2 GB RAM Android 8 device) |
| --------------------------------------- | --------------------------------------- |
| Cold start to interactive home (cached) | < 3 s                                   |
| Home data on first load (3G)            | < 4 s                                   |
| AAB download size                       | < 30 MB                                 |
| JS bundle                               | < 6 MB                                  |
| Memory                                  | < 250 MB                                |
| Product list scroll                     | 60 fps target, no blank cells after 1 s |

## 7. Accessibility & literacy

- Screen reader labels on all controls (TalkBack), Urdu labels.
- Voice-over of order status (R2, text-to-speech button on tracking screen).
- Never rely on colour alone. Avoid jargon ("KYC" → "Shanakht ki tasdeeq / Identity check").

## 8. Web pages (Play Store requirement only)

There is no web version of QareebGo. `apps/web` only serves the public links Google Play requires:
privacy policy, terms, account deletion, support contact, and a "Get it on Google Play" page (task 6.4).
