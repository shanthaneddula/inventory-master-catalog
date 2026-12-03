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
| Switch Pro Pod | 101 (96 at 5% + 5 at 0%, user-confirmed Dec 2, 2026) |
| Bit 35K | 30 |
| Switch Pro Battery (charging device, not a flavor) | 1 |
| **Total listed items** | **223** |
| **Total flavors** | **222** |

- `data/foger/catalog.json` — one row per product: entityId, series, flavor name,
  full flavor profile, specs (puff count, nicotine, battery, e-liquid flavor),
  `sourceUrl` (the product's own page on fogervapes.com, copied from the feed,
  never constructed), `imageUrl` (the original CDN URL), and `imageFile`
  (the stored image in `images/`).
  SHA-256: `9d86911caffa74728e07c31a50aba6078a7e8feb89b7a64ad519c344332fcc00` (was `b07d88eebb122b825280a481251131dd10be2ebb2a007d71f8f39a8eb1a05b32` before the Dec 2 0% addition)
- `data/foger/catalog.csv` — the same 223 rows as a UTF-8 CSV.
- `data/foger/images-manifest.json` — per product: CDN image URL, stored file,
  SHA-256 and byte size of the stored image, and a note where there is no image.
- `images/` — 217 product photos, downloaded once from the CDN and converted
  to WebP (2.9 MB total). One product has no photo in the feed:
  **Pink & Blue (Switch Pro Kit)** — its tile uses an initials fallback.
  No image was invented for it.

**Lost Mary** — added Dec 2, 2026 on branch `feat/lost-mary-ui` (preview only,
not yet in `docs/index.html`).

| Series | Flavors |
| --- | ---: |
| MT35000 Turbo | 51 |
| NERA Fullview 70K Kit | 16 |
| NERA Fullview 70K Pod | 19 |
| VIZ 55K | 20 |
| **Total Lost Mary items** | **106** |

- `data/lost-mary/catalog.json` — 106 rows, all 5% (50mg), entityIds 20001-20106.
  SHA-256: `ab730d2ce6862e5ed00bb1f769c558f0752c212de896e905be1604be2573ad31`
- `data/lost-mary/catalog.csv` — the same 106 rows as a UTF-8 CSV.
- `data/lost-mary/images-manifest.json` — no photos extracted yet; every entry
  is sha256 null / bytes 0 with the note "No direct CDN photo extracted yet;
  initials fallback active". The preview UI shows initials badges.
- No prices for Lost Mary anywhere in the source discussion — none are recorded.
- No 0% nicotine Lost Mary flavours were listed in the source — none are recorded.
  See `VERIFICATION.md` for the 45-vs-51 MT35000 count discrepancy (unreconciled).
- `docs/preview.html` — test-first preview with all three brands, brand pills,
  series sub-tabs, 3-Col / 1-Row layout toggle, counted items sinking to the
  bottom, Shelf=0 counting as filled. Test it on a phone before it replaces
  `docs/index.html`.


**Fifty Bar** — added Dec 3, 2026 on branch `feat/lost-mary-ui` (preview only,
not yet in `docs/index.html`).

| Series | Flavors | In stock | Sold out |
| --- | ---: | ---: | ---: |
| Air | 15 | 0 | 15 |
| Mini | 10 | 0 | 10 |
| DVRT | 11 | 11 | 0 |
| Black Series | 10 | 3 | 7 |
| White Series | 10 | 3 | 7 |
| Midnight Series | 10 | 6 | 4 |
| Texas Edition | 9 | 7 | 2 |
| Silver Series | 10 | 0 | 10 |
| Nixodine | 10 | 6 | 4 |
| X Fruitia | 20 | 10 | 10 |
| X Hidden Hills | 18 | 11 | 7 |
| X Humble | 11 | 2 | 9 |
| **Total Fifty Bar items** | **144** | **59** | **85** |

- `data/fifty-bar/catalog.json` — 144 rows, entityIds 40001-40144.
  SHA-256: `4ddd6788dff6f968c38189cb0dec46d699cf6841f9e54166e3f0d8743c7cae6a`
- `data/fifty-bar/catalog.csv` — the same 144 rows as a UTF-8 CSV.
- `data/fifty-bar/images-manifest.json` — no photos extracted yet; every entry
  is sha256 null / bytes 0 with the note "No direct CDN photo extracted yet;
  initials fallback active". The preview UI shows initials badges.
- Specs: 20K series 20,000 puffs / 800mAh / 18mL / 5%; Air 800mAh / 5% (no
  puff count or e-liquid shown); Mini 500mAh / 7mL / 5% (no puff count shown);
  DVRT 5% (no battery, e-liquid or puff count shown); Nixodine 20,000 puffs /
  800mAh / 18mL with nicotine recorded as "Not nicotine" — see VERIFICATION.md
  for the contradiction with the image alt text ("tobacco-free 6-methyl
  nicotine"), which is unresolved.
- No prices are recorded in the catalog (schema has no price field); site
  prices are in VERIFICATION.md. Only 11 rows have a verified sourceUrl;
  the other 133 are empty because product slugs cannot be reliably guessed.
- `docs/preview.html` — test-first preview with all three brands, brand pills,
  series sub-tabs, 3-Col / 1-Row layout toggle, counted items sinking to the
  bottom, Shelf=0 counting as filled. Test it on a phone before it replaces
  `docs/index.html`.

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
91 / 101 / 30 / 1. To re-check a single product, open its `sourceUrl` from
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
