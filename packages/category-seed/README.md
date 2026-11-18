# @qareebgo/category-seed

The QareebGo category tree and search words (docs/plan/07 §1), task 2.1.

- **`categories.json`** — the reviewed source: 16 departments → 63 categories → 154 leaves. Every node
  has English, Urdu and Roman-Urdu names; leaves have a size class (S/M/L/XL → bike/rickshaw/pickup),
  an optional required vehicle, a `restricted` flag (every product is reviewed by staff) and at least
  10 search words in English, Urdu and Roman Urdu.
- Not sold at all (owner decision D-045): LPG/gas cylinders, meat & poultry, veterinary medicines.
- Restricted: common medicines, first aid, pesticides.

## How it flows

1. Edit `categories.json` (or, after launch, edit categories in the admin panel).
2. `pnpm --filter @qareebgo/api db:seed` adds new categories and words to the database. It never
   overwrites rows that already exist, so admin changes are safe.
3. Each release: `pnpm --filter @qareebgo/api categories:export` writes the database tree back to
   `categories.json` so git matches production.

`pnpm --filter @qareebgo/category-seed test` checks the structure (unique slugs, 3 levels, ≥ 10 words
per leaf, no excluded items, only the agreed restricted leaves, XL items need a pickup) and that an
export rebuilds the identical file.

Urdu names must be checked by a native reader (the owner) before launch.
