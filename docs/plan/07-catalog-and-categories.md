# 07 — Catalog, Categories & Search

Shopkeepers should never have to _understand_ a category tree. The platform owns
the tree; the app **suggests** the category and the shopkeeper only confirms.

## 1. Category tree (owned by QareebGo)

- Max 3 levels: **Department → Category → Leaf**. Products attach to leaves only.
- Every node: English, Urdu, Roman-Urdu name, icon/picture, `default_size_class`,
  optional `requires_vehicle`, optional `commission_bps`, `is_restricted`.
- Source of truth: `packages/category-seed/categories.json` (reviewed in git) →
  seeded into DB → afterwards edited by `CATALOG` admins in the panel (changes are audited;
  the seed file is regenerated from DB export each release so git stays in sync).

### Initial departments (level 1) and examples of level 2

| #   | Department (EN / UR)                          | Level-2 examples                                                                                                                    | Default size |
| --- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| 1   | Grocery / کریانہ                              | Flour & rice, Pulses, Oil & ghee, Sugar/salt/spices, Tea & drinks, Biscuits & snacks, Packaged food, Dry fruits                     | S–M          |
| 2   | Fresh food / تازہ اشیاء                       | Vegetables, Fruits, Dairy & eggs, Bakery                                                                                            | S–M          |
| 3   | Household / گھریلو سامان                      | Cleaning & detergents, Kitchenware, Crockery, Plastic items, **Sewing & tailoring (needles, thread, buttons)**                      | S            |
| 4   | Personal care / ذاتی نگہداشت                  | Soap & shampoo, Cosmetics, Baby care, Hair care                                                                                     | S            |
| 5   | Health / صحت                                  | OTC & first aid (restricted), Medical devices                                                                                       | S            |
| 6   | Clothing & shoes / کپڑے اور جوتے              | Unstitched fabric, Men, Women, Kids, Shoes, Shawls                                                                                  | S–M          |
| 7   | Mobiles & electronics / موبائل اور الیکٹرانکس | Phones, Chargers & cables, Batteries & torches, LED lights, **Solar (panels, inverters)**                                           | S–L          |
| 8   | Home appliances / گھریلو برقی آلات            | Fans, Irons, Kitchen appliances, Air coolers (L), Washing machines (L), **Refrigerators & freezers (XL → PICKUP)**, UPS & batteries | M–XL         |
| 9   | Furniture / فرنیچر                            | Charpai, Chairs, Tables, Beds, Cupboards                                                                                            | L–XL         |
| 10  | Hardware & building / ہارڈویئر اور تعمیرات    | Tools, Electrical, Sanitary, Paint, Cement & steel (XL), Pipes                                                                      | S–XL         |
| 11  | Agriculture / زراعت                           | Seeds, Fertiliser (50 kg bags → L), Pesticides (restricted), Farm tools, Irrigation                                                 | M–XL         |
| 12  | Livestock / مویشی                             | Animal feed (wanda, khal), Poultry supplies                                                                                         | L            |
| 13  | Stationery & school / اسٹیشنری                | Notebooks, Books, Bags, Uniforms                                                                                                    | S            |
| 14  | Kids & toys / بچوں کی چیزیں                   | Toys, Prams                                                                                                                         | S–M          |
| 15  | Bike & auto / بائیک اور گاڑی                  | Spare parts, Tyres, Oil & lubricants, Helmets                                                                                       | S–M          |
| 16  | Other / دیگر                                  | Catch-all; items here are reviewed weekly to grow the tree                                                                          | M            |

The full leaf list (~150 leaves) and keyword dictionary are produced in roadmap task 2.1.

**Not sold on QareebGo at all (owner, Q-09 → D-045):** LPG / gas cylinders, meat & poultry, veterinary medicines. These have no category, and their words are on the prohibited list, so such products are blocked.

### Size classes → vehicles

| Size | Guide                                                        | Vehicle  |
| ---- | ------------------------------------------------------------ | -------- |
| S    | fits in a shopping bag, < 5 kg                               | BIKE     |
| M    | fits in a bike box, < 15 kg                                  | BIKE     |
| L    | < 150 kg or bulky (cooler, fertiliser bags, washing machine) | RICKSHAW |
| XL   | > 150 kg or very large (fridge, freezer, furniture, cement)  | PICKUP   |

Order vehicle = max(size class of items, weight rule: total > 15 kg ⇒ ≥ RICKSHAW, > 300 kg ⇒ PICKUP),
or the category's `requires_vehicle` if stricter. Shop may upgrade (never downgrade) when requesting a rider.

## 2. Adding a product — suggestion pipeline

```mermaid
flowchart TD
    A[Shopkeeper input: name text / voice-to-text / barcode / photo R2] --> B{Barcode?}
    B -- match --> MP[Master product → category, photo, unit]
    B -- no --> N[Normalise text]
    N --> C[Search master_products trigram/FTS]
    C -- similarity ≥ 0.6 --> MP2[Offer master product + its category]
    C -- no --> D[Keyword scorer over category_keywords]
    D -- top score ≥ threshold --> S[Top 3 categories]
    D -- low --> L[LLM fallback, cached]
    L --> V{categoryId in active leaf allow-list?}
    V -- yes --> S
    V -- no --> T[Show category browser]
    S --> UI[3 big picture cards + Something else]
    UI --> F[Feedback logged: suggested vs chosen]
```

### 2.1 Text normalisation (`packages/shared/src/text/normalise.ts`)

- Lowercase, trim, collapse spaces, `unaccent` for Latin.
- Urdu/Arabic letter unification: `ي→ی`, `ى→ی`, `ك→ک`, `ه/ۃ→ہ` where applicable; remove diacritics (zer, zabar, pesh, tashdeed) and tatweel.
- Digits: Urdu/Arabic-Indic → ASCII.
- Strip units/quantities into separate fields (`1kg`, `500 ml`, `12 pcs`) — helps matching.
- Roman-Urdu fold rules (conservative): `aa→a`, `ee→i`, `oo→u`, `kh/q` kept, `w/v` equivalence — applied to both keywords and queries.
- Remove phone numbers/URLs (also blocks spam listings).

### 2.2 Keyword scorer

Score(category) = Σ over tokens of `max(similarity(token, term)) × weight`; take top 3.
Pure SQL with `pg_trgm` + small TS reranker. Must answer in < 50 ms.

### 2.3 LLM fallback (bounded and safe)

Used only when the deterministic steps are unsure (expected < 20 % of new names).

- Model: the smallest/cheapest current Claude model — `claude-haiku-5-5` at M2 time (env `LLM_MODEL`; looked up with the `claude-api` skill), effort `low`, structured JSON output, cached system prompt. Off unless `LLM_PROVIDER=anthropic` + `ANTHROPIC_API_KEY` (D-051).
- The model sees leaf categories as short codes (`C1…C154`); codes are mapped back and every id is checked against the active allow-list.
- Asked only when the keyword scorer is unsure: confidence = match strength × share of the typed words it recognised, threshold 0.33 (≈ 5 % of typical inputs in the test set).
- Input: normalised product name (≤ 120 chars) + optional description (≤ 200 chars), phone numbers/URLs stripped. The leaf list (id, EN, UR names) goes in the cached system prompt.
- Output: structured JSON `{ "suggestions": [{ "categoryId": "...", "confidence": 0-1 }] }` (max 3), parsed with Zod.
- **Validation:** every `categoryId` must exist in the active leaf allow-list, otherwise dropped. The model has no tools, no secrets, no user data, and its output is never rendered as HTML or executed — a prompt-injection attempt in a product name can at worst produce a wrong suggestion that the shopkeeper still has to confirm and that moderation can fix.
- Runs in the API with a 3 s timeout; on timeout/error → fall back to the category browser (never block the shopkeeper).
- Cache by normalised text (DB table `category_suggestion_cache`, 90 days) — the same "Dalda 1kg" is classified once.
- Rate limit 60 calls / shop / hour; global daily cost cap in `app_settings`; metrics: calls, cache hits, accept rate.

### 2.4 Learning loop

- Each product stores `category_source` and the suggestion log (`suggested_category_ids`, `chosen_category_id`).
- Weekly admin view: "Suggestions most often overridden" and "Products in Other" → one click adds a keyword to `category_keywords` or recategorises.
- Admin recategorisation of a product also adds the product's normalised name as a keyword candidate.

### 2.5 Master catalog

Pre-loaded common branded items (flour brands, oil, tea, soap, detergents, cold drinks, mobile accessories, fertiliser brands...) with photo, unit and category. Shopkeeper searches/scans → sets **price & stock only**. This is the single biggest win for speed and catalog quality; target 1,500 items at launch (sourced by the ops team from distributors; images must be own photos or licensed).

**Import format (M2):** CSV with a header row — `categorySlug` (leaf slug, required), `nameEn` (required), `nameUr`, `nameRoman`, `brand`, `unitLabel`, `barcode` (8–14 digits; a row with a known barcode updates that item), `sizeClass` (S/M/L/XL, default = category), `weightGrams`. Save from Excel as "CSV UTF-8". Import in the admin panel → Catalog → Master products; rows with errors are skipped and listed. A 129-item starter set (no barcodes — add them from the packs, never guess) is in `packages/category-seed/master-products.starter.csv` and is loaded by `db:seed`. Photos for master items: staff photo upload is a follow-up (D-053).

## 3. Moderation

| Rule                                                                                     | Action                                                 |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Category `is_restricted` (medicine & first aid, pesticides)                              | `PENDING_REVIEW`; shop may need extra licence document |
| Prohibited keyword list (weapons, drugs, counterfeit, adult, wildlife...) in EN/UR/Roman | Block with message                                     |
| Price outlier (> 5× or < 0.2× median for same master product)                            | Flag for review, still listed                          |
| Reports by buyers                                                                        | Review queue                                           |
| Photo checks (R2)                                                                        | Image moderation API for nudity/violence               |

## 4. Search

R1: PostgreSQL only.

1. Normalise the query exactly like product names.
2. Expand with synonyms: `search_synonyms(group_id, term, lang)` — e.g. {sugar, cheeni, چینی}, {flour, atta, آٹا}. Seeded with the keyword dictionary.
3. Candidates: FTS on `products.search_tsv` (`simple` config) ∪ trigram on `name`/`name_ur` ∪ products in categories whose keywords match.
4. Rank: `text_score × 0.4 + shop_rating × 0.3 + in_stock × 0.15 + distance_decay × 0.1 + popularity × 0.05`, where `shop_rating` is the smoothed shop score in `packages/shared/src/orders/shop-rank.ts` (D-099; was 0.5 / 0.2 / 0.2 / 0.05 / 0.05). Shop lists: open first, then shop rating, then distance.
5. Only `ACTIVE` products from `ACTIVE`, open shops within delivery range of the buyer's district.
6. `GET /search/suggest` is debounced (300 ms) on the client and cached 60 s per (query, district) in Redis.

Upgrade path (R3, when > 200k products or p95 > 300 ms): Meilisearch/Typesense fed from the outbox; Postgres stays the source of truth.
Voice search (R2): Android speech-to-text (on-device, `ur-PK`) → same query path.
