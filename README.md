# inventory-master-catalog

**Use this as a master copy — no changes unless verified, with proofs attached to the change request (CR).**

This is the verified master catalog for Z Smoke Shop's inventory tools. It holds
product info, images, and a source URL for verification, plus the steps to
extract, verify, and update it (see `VERIFICATION.md`).

## What's in here now

**Foger** — verified from https://fogervapes.com/flavor-finder/ on Dec 1, 2026.

| Series | Flavors |
| --- | ---: |
| Switch Pro Kit | 91 |
| Switch Pro Pod | 96 |
| Bit 35K | 30 |
| Switch Pro Battery (charging device, not a flavor) | 1 |
| **Total listed items** | **218** |
| **Total flavors** | **217** |

- `data/foger/catalog.json` — one row per product: entityId, series, flavor name,
  full flavor profile, specs (puff count, nicotine, battery, e-liquid flavor),
  `sourceUrl` (the product's own page on fogervapes.com, copied from the feed,
  never constructed), `imageUrl` (the original CDN URL), and `imageFile`
  (the stored image in `images/`).
  SHA-256: `b07d88eebb122b825280a481251131dd10be2ebb2a007d71f8f39a8eb1a05b32`
- `data/foger/catalog.csv` — the same 218 rows as a UTF-8 CSV.
- `data/foger/images-manifest.json` — per product: CDN image URL, stored file,
  SHA-256 and byte size of the stored image, and a note where there is no image.
- `images/` — 217 product photos, downloaded once from the CDN and converted
  to WebP (2.9 MB total). One product has no photo in the feed:
  **Pink & Blue (Switch Pro Kit)** — its tile uses an initials fallback.
  No image was invented for it.
- `docs/` — the no-cost shelf-count site (GitHub Pages). Minimal Count page
  (flavor, On Shelf / To Order steppers, search, line filters, progress,
  Copy Order, CSV export; counts live only in the visitor's browser and all
  start at 0 — no live shop counts are in this repo) and a separate Verify
  Data view (photo, flavor profile, specs, per-product source link).

## File layout

```text
inventory-master-catalog/
├── README.md                     # this file
├── VERIFICATION.md               # how to extract, verify, and update
├── data/
│   └── foger/
│       ├── catalog.json          # master catalog (218 rows)
│       ├── catalog.csv           # same rows as CSV
│       └── images-manifest.json  # image hashes + notes
├── images/                       # 217 WebP product photos
└── docs/                         # GitHub Pages site
    ├── index.html                # shelf-count tool (catalog embedded)
    ├── catalog.json / catalog.csv
    └── assets/img/               # same 217 photos, slug-named
```

## How to verify

See `VERIFICATION.md`. In short: re-pull the fogervapes.com storefront
GraphQL feed, count Kit / Pod / Bit / Battery, and compare against
91 / 96 / 30 / 1. To re-check a single product, open its `sourceUrl` from
`catalog.json` and compare the flavor profile, specs, and photo with the
row and with `images/<slug>.webp`.

## How to deploy ($0)

GitHub Pages, from this repo — no hosting cost, no server:

1. On GitHub: Settings → Pages → Build and deployment → Source:
   **Deploy from a branch**, Branch **main**, folder **/docs**. Save.
2. The site goes live at `https://shanthaneddula.github.io/inventory-master-catalog/`
   (usually within a minute or two of the first push).
3. Every push to `main` that changes `docs/` redeploys it automatically.

## Rules for changes

- Nothing in `data/`, `images/`, or `docs/` changes unless it has been
  verified against fogervapes.com and the proof is attached to the CR.
- Never invent a flavor, profile, spec, or image. If the feed has no image
  for a product, record that in `images-manifest.json` and use the
  initials fallback.
- Never commit live shop counts. Counts live in the browser only.
- A re-sync that changes the catalog must update `catalog.json`,
  `catalog.csv`, `images-manifest.json`, `images/`, and `docs/` together,
  and record the new counts and the new `catalog.json` SHA-256 in
  `VERIFICATION.md`.
