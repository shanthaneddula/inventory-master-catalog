# Data Plan

## Context provenance
- `Yes build it, no unnecessary information should be shown on the page for employee inventory entering page. Since we already in the website get the details of products for the kisok. Flavor Profile and images and source to reverify` (verbatim build request; shapes the two-surface split: a bare counting page for employees, and a separate Verify surface carrying flavor profiles, images, and source links pulled from the website)
- `The website shows 91 kits,96 pods, 30 foger bit flavors shown.` (prior user statement; the catalog target counts — 91 Kit + 96 Pod + 30 Bit = 217 flavors)
- `https://fogervapes.com/flavor-finder/` (URL pasted by the user in the parent conversation; the catalog source of truth)
- `Foger counts CORRECTED 2026-12-01 21:57 CST by live check of fogervapes.com/flavor-finder/: Kit 91, Pod 96, Bit 35K 30 = 217 flavors, plus 1 Switch Pro Battery (charging device, not a flavor) = 218 items listed on the page. Full verified name lists saved in workspace/your_files/foger-flavor-finder-verified-2026-12-01.md` (handed-off verified finding; cross-check list for the live feed — all 217 names plus the battery were read from this file during planning)
- `brand/category listings should be a multi-column tile grid — at least 3 tiles per row on mobile, with gaps between tiles — not a single-column row list` (Zahir's stated design direction, 2026-12-01; the counting page is a tile grid)
- `clean white native mobile aesthetic — pure white (#FFFFFF) background with 1px light-gray (#E5E7EB) dividers, pill-shaped outline buttons, solid charcoal/black (#111827) primary pills` (Zahir's 2026-11-28 app blueprint; visual language for this shop tool)

## Tested sources
### Foger storefront GraphQL (fogervapes.com/graphql) — the site's own catalog feed
**Used by**: `populateCatalog` / `refreshCatalog` actions (initial post-submit import + manual Re-sync on the Verify tab)
**Test command**: `curl -sL https://fogervapes.com/flavor-finder/` to extract the page-embedded BigCommerce storefront JWT, then `curl -s https://fogervapes.com/graphql -H 'Authorization: Bearer <token>' -d '{query: products(first:50){ collectionInfo{totalItems} edges{node{entityId name path defaultImage{url(width:800)} customFields(first:25){edges{node{name value}}}}}}}'`
**Sample output**: `totalItems: 220`; node `11327 Red Mix Refresher – Foger Switch Pro Pod`, path `/red-mix-refresher-foger-switch-pro-pod-30k-puffs/`, image `https://cdn11.bigcommerce.com/s-rq1lhizmqq/images/stencil/800w/products/11327/9686/red-mix-refresher-foger-switch-pro-30k-puffs-pod__48595.1788981859.png`, custom fields `Flavor Profile = "Red Mix Refresher: Sweet strawberry, tart raspberry, and dark red berries layered into one bold, juicy blend…"`, `Series = Foger Switch Pro Pod`, `Puff Count = 30,000`, `Nicotine Level = 5% (50mg)`, `Battery Capacity = 200mAh`. Node `11328 Strawberry Kiwi – Foger Switch Pro Kit` likewise carries its own Flavor Profile, Series, and specs.
**Processing**: Paginate 50/page via cursor. Keep only products whose `Series` custom field is one of `Foger Switch Pro Kit`, `Foger Switch Pro Pod`, `Foger Bit 35K`, plus the Switch Pro Battery product (220 total store products include 2 chargers/cables, which are dropped; expected yield 217 flavors + 1 battery = 218 rows, cross-checked against the verified name lists). Flavor name = product name minus the ` – Foger …` suffix. Store per product: series, flavor name, full Flavor Profile text, spec fields (Puff Count, Nicotine Level, Battery Capacity, E-Liquid Flavor), source URL `https://fogervapes.com` + path (path copied from the feed, never constructed), and the product photo downloaded from cdn11.bigcommerce.com at width 500 into `ctx.blobs` (only the blob key is stored; on download failure the key stays null and the tile renders an initials fallback, as v3 did).

### Verified name lists (workspace file)
**Used by**: build-time cross-check only (not rendered)
**Test command**: `muse.read workspace/your_files/foger-flavor-finder-verified-2026-12-01.md`
**Sample output**: Bit 35K list of 30 names, Kit list of 91, Pod list of 96, verified Dec 1, 2026 by live browser check.
**Processing**: After the first catalog import, counts per series and name sets are compared against these lists; any mismatch is surfaced on the Verify tab as a sync note rather than silently patched.

### Product page spot-check (browser)
**Used by**: confirming the feed's Flavor Profile matches what the public product page shows (the reverify target)
**Checked with**: `browser.open` on `https://fogervapes.com/blue-razz-ice-foger-switch-pro-kit-30k-puffs/?variant=45906756075675` (URL returned verbatim by `browser.search`)
**Sample output**: Page shows `Blue Razz Ice: Tart blue raspberry candy up front with a crisp menthol chill on the exhale…`, a specs table (Puff Count 30,000, Battery 1050mAh, Nicotine 5%), and the product image on cdn11.bigcommerce.com — matching the GraphQL custom fields for the same product.

## Long-term data behavior
- **Refresh policy**: Catalog is imported once by the post-submit `populateCatalog` action, then refreshed only when the owner taps Re-sync on the Verify tab (re-pulls the feed, upserts products by source path, downloads any new/changed photos, never touches counts). No cron — none requested.
- **Growth**: Catalog fixed at ~218 rows. Counts are one row per product (on_shelf, to_order), updated in place; no history log.
- **Ordering**: Products sort by series (Kit, Pod, Bit 35K, Battery) then flavor name A–Z, matching the shelf walk.
- **Time semantics**: `synced_at` and count `updated_at` are stored as instants and rendered viewer-local; no event-timezone semantics apply.

## Rejected approaches
- **Tried**: Scraping the flavor-finder HTML with curl
  **Why rejected**: The page is JS-rendered (`Loading flavors…` in raw HTML, zero product links); the data only exists behind the storefront GraphQL feed the page itself calls.
- **Tried**: Hard-coding the 217 names from the verified file as the whole catalog
  **Why rejected**: It carries no flavor profiles, specs, photos, or per-product source URLs, which the request explicitly wants from the website for the kiosk/reverify side. The file is kept as a cross-check instead.
- **Tried**: Rendering cdn11.bigcommerce.com image URLs directly in the client
  **Why rejected**: Artifact rules require owning image bytes; photos are downloaded into blob storage by the import action and served from there, with an initials fallback when a download fails.
