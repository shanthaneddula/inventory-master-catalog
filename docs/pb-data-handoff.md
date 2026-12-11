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
  Version 1.10, 1760 lines, sha256
  `c5cfc856cd0f91e7fade451e63a74e8651eb17839c46c9e6d4c1dba51ab5dcb8`
  (v1.9 was 1518 lines, sha256 c53213f8…77d)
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

### Send guard + post-send repair (v1.4)

- `PB.getSendBlockers()` — lines that would send with no supplier/price:
  `blockers[]` (itemId, flavorName, subtitle, boxes, units, `reason`:
  'no-snapshot' | 'all-out' | 'no-price', offers), `count`, `blockerBoxes`,
  `pricedBoxes`, `pricedCost`, `pricingComplete`. UI should warn before Place
  Order when `count > 0` ("N lines have no supplier — send anyway?").
- `PB.assignBatchLineSupplier(orderId, itemId, supplierId, {note})` — assign a
  supplier to a sent/received batch line (supplier must carry the item with a
  price; OUT rows with a price are allowed). Persists via batchMeta overlay,
  reprices the batch total, adds an audit entry. Returns `{ok, order}`.
- History shaping: lines carry `needsSupplier` and `assignedAfterSend`;
  totals carry `pricingComplete`, `unassignedBoxes`, `unassignedLines`;
  supplier buckets flag `isUnassigned`. For sent orders, label unassigned
  lines "sent without supplier — cost incomplete" rather than a pending
  "Needs supplier".

### Verify decision fields + Count exception (v1.5)

Design direction (Reddy-approved 2026-12-06): Count = quantities only (no
full supplier chip; tiny exception status when ORD > 0), Verify = dense
decision table (ORD once in row header, no cell steppers, price/symbol
cells, blockers first, expandable rows).

- Matrix items gain `decision`: `priority` (0 blocker / 1 savings available /
  2 ok / 3 no order), `needsDecision`, `blockerReason`, `bestSupplierId`,
  `assignedSupplierId`, `savingsPerBox`, `savingsTotal`.
- Cells gain `state` ('assigned-best' | 'assigned' | 'best' | 'available' |
  'out' | 'no-data'), `isBest`, `deltaToBest`.
- Result gains `decisionCounts` {blockers, savings, ok, noOrder} and
  `decisionList` (all items, priority-sorted: blockers → biggest savings →
  ok). Items also sort priority-first within each series.
- Count cards gain `exception`: null (nothing ordered) | 'priced' (assigned,
  quiet check) | 'no-supplier' (amber send-guard flag). The full `chip` data
  remains for detail views.

### Demo seed (v1.6, guarded in v1.7)

- `PB.loadDemoData(opts)` — deterministic example data for testing in a fresh
  browser/profile (app state is per-browser localStorage, so a new tab/device
  starts empty). Creates working counts (priced, savings, LOW, all-out,
  no-snapshot cases), a saved draft, a placed draft, a received order, and a
  sent order with one unassigned line for the repair flow; returns the ids +
  blocker count. UI: wire a "Load demo data" button (Settings) to it.
- **Guard (v1.7):** the loader writes through live setters +
  `placeOrder({type:"all"})`, so on a browser holding real counts/orders it
  returns `{blocked: true, reason: "existing-data", guard}` and mutates
  nothing. `PB.getDemoDataGuard()` → `{hasRealData, filledItems, sentOrders,
  drafts, message}`. `loadDemoData({force: true})` backs up state + orders
  first (`puffbuddy.demoBackup.v1`, returns `backupAt`);
  `PB.restoreDemoBackup()` restores them. Button UX: on blocked, show
  `guard.message` and offer fresh-tab or force-load + restore.

### Snapshot honesty (v1.7)

- `PB.getSnapshotInfo()` / `matrix.snapshot` / send-blockers `snapshot`:
  `{snapshotAt, snapshotAtLabel, checkedLabel: "Checked Dec 3", shortDate,
  ageDays (calendar days, viewer timezone), isStale, banner}` — render the
  banner or checkedLabel atop Verify/Settings.
- `matrix.columns`: always 4 `{supplierId, name, carriedTotal, totalItems}`;
  `series.supplierCoverage`: 4 × `{supplierId, name, carriedInSeries,
  totalInSeries}` + `series.itemCount`. Render all four columns always.
- Cells gain `checkedAt`, `snapshotState` (found/not-found),
  `snapshotLabel` ("Checked Dec 3" / "Not found Dec 3") — a missing row
  means "not in the Dec 3 check", not "not carried"; render
  `snapshotLabel` for `state: "no-data"` cells.
- `decision.blockerLabel` and blocker `reasonLabel`: honest text per
  reason (no-snapshot → "Not found in the Dec 3 check at any supplier";
  all-out → "Out of stock at every supplier (Dec 3 check)"; no-price →
  "Found Dec 3 but no price listed").
- Aliases for the standalone names: `getBrands`, `search`, `getCountItems`,
  `getSupplierOptions`, `selectSupplier`, `adjustIn`, `adjustOrd`, `setIn`, `setOrd`,
  `formatQty`; cards also carry `ord` / `chosenSupplier` fields.

### Approval lifecycle (v1.8, Reddy's rules 2026-12-07)

- Rules: only Reddy approves; Remove = reject pending (excluded from the
  app, catalog data kept); approved flavours with counts are archived
  (counts frozen out of totals, history intact), never silently deleted;
  every action audited (who/when).
- `PB.getApprovalState(id)` / `PB.isCountable(id)` /
  `PB.getApprovalSummary()` ({countable, pending, rejected, archived,
  catalogTotal}) / `PB.getApprovalAudit(id?)`.
- `PB.approveItem(id,{by,note})` (syncs engine approveItem),
  `PB.rejectItem(id,{by,reason})` (engine removeItem + audit),
  `PB.archiveItem(id,{by,reason})` (freezes inHand/boxes into the
  overlay, clears live counts), `PB.restoreItem(id)` (unarchive with
  counts restored; rejected restore needs engine un-remove support).
- Gating: cards carry `approvalState` + `countable`; pending flavours
  stay visible but locked; archived/rejected leave Count/Verify/By
  Supplier/totals/blockers. Brand stats and Count groups report
  countable totals with `pending` separate ("n of 611" + 88 pending).
  Extension setters (setOrd/setIn/adjust*/assignSupplier) refuse
  uncountable flavours. Engine ask: guard archived like pending in
  setBoxes/setSupplierOverride.
- Overlay: localStorage `puffbuddy.approvals.v1` (audit + archived/
  rejected records); engine approved/removed sets stay authoritative
  for pending state.

### Wholesale manual selection (v1.9, Reddy's no-split rule 2026-12-07)

- Rule: NO automatic split. Reddy ticks lines into each supplier's
  order and sets quantities; the app shows subtotals + a one-supplier
  comparison but never moves a line itself.
- `PB.getWholesaleMatrix()` (brand→series→items, 4 supplier cells,
  ticked state), `PB.setWholesaleTick(supId,id,boxes)` (moves line),
  `PB.tickWholesaleGroup(supId,{brand,series},on)`,
  `PB.getWholesaleTotals()` (per-supplier subtotals + blocked lines +
  bestSingle comparison), `PB.saveWholesaleOrders()` (supplier-scoped
  drafts), `PB.sendWholesaleOrder(supId,{sendAnyway})` (places exactly
  the ticked lines; other counts preserved; blocked lines need
  sendAnyway). Selection persists in `puffbuddy.wholesale.v1`.
  Full spec: `docs/wholesale-spec-for-buddy.md`.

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
- v1.4 send guard: **23/23 pass** — blocker reasons (no-snapshot/all-out), sent order
  with unassigned lines flagged `pricingComplete: false`, post-send assignment reprices
  + audits + persists, no-price/unknown suppliers rejected, guard clean when priced.
- v1.5 decision fields: **21/21 pass** — blocker priority 0, savings math
  ($1.25/box × 4 = $5), cell states + deltaToBest, priority sorting, Count
  exception states (priced / no-supplier / null).
- v1.6 demo seed: **12/12 pass** — history covers all four statuses, sent demo
  order has an unassigned line + priced lines, multiple suppliers used,
  blockers/savings/exceptions present for UI testing.
- v1.7 snapshot honesty + demo guard: **24/24 pass** — checkedLabel/age in
  viewer timezone (Dec 3 seed → "Checked Dec 3", 3 days old on Dec 6 CST),
  columns ×4 + series coverage, blocker/reason labels, guard blocks on real
  data and mutates nothing, force-load backs up, restore returns real boxes
  and removes demo batches/drafts.
- v1.8 approval lifecycle: **30/30 pass** on the Dec 7 build (699 catalog)
  — summary 611 countable / 88 pending, pending locked out of ordering,
  approve syncs engine, reject excludes + audits, archive freezes counts
  with history preserved, restore returns counts, audit trail complete.
  Live-extension total: **251 checks**.
- v1.9 wholesale manual selection: **25/25 pass** on the Dec 7 build —
  tick/move/untick, group tick, subtotals + best-single comparison,
  blocked-line send guard, supplier-scoped draft sends only its lines
  with other counts and remainders preserved, direct send + selection
  clear, per-supplier browse view (in-stock/all-carried/needs filters,
  shelf-count reference, line totals). Live-extension total: **276 checks**.
- v1.10 count finish-line: **33/33 pass** on the Dec 7 build —
  `markChecked` finishes 0/0 as checked-zero (done + explicit zeros,
  progress/totals/groups count it), `clearCount` reopens, partial
  flavours lead `getNextToCount` for Continue, pending flavours
  refuse both calls, `getCostBarData` prices per flavour at best
  prices (Berry Bliss Pod $85 best vs $87.50 assigned) with
  "· N unpriced" labelling and boxes wording, Verify rows carry
  done/checkedZero at priority 3, decisions distinguish
  Reddy-assigned from suggested-best (`assignedByReddy` /
  `suggestedSupplierId`), snapshot info carries mixed-date
  range labels + per-supplier dates, demo guard still blocks
  over checked counts. All 18 suites green (536 checks incl.
  merged variants). Version string `"1.10"` — compare as
  string, never parseFloat.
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
7. Count finish-line (v1.10): ✓ Checked / Done call `markChecked`;
   done rows grey with explicit `IN n · ORD n` + EDIT; Continue via
   `getNextToCount`; cost bar renders `getCostBarData().estCostBestLabel`
   verbatim (per-flavour best prices, unpriced labelled, boxes).
   Verify renders `suggested-best` as a suggestion (never an
   assignment or order total), all four columns with per-supplier
   not-found dates + range banner, blockers first, 611-basis brand
   headers. See `docs/v110-note-for-buddy.md` sections 5–6.

Repo writes beyond this branch need Reddy's approval. — Kenna, for Reddy

### Count finish-line + cost-bar data (v1.10, 2026-12-07)

- `PB.markChecked(id)` finishes a flavour (undecided counts → explicit
  0; real counts preserved); `PB.clearCount(id)` reopens to untouched.
  Cards gain `done` / `checkedZero` / `needsCheck` / `partial`;
  groups/stats/totals gain done counts; filters `{onlyDone}`,
  `{onlyUnchecked}`, `{onlyRemaining}`. Verify items gain
  done/checkedZero (priority 3, no decision).
- `PB.getCountProgress(filter?)` / `PB.getNextToCount(filter?)` back
  Continue (partial flavours first).
- `PB.getCostBarData()`: `estCostBestLabel` prices every ordered
  flavour at its own best selectable price, appends "· N unpriced";
  quantities in boxes. `estCostAssigned` also provided.
- Verify decisions gain `assignedByReddy` / `suggestedSupplierId` /
  `assignmentState` — a best-price fallback is a suggestion, never
  Reddy's assignment, and must not total into an order.
- Snapshot honesty: `getSnapshotInfo()` gains `rangeLabel`
  ("Checked Dec 3–6"), `supplierDates`, `oldestAgeDays`, `mixedDates`;
  not-found cells use their own supplier's date.
- Buddy fold-in: quiet:true batching in bulk setters + wholesale
  audit overlay (`PB.getWholesaleAudit(supplierId?)`,
  `puffbuddy.wholesale.audit.v1`).
- Tests: v1.10 36/36; all suites green. Wiring note:
  `docs/v110-note-for-buddy.md`. Version string "1.10" — never
  parseFloat it.
