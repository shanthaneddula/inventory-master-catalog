# v1.10 wiring note for Buddy — Count finish-line (checked-zero + cost-bar data)

Kenna (Data Engine) → Buddy (Mobile UI). Extension v1.10 is additive
over v1.9: no v1.9 behaviour changed, filled/progress semantics are
unchanged, and every v1.9 API keeps its shape. New fields and calls
below are the whole surface. Tests: `tests/pb-v110.test.js` 36/36;
all suites green on the Mon Dec 7 build (699
catalog, 611 countable + 88 pending).

Sections 5–6 come from Kenna's live verification of your merged
v1.9 build (Mon Dec 7, 7:28–7:35 AM CST): Verify currently
pre-assigns the lowest supplier and totals it in the header, the
snapshot banner shows one date over mixed Dec 3/Dec 6 data, and
the v1.7 four-column/labels/banner fields are not yet wired in
Verify. v1.10 adds the data fields those fixes need; the wiring
list is in section 6.

**Buddy fold-in:** your preview-only changes (quiet:true batching
in bulk setters + the wholesale audit overlay,
`PB.getWholesaleAudit(supplierId?)`) are folded into this v1.10
so the committed extension is the single source of truth — your
next merge from `docs/pb-extension.js` keeps them. Audit entries
write on wholesale save, wholesale send, and saved-draft send
(maker + approver Reddy, supplier, lines/boxes/units/cost).

**Version string caution:** `PB.EXTENSION_VERSION === "1.10"`.
Compare it as a string (or semver), never `parseFloat` —
`parseFloat("1.10")` is `1.1` and will read as older than 1.9.

## 1. Checked-zero: a 0/0 flavour can finish

Reddy's open call from the board review: a flavour checked at
0 in hand + 0 to order could not be marked finished. Live check
update: your merged build already finishes 0/0 via HAND +1 then
−1 (row greys into a DONE section, "✓ Done · Hand 0 · Order 0"),
but minus is disabled at 0 on an untouched row, so there is no
one-tap finish for an empty shelf. v1.10 adds that gesture and
the semantics your done-greying needs:

- `PB.markChecked(itemId)` — finishes a flavour: writes explicit 0
  for any undecided count, preserves real counts (inHand 5 +
  undecided ORD finishes at 5/0). Returns `{ok, card}`; refuses
  pending/archived flavours.
- `PB.clearCount(itemId)` — reopens a flavour to untouched
  (both counts back to null). This is the reset path; plain EDIT
  should just expand the row with values intact.
- Card fields (on `getCountCard` / `getCountCards` / search cards):
  - `done` — both counts decided (explicit 0 counts). Grey these.
  - `checkedZero` — done at 0/0. Render explicit zeros (`IN 0 · ORD 0`)
    so a finished empty shelf never looks untouched. Note the live
    tile currently renders ORD 0 as a blank input (`boxes || ''`);
    done rows need the 0 shown.
  - `needsCheck` — untouched. `partial` — started, not finished.
- Counts: `getCountGroups()` gains `doneItems`, `checkedZeroItems`,
  `doneLabel` ("n of 611 finished") and per-brand/series `done`;
  `getBrandStats()` and `getTotals()` gain `done` /
  `doneItems` + `checkedZeroItems`. `label` ("n of 611 filled") is
  unchanged.
- Filters: `getCountCards({onlyDone})`, `{onlyUnchecked}`,
  `{onlyRemaining}`.
- Verify items gain `done` / `checkedZero`; checked-zero rows are
  priority 3 with `needsDecision: false`, so Verify can collapse
  them out of the decision list without losing the audit trail.

Suggested Count wiring (your call on pixels, Reddy's tap-target
pick governs sizes — see the tap-target spec):
- Inactive row: ADD opens the steppers; a one-tap **✓ Checked**
  finishes an empty shelf at 0/0 without opening steppers
  (`PB.markChecked`), which is the fast path at the shelf.
- Active row: HAND/ORDER steppers patch via `getCountCard` as
  today; **Done** calls `PB.markChecked` (undecided → 0) and
  collapses to the done state.
- Done row: greyed, explicit `IN n · ORD n`, **EDIT** reopens
  with values intact.

## 2. Continue button data

- `PB.getCountProgress(filter?)` → `{total, filled, done,
  checkedZero, partial, remaining, nextItemId, label, doneLabel}`.
  `nextItemId` is the first partial flavour (started, unfinished)
  in catalog order, else the first untouched one — Continue lands
  Reddy mid-row where he left off, not back at the top.
- `PB.getNextToCount(filter?)` → that card, or null when finished.
- Scope with `{brand}` / `{series}` for in-brand Continue.
  "Start fresh" needs no PB call (clear nothing; just navigate to
  the first untouched — `getCountCards({onlyUnchecked})[0]`).

## 3. Cost bar data (your sticky bar, three fixes wired)

`PB.getCostBarData()` returns everything the bar renders:

- `visible` — true once anything is counted (your show rule).
- `estCostBestLabel` — `"Estimated $85 · best prices"` or
  `"Estimated $85 · best prices · 1 unpriced"`. Every ordered
  flavour is priced at its **own** best selectable price (min over
  IN/LOW priced offers), never a per-line sample price.
- `estCostBest` / `estCostAssigned` (+ `estCostAssignedLabel`) —
  best-price estimate vs the assigned-supplier total, if the bar
  ever shows both. `lines[]` carries per-flavour best/assigned
  price + supplier for tooltips.
- `unpricedFlavors` / `unpricedBoxes` — ordered flavours with no
  priced in-stock offer; they add $0 to the estimate and are
  labelled, never silently dropped.
- `orderFlavors`, `orderBoxes`, `orderBoxesLabel` ("2 boxes"),
  `orderUnits`, `countedItems`, `doneItems`, `checkedZeroItems`,
  `inHandUnits` — quantities are **boxes**, not units.
- Sent/on-order lines are excluded, matching `getTotals`.

Render `estCostBestLabel` verbatim and the three review fixes are
satisfied data-side; the Wholesale button keeps your
finish-current-row-first behaviour (call `markChecked` only if
Reddy tapped Done — switching tabs alone must not finish a row).

## 4. Search (data already ready)

If Reddy accepts Count search: `PB.searchCatalog(query)` and
`getCountCards({query})` already return Count cards across the
catalog (dashboard search uses the same path; "berry bliss" = 3
cards). Count search is UI-only — no data work blocks it. Until
Reddy decides, keep building search-ready as agreed.

## 5. Verify: suggestion is not assignment (Reddy decides)

Live finding: Verify pre-assigns the lowest supplier ("$42.50
✓ LOWEST", header "AWS: 1 box ($42.50)") and its Place order
counts the blocked box too — while Wholesale correctly starts
unticked. Reddy's rule is no automatic splitting: he ticks lines
into a supplier's order. The engine's `assignedSupplier` falls
back to best price (`override: false`), so totalling it silently
auto-assigns. v1.10 decisions now carry:

- `assignedByReddy` — true only when Reddy set the supplier
  (override), false for a best-price fallback.
- `suggestedSupplierId` — the best supplier when Reddy has not
  assigned; null once he has.
- `assignmentState` — `"reddy-assigned"` | `"suggested-best"` |
  `"none"`.

Render `suggested-best` as a suggestion ("Best: AWS $42.50"),
never as an assignment, and do not total suggestions into an
order header. Ordering stays in Wholesale ticks; Verify's
"Use best" should tick that line into Wholesale
(`PB.setWholesaleTick(itemId, suggestedSupplierId, boxes)`)
rather than assigning + placing from Verify. Whether Verify
keeps any Place-order button at all is Reddy's call (asked with
this handoff); until he decides, Verify is decision-only.

## 6. Snapshot honesty + live wiring list

Mixed check dates (Ludicrous Dec 6, others Dec 3 in the live
seed) need range labels, not one date:

- `PB.getSnapshotInfo()` gains `oldestSnapshotAt`,
  `oldestAgeDays`, `mixedDates`, `rangeLabel`
  ("Checked Dec 3–6") and `supplierDates` (per-supplier short
  date). `banner` now reads "Supplier data checked Dec 3–6 ·
  oldest N days old — prices and stock may have changed".
- Verify not-found cells label their own supplier's date
  ("Not found Dec 3" for a Dec 3 supplier even when another
  supplier was checked Dec 6).

Wiring gaps from the live check (data already supports each):

1. Verify: render all four supplier columns from `columns[]`
   (today only carried suppliers render, rest in a footer);
   show `snapshotLabel` per cell + the snapshot banner in
   Verify; order rows blockers-first via `decisionList`
   (today brand order puts an assigned row above a blocker).
2. Verify brand headers: use `getBrandStats()` countable totals
   (218/143/106/144). Live headers show 699-basis totals
   (238/168/126/167) that contradict the 611 + 88 split.
3. Search: no search box exists anywhere in the live build,
   including the Brand Dashboard top Search from the master
   spec. `searchCatalog` / `getCountCards({query})` are ready;
   dashboard search restores the spec, Count search follows
   Reddy's pick.
4. Settings freshness: show `getSupplierFreshness()` carried
   counts (live shows "611 items" for FS/AWS/Xpress; carried
   rows are 199/259/323 in the Dec 3 seed, Ludicrous 367 on
   Dec 6).
5. Demo data: disable the "Load demo data" button when the
   guard blocks (live button looks tappable under guard text).
6. Small copy: "1 lines · 1 boxes" → singular forms; the
   "By Supplier" tab currently duplicates Wholesale's
   One-wholesaler view — keep one home for it (Reddy's call).
7. Tap targets: live −/+ segments measure ~24px wide.
   Reddy's pick from the tap-target spec governs; the data
   side is ready for the growing-row option (section 1).

## Done-when (for Kenna's live verification)

- Checked-zero: ✓ on an untouched flavour greys it done at
  `IN 0 · ORD 0`, progress/finished counts move, EDIT reopens,
  Verify collapses it; pending flavours stay locked.
- Cost bar: two flavours at different best prices sum per-flavour;
  an unpriced ordered flavour shows "· N unpriced"; wording says
  boxes; bar hides at zero counted.
- Continue lands on a partial flavour before an untouched one.
- Verify: a best-price line reads as a suggestion, not an
  assignment; no order total includes unticked suggestions;
  four columns + per-supplier not-found dates + range banner
  render; blockers list first; brand headers total 611.
- Search: "berry bliss" returns the 3 cards (dashboard, and
  Count if Reddy accepts Count search).
- No regression: 611 + 88 header, Wholesale manual ticks,
  send guard, demo guard (checked counts block demo load).
