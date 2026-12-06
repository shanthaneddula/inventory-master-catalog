# PuffBuddy PB data handoff — Kenna (Data Engine) to Buddy (Mobile UI)

Date: 2026-12-05. Branch: `feat/pb-engine-prototype`. Spec: Reddy's Master UI Prompt
(mobile-first 360px, no horizontal page scroll, 44px tap targets, #F7F7F8 floating cards).
Kenna owns `window.PB` / state / formatting (no CSS). Buddy owns HTML/CSS and calls PB
functions; state changes go through PB calls only.

## Files

- `docs/pb-extension.js` — **primary deliverable for the preview build.** Drop-in for
  `docs/preview-pb-engine.html`: paste after the `pb-engine` script and after `pb-seed`
  (snapshot loaded), before `pb-wiring`. Attaches to the existing `window.PB` using only
  its public API — same state shape (`state.items[id] = {inHand, boxes, hold, supplier,
  updatedAt}`) and snapshot format (`{status: IN|LOW|OUT, qty, pricePerBox, checkedAt}`).
  Version 1.3, 703 lines, sha256
  `138c6de86f2dd01eda43382ae4bd599e9712d53a27c7b5fa822bbdc3166632d1`
  (v1.3 adds `getCountCard` + `getCountGroups` for Count targeted tile
  updates; additive over v1.2 — see `docs/count-rewire-note-for-buddy.md`).
- `docs/pb-data.js` — standalone PB for the main `docs/index.html` build (reads embedded
  `#catalog-data` / `#wholesale-data`). Functions-only: embeds no catalog data.

## Catalog verification (611)

Verified against `docs/preview-pb-engine.html` on this branch: **611 items**
(Foger 218, Fifty Bar 144, Geek Bar 143, Lost Mary 106). Fake Foger 0% ids
**30001–30005 are absent**; true 0% ids **11710–11714 are present**. Neither file embeds
catalog rows, so neither can reintroduce the removed ids.

## Extension API (v1.2)

- `PB.getBrandStats()` — per brand + series: `total`, `filled`, `label` ("X of Y filled").
  Filled rule matches engine `brandProgress` (inHand set, boxes set, or hold).
- `PB.searchCatalog(query)` — dashboard search bypass; empty query returns `[]`.
- `PB.getCountCards(filter)` — one card per itemId. Card: `flavorName`, `subtitle`
  ("Brand · SeriesLabel"), `inHand`, `boxes`, `units`, `chip`, `chosenSupplierId`,
  `suppliers[]` (for the Bottom Sheet), `onOrder`.
- `PB.getVerifyMatrix(filter)` — Brand → Series → Items. Default scope matches engine
  `matrixReport()`: counted (inHand set) or ordered (boxes > 0) items, sent/on-order
  excluded; `{showAll: true}` for the full catalog. Result: `suppliers` (AWS, Xpress, FS,
  Ludicrous), `totalItems`, `scope`, `brands[].series[].items[]` with per-supplier `cells`
  (`active`, `disabled` for OUT/not-carried/no-price, `stale`).
- `PB.assignSupplier(itemId, supplierId, opts)` — tap-to-assign via engine
  `setSupplierOverride`; mirrors engine `pickMatrixCell` (auto-adds 1 box when ORD is 0;
  `{autoBox: false}` or `PB.selectSupplier()` assigns without touching qty). OUT /
  not-carried / priceless rejected.
- `PB.getBySupplier(supplierId)` — carried-only items with `offer`, boxes/units,
  `isAssignedSupplier`; summary open totals exclude sent lines (`sentBoxes` separate) and
  include assigned-only cost fields matching engine `verifySummary()`. **v1.2 adds
  `groups`**: Brand → Series tree of carried items with per-group `total`/`boxes`, so the
  By Supplier UI counts match the selected supplier.
- `PB.getCountCard(itemId)` (v1.3) — one fresh card by id (chip/units/filled
  recomputed), `null` if unknown. Targeted-tile-update path: tap → setter →
  patch that tile from `getCountCard` + totals bar from `getTotals()`.
- `PB.getCountGroups(filter)` (v1.3) — Brand → Series accordion tree of
  count cards with per-group `total`/`filled`/`label` computed from the same
  cards; same filter as `getCountCards`. Group filled counts agree with
  `getBrandStats()`.
- `PB.getTotals()`, `PB.formatMoney(v)`, `PB.MATRIX_ORDER`, `PB.EXTENSION_VERSION`.

### P2 additions (v1.2)

- `PB.getOrderHistory(filter?)` — unified order list, newest first: engine sent batches
  + saved/placed drafts. Each order: `orderId`, `source` ('batch'|'draft'), `status`,
  `createdAt/placedAt/sentAt/receivedAt`, `lines[]` (itemId, flavorName, subtitle, boxes,
  units, supplier, price, lineTotal), `suppliers[]` summary, `totals`
  (totalBoxes/totalUnits/totalCost/needsSupplierBoxes), `audit[]`. Filters: `status`,
  `supplierId`.
- Status lifecycle **saved → placed → sent → received** (placed may reopen to saved;
  received is terminal): `PB.saveOrderDraft(label)` snapshots current order lines;
  `PB.loadOrderDraft(id)` restores them; `PB.deleteOrderDraft(id)`;
  `PB.setOrderStatus(id, next, {note, receivedLines, addToInHand})` validates transitions,
  sends drafts through the engine's `placeOrder` (batch + on-order stay consistent), and
  appends to the audit log; `PB.markReceived(id, opts)`; `PB.getOrder(id)`;
  `PB.getOrderAudit(id)`; `PB.ORDER_STATUSES`. Drafts/audit persist in localStorage
  `puffbuddy.orders.v1` (engine save never drops them).
- `PB.getSupplierFreshness()` — per supplier: `carried`, `fresh`, `stale`,
  `checkedAt` + `checkedAtLabel`, `isStale`, `statusLabel` ("Fresh · 2026-12-03" /
  "Stale · updated …"); plus overall `snapshotAt`. For Settings snapshot-freshness UI.
- Aliases for the standalone names: `getBrands`, `search`, `getCountItems`,
  `getSupplierOptions`, `selectSupplier`, `adjustIn`, `adjustOrd`, `setIn`, `setOrd`,
  `formatQty`; cards also carry `ord` / `chosenSupplier` fields.

Chip behavior mirrors engine `supplierLine()`: effective supplier (assigned, else best
row; OUT still informs), "No snapshot" when no supplier row exists, LOW shown as
"● LOW ≤qty", plus `assigned` / `needsSupplier` / `stale` / `checkedAt`.

## Standalone pb-data.js API (main build)

`PB.init()` (reads `#catalog-data`/`#wholesale-data` or explicit opts), `getBrands()`,
`search(q)`, `getCountItems(filter)`, `getSupplierOptions(itemId)`,
`selectSupplier(itemId, supplierId)`, `setIn/setOrd/adjustIn/adjustOrd`,
`getVerifyMatrix(filter)`, `getBySupplier(supplierId)`, `getTotals()`, `subscribe(fn)`,
`formatMoney(v)`. Dedupe by itemId at ingest. Persistence keys unchanged from the
prototype: counts `foger-shelf-count-static-v1`, touched `...-touched`, picks
`wholesale-picks-v1`.

## Tests

- Extension: **47/47 pass** (Node) against the real 611-item preview catalog + Dec 3 seed
  snapshot, with a stub mirroring the engine's public semantics. Covers matrix scope and
  column order, auto-box assign, OUT rejection, sent-line exclusion, chip states
  (Baja Splash 11709 "No snapshot", LOW/OUT cases), By Supplier carried totals
  (AWS 259 / Xpress 323 / FS 199 / Ludicrous 279).
- Real-engine integration: **38/38 pass** running the actual preview engine + seed +
  extension (matrix scope, assign, totals agreement with `verifySummary`, persistence).
- P2 lifecycle: **31/31 pass** on the real engine — BySupplier groups sum to carried
  totals, freshness flags (Dec 3 seed correctly stale), draft → placed → sent (engine
  batch) → received with audit trail, invalid transitions rejected, received units
  added to in-hand, history filters, draft load/delete.
- v1.3 Count helpers: **25/25 pass** on the real engine — single-card refresh
  after taps/assigns matches the list card, OUT assign rejected, groups sum
  to 611 (Foger 218), group filled agrees with `getBrandStats`, filters pass
  through. Note: search `berry bliss` correctly returns 3 cards (Foger Kit,
  Foger Pod, Geek Bar Pulse).
- Standalone: **23/23 pass** against the main build's 616-item embedded catalog; the file
  itself is catalog-agnostic (functions only).

Spot-check item: Berry Bliss 11407 (Switch Pro Pod) — AWS IN $42.50 default, FS OUT
grayed; tapping Ludicrous assigns + adds 1 box.

## Buddy merge checklist

1. Paste `pb-extension.js` after `pb-engine` + `pb-seed` in `preview-pb-engine.html`.
2. Brand Dashboard: no brand pills; main scroll `padding-bottom: 120px`; Search at top
   bypasses brand cards (`searchCatalog`).
3. Count: one card per itemId from `getCountCards`; IN/ORD steppers via
   `setInHand`/`bumpBoxes`; supplier chip opens Bottom Sheet from `card.suppliers`;
   selection via `assignSupplier`/`selectSupplier`.
4. Verify: sticky matrix from `getVerifyMatrix`; tap cell → `assignSupplier`; active cell
   black, OUT grayed.
5. By Supplier: third tab, wholesaler dropdown, `getBySupplier`; steppers sync all tabs
   through `window.PB`.
6. Push to Reddy's preview link and reply with the link + any contract friction.

Repo writes beyond this branch need Reddy's approval. — Kenna, for Reddy
