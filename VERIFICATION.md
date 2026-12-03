# Verification — inventory-master-catalog

**Repo rule: this is a master copy. No changes unless verified, with proofs
attached to the change request (CR).**

## Dec 3, 2026 — Fifty Bar added (branch feat/lost-mary-ui)

- **Source:** https://fiftybars.com/find-your-vape/ — full finder extraction
  on Dec 3, 2026 (browser-task:f5401fb0, device Chrome on the user's laptop).
  No age gate appeared, no sign-in, no order, nothing added to a cart.
  The finder shows 146 products = **144 vape products + 2 accessories**
  (Dual Port Charger $15.99, Type-C charging cable $9.99, both in stock).
  The 2 accessories are NOT in this catalog.
- **Counts (in stock / sold out on the finder, Dec 3, 2026):**

  | Series | Count | In stock | Sold out |
  | --- | ---: | ---: | ---: |
  | Fifty Bar Air | 15 | 0 | 15 |
  | Fifty Bar Mini | 10 | 0 | 10 |
  | Fifty Bar DVRT | 11 | 11 | 0 |
  | Fifty Bar Black Series | 10 | 3 | 7 |
  | Fifty Bar White Series | 10 | 3 | 7 |
  | Fifty Bar Midnight Series | 10 | 6 | 4 |
  | Fifty Bar Texas Edition | 9 | 7 | 2 |
  | Fifty Bar Silver Series | 10 | 0 | 10 |
  | Fifty Bar Nixodine | 10 | 6 | 4 |
  | Fifty Bar X Fruitia | 20 | 10 | 10 |
  | Fifty Bar X Hidden Hills | 18 | 11 | 7 |
  | Fifty Bar X Humble | 11 | 2 | 9 |
  | **Total Fifty Bar items** | **144** | **59** | **85** |

  Row order inside each series follows the extraction: in-stock flavours
  first, then sold out. Availability is a Dec 3 snapshot only — the catalog
  has no stock field and is not a live stock check.
- **Specs (Device Details tab of representative product pages; shared
  across all flavours in a series):**
  - Air: battery 800mAh; nicotine 5% (50mg); FreshMax coil; Boost/Eco
    modes; full display; USB-C rechargeable; MTL; disposable.
    **Puff count NOT SHOWN; e-liquid capacity NOT SHOWN** — both fields
    are empty in the catalog, not inferred.
  - Mini: battery 500mAh; e-liquid 7mL; nicotine 5% (50mg); FreshMax coil;
    single mode; no display; USB-C rechargeable; MTL; disposable.
    **Puff count NOT SHOWN** — field empty, not inferred.
  - DVRT: nicotine 5% (50mg); fixed coil; fixed airflow; single mode;
    no display; NOT rechargeable; MTL; disposable.
    **Battery, e-liquid capacity and puff count NOT SHOWN** — all empty.
  - 20K hardware (Black, White, Midnight, Texas, Silver, X Fruitia,
    X Hidden Hills, X Humble): 20,000 puffs; 800mAh; 18mL; 5% (50mg);
    dual parallel mesh coil; adjustable airflow; Normal/Boost modes;
    full display; USB-C rechargeable; MTL; disposable. Verified in full
    Device Details tables for Black Series and X Fruitia; every 20K
    product page carries the same statement "Every Fifty Bar runs the
    same hardware: an 18mL tank, an 800mAh rechargeable battery, a Dual
    Parallel [mesh coil]…".
  - Nixodine: same 20K hardware (20,000 puffs; 800mAh; 18mL) EXCEPT
    nicotine — see the contradiction below.
- **Nixodine nicotine contradiction — NOT resolved:** the Device Details
  table says Nicotine Level **"Not nicotine"**, while the product image
  alt text describes it as **"tobacco-free 6-methyl nicotine"**. Both are
  reported exactly as shown. The catalog records nicotineLevel as
  "Not nicotine" (the table value). Do not change it without a fresh
  check of the Nixodine product page.
- **Prices (site prices, Dec 3, 2026 — recorded here only; the catalog
  schema has NO price field):** Air $19.99; Mini $12.99; DVRT $8.99;
  Black / White / Midnight / Silver / Nixodine / X Fruitia / X Hidden
  Hills / X Humble $16.99, was $19.99; Texas Edition mostly $16.99,
  was $19.99, except Chill Out Watermelon and Sour Mango at $19.99.
  Site header also advertises "20K MAX PUFFS / 115+ FLAVORS /
  $9 FLAT RATE SHIP" and "Orders are currently shipping within
  7 business days".
- **Flavour descriptions:** the finder truncates every description, so
  all non-verified descriptions in the catalog are the truncated text
  exactly as displayed (ending in "…"). Full one-line descriptions
  verified on product pages: Air Blue Sour Burst; Mini Banana Churro;
  DVRT Blue Razz Ice; Black Cinnamon Funnel Cake; White Frozen
  Watermelon; Nixodine Baja Mango; X Fruitia Baja Burst, Berry Pop,
  Bonker Berries; X Hidden Hills Yeti Mint; X Humble Sweet Mint.
  Notes from the extraction, kept out of the flavour profiles:
  White Frozen Watermelon was formerly "Watermelon Patch"; X Fruitia
  Island Punch was formerly "Hawaii'n Punch"; X Fruitia Sour Punch was
  formerly "Sour Batch"; X Fruitia Berry Pop is shown on the device as
  "B-Pop"; X Hidden Hills Iced Out Mint is listed as
  "Hidden Hills X Diamond Boyz". The finder's grid occasionally
  misaligned description text between cards across renders; the affected
  texts (Berry Pop, Bonker Berries, X Hidden Hills in-stock flavours)
  were cross-checked against product pages and three independent renders.
  Flavour names, prices, availability and specs were consistent across
  every render.
- **Product page URLs — do NOT guess slugs:** only the 11 verified pages
  in the extraction have a `sourceUrl` (Air Blue Sour Burst, Mini Banana
  Churro, DVRT Blue Razz Ice, Black Cinnamon Funnel Cake, White Frozen
  Watermelon via /watermelon-patch-fifty-bar/, Nixodine Baja Mango,
  X Fruitia Baja Burst, Berry Pop via /b-pop-fruitia-fifty-bar/, Bonker
  Berries, X Hidden Hills Yeti Mint, X Humble Sweet Mint). All other
  133 rows have `sourceUrl` empty. Product URLs use legacy/variant
  slugs — a guessed /berry-pop-fruitia-fifty-bar/ returned a 404.
  Each flavour's page must be reached through its finder
  "View Product" link. Per-series finder URLs:
  https://fiftybars.com/find-your-vape/?vf_series=fifty+bar+air
  (and likewise fifty+bar+mini, fifty+bar+dvrt, fifty+bar+black+series,
  fifty+bar+white+series, fifty+bar+midnight+series,
  fifty+bar+texas+edition, fifty+bar+silver+series, fifty+bar+nixodine,
  fifty+bar+x+fruitia, fifty+bar+x+hidden+hills, fifty+bar+x+humble).
- **Images:** none extracted. `imageUrl` / `imageFile` are empty on all
  144 rows; `data/fifty-bar/images-manifest.json` has sha256 null /
  bytes 0 with the note "No direct CDN photo extracted yet; initials
  fallback active". The preview UI shows initials badges.
- **`data/fifty-bar/catalog.json` SHA-256:**
  `4ddd6788dff6f968c38189cb0dec46d699cf6841f9e54166e3f0d8743c7cae6a`
- **UI (test-first):** `docs/preview.html` now embeds 473 products
  (Foger 223 + Lost Mary 106 + Fifty Bar 144) with brand pills
  All (473) / Foger (223) / Lost Mary (106) / Fifty Bar (144) and
  dynamic series sub-tabs for all 12 Fifty Bar series. All existing
  preview behaviour is unchanged (1-Row toggle, counted sink, Shelf=0
  counts as filled, Verify Data with initials fallback).
  `docs/index.html` was NOT changed on this branch. Test preview.html
  on iPhone/Android before replacing index.html or merging.

## Dec 2, 2026 — Lost Mary added (branch feat/lost-mary-ui) + Foger 0% pods

- **Lost Mary source:** Gemini discussion "Reclaimer Price Guide"
  (https://gemini.google.com/share/81a3f14e3125045cf1d490bd062a5116, 2 Dec 2026).
  lostmary.com has no public GraphQL/JSON product feed — its MT35000 page
  renders a JS carousel exposing only 5 flavours in static indexing
  (Pink Lemonade, Scary Berry, Strawberry, Tigers Blood, Watermelon).
  The full list below follows the Gemini generator script, source recorded as
  "lostmary.com + authorized US distributor catalog". No prices and no
  product photos were extracted for Lost Mary; `imageUrl` / `imageFile` /
  `sourceUrl` are empty on all 106 rows and the UI uses the initials fallback.
- **Counts:**

  | Series | Count |
  | --- | ---: |
  | MT35000 Turbo | 51 |
  | NERA Fullview 70K Kit | 16 |
  | NERA Fullview 70K Pod | 19 |
  | VIZ 55K | 20 |
  | **Total Lost Mary items** | **106** |

  Specs (from the Gemini discussion): MT35000 Turbo 35,000 puffs, 1000mAh,
  18 mL; NERA Fullview 70K Kit 70,000 puffs, 800mAh, 2x12 mL pods;
  NERA Fullview 70K Pod 70,000 puffs total, reuses the Kit's 800mAh battery;
  VIZ 55K 55,000 puffs, 850mAh, 16.7 mL. All 5% (50mg).
- **Discrepancy — NOT reconciled:** Gemini's own summary table said
  45 MT35000 flavours / 97 Lost Mary total, but its generator script listed
  51 MT35000 / 106 total. This catalog follows the 106-item script list.
  Recount against lostmary.com / the distributor catalog before treating
  Lost Mary as fully verified.
- **Flavour profiles:** only one profile was given in the Gemini discussion —
  MT35000 Baja Splash: "Sweet tropical citrus soda with a smooth cream
  finish". Every other Lost Mary row carries the flavour name only as its
  profile. No profile, price, image, source URL or spec was invented.
- **0% nicotine — Lost Mary: none listed.** The Gemini discussion listed no
  0% / nicotine-free flavour for either brand. All Lost Mary rows are 5%.
  The user still needs to name which Lost Mary 0% flavours he carries.
- **Foger 0% pods (user-confirmed shop stock, 2026-12-02):** 5 new
  Switch Pro Pod rows, entityIds 30001-30005 — Blue Razz Ice 0%,
  Cool Mint 0%, Juicy Peach Ice 0%, Miami Mint 0%, Watermelon Ice 0%.
  Each copies puffCount 30,000, battery 200mAh, profile, sourceUrl,
  imageUrl and imageFile from its matching 5% namesake (all 5 namesakes
  exist in the feed catalog). These 5 rows are NOT from the fogervapes.com
  feed; their `source` field says so. Foger counts are now
  Kit 91 / Pod 101 / Bit 30 / Battery 1 / **total 223 / flavours 222**.
  `data/foger/images-manifest.json` is unchanged (namesake photos reused).
- **`data/lost-mary/catalog.json` SHA-256:**
  `ab730d2ce6862e5ed00bb1f769c558f0752c212de896e905be1604be2573ad31`
- **`data/foger/catalog.json` SHA-256 (after 0% addition):**
  `9d86911caffa74728e07c31a50aba6078a7e8feb89b7a64ad519c344332fcc00`
- **UI (test-first):** `docs/preview.html` is the preview only —
  brand pills All (329) / Foger (223) / Lost Mary (106), dynamic series
  sub-tabs, [3-Col]/[1-Row] layout toggle, active-row highlight,
  move-to-bottom on Done or 150ms after blur (with scrollIntoView
  nearest, to avoid the jumping-row trap), Shelf=0 counts as filled,
  untouched blank stays uncounted, -/+ steppers with tappable number
  (0-5), Verify Data reads both catalogs with initials fallback.
  `docs/index.html` was NOT changed on this branch. Test preview.html on
  iPhone/Android before replacing index.html or merging.

## Dec 1, 2026 verification proof (this package)

- **Source checked live:** https://fogervapes.com/flavor-finder/
  (live browser check, Dec 1, 2026, 21:57 CST — user-confirmed counts)
  and the site's own storefront GraphQL feed, re-fetched Dec 2, 2026.
- **Counts from the feed (re-fetch, Dec 2):**

  | Series | Count |
  | --- | ---: |
  | Switch Pro Kit | 91 |
  | Switch Pro Pod | 96 |
  | Bit 35K | 30 |
  | Switch Pro Battery | 1 |
  | **Total items listed** | **218** |
  | **Flavors** | **217** |

  The feed returned 220 store products in total; the 2 dropped were
  `Dual Port Charger` (entityId 10180) and `Type-C to USB-C Cable`
  (entityId 10184) — accessories, not Foger flavors or the battery.
- **Drift vs. Dec 1:** none. The re-fetch matched 91 / 96 / 30 / 1 exactly.
- **Cross-checks:**
  - Name-for-name against the Dec 1 verified name lists: Kit 91/91 and
    Bit 30/30 exact. The Pod list in that Dec 1 file itself contained only
    94 names (it omitted `Chocolate Cupcake` and `Sour Cherry Savers`);
    the live feed and the master catalog both contain all 96 Pods,
    including those two — the file was short, not the feed.
  - Profile-for-profile against the master catalog in Muse
    (`foger-shelf-count-reorder`): 218/218 rows identical — same flavor
    profiles and same `sourceUrl`s, zero diffs.
  - Every row has a flavor profile; every flavor (non-battery) row has a
    puff count. One row has no image: **Pink & Blue, Switch Pro Kit**
    (entityId 11358) — the feed returns no `defaultImage` for it. Its
    Pod namesake does have a photo. No image was invented for it.
- **Images:** 217 photos downloaded once from the CDN URLs in the feed,
  converted to WebP (max 500 px wide, quality 80) — 2,892,688 bytes total.
  Every stored file's SHA-256 is in `data/foger/images-manifest.json`
  and was re-checked against the files on disk: zero mismatches.
- **`data/foger/catalog.json` SHA-256:**
  `b07d88eebb122b825280a481251131dd10be2ebb2a007d71f8f39a8eb1a05b32`
- **Site check:** `docs/index.html` embeds the same 218 products
  (91 / 96 / 30 / 1), uses relative paths only (`assets/img/<slug>.webp`),
  and every referenced image exists on disk. Counts start at 0 and live
  only in the visitor's browser (localStorage).

## How to extract (re-sync)

The flavor-finder page is JavaScript-rendered — scraping its HTML returns
`Loading flavors…` and no products. The data lives behind the storefront
GraphQL feed the page itself calls. Do not scrape HTML.

1. **Get a storefront token.** Fetch the flavor-finder page and take the
   longest JWT in it:

   ```bash
   curl -sL -A "Mozilla/5.0" https://fogervapes.com/flavor-finder/ -o /tmp/foger.html
   TOKEN=$(grep -oE 'eyJ0eXAiOiJKV1QiLCJhbGciOiJFUzI1NiJ9\.[A-Za-z0-9._-]+' /tmp/foger.html \
     | awk '{ print length, $0 }' | sort -rn | head -1 | cut -d' ' -f2-)
   ```

   The token is short-lived — fetch it fresh for every sync.

2. **Page the feed, 50 at a time.** POST to `https://fogervapes.com/graphql`
   with `Authorization: Bearer $TOKEN`, this query
   (the same query the master artifact uses in `server/src/actions.ts`):

   ```graphql
   query($first: Int!, $after: String) {
     site {
       products(first: $first, after: $after) {
         pageInfo { hasNextPage endCursor }
         edges { node {
           entityId name path
           defaultImage { url(width: 500) }
           customFields(first: 25) { edges { node { name value } } }
         } }
       }
     }
   }
   ```

   Follow `pageInfo.endCursor` while `hasNextPage` is true. Expect 220
   products in total (5 pages of 50).

3. **Keep only the Foger lines.** A product is kept when its `Series`
   custom field is `Foger Switch Pro Kit`, `Foger Switch Pro Pod`, or
   `Foger Bit 35K`, or when its name/path contains `battery`
   (the Switch Pro Battery). Everything else — chargers, cables, etc. —
   is dropped. Expected yield: **217 flavors + 1 battery = 218 rows**.
   If the yield differs, stop and investigate; do not silently patch.
   - Flavor name = product name before ` – Foger …`
     (the battery keeps its full name, `Switch Pro Battery`).
   - `sourceUrl` = `https://fogervapes.com` + the product's `path`
     from the feed — copy the path, never construct it.
   - `imageUrl` = `defaultImage.url` from the feed (width 500).
   - Flavor profile and specs come from the `customFields`:
     `Flavor Profile`, `Puff Count`, `Nicotine Level`,
     `Battery Capacity`, `E-Liquid Flavor`.

4. **Sort** Kit, then Pod, then Bit 35K, then Battery; A–Z by flavor
   name inside each series. That is the shelf-walk order.

5. **Download each photo once** from its `imageUrl`, convert to WebP
   (max 500 px wide), and save as `images/<series>-<flavor-slug>.webp`.
   Record the SHA-256 and byte size in `images-manifest.json`.
   If a product has no image, leave `imageFile` empty in the catalog,
   note it in the manifest, and use the initials fallback — never
   invent or reuse another product's photo.

6. **Regenerate** `catalog.json`, `catalog.csv`, and `images-manifest.json`
   from the same fetch, then rebuild `docs/` from the new catalog
   (same 218 rows embedded, images copied to `docs/assets/img/` under
   the same slug names), and record the new counts and the new
   `catalog.json` SHA-256 in this file and in `README.md`.

## How to re-check a single product

1. Find its row in `data/foger/catalog.json` (search by `flavorName`).
2. Open its `sourceUrl` in a browser.
3. Compare, on the product page vs. the row: flavor name, flavor profile
   text, puff count, nicotine level, battery capacity, and the photo
   vs. `images/<slug>.webp` (SHA-256 in `images-manifest.json`).
4. If anything differs, that product is out of date — re-run the sync
   in the section above and attach the product page as proof to the CR.
   Do not hand-edit one row to match the page.

## How to re-run a sync

Follow "How to extract" above, then compare the new counts with the
expected 91 / 96 / 30 / 1. Any drift (a new flavor, a removed flavor, a
changed profile or photo) must be listed in the CR with proof:
the new `catalog.json` SHA-256, the per-series counts before/after,
and the affected `sourceUrl`s. Update `catalog.json`, `catalog.csv`,
`images-manifest.json`, `images/`, and `docs/` together — never one
without the others. Never touch live shop counts; this repo holds none.
