# Verification — inventory-master-catalog

**Repo rule: this is a master copy. No changes unless verified, with proofs
attached to the change request (CR).**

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
