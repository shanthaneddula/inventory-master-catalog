# Wholesale spec for Buddy — Reddy decides (no auto-split)

Reddy's rule (2026-12-07): **no automatic split.** Reddy decides which
lines go to which supplier and how many boxes. The screen shows price +
stock and a one-supplier comparison, but never moves a line on its own.
Each supplier's order is placed by Reddy's own tap.

## Screen (Buddy renders; data from v1.9) — two views (Reddy, 2026-12-07)

**View 1 — Overall table.** Brand → line (series) expandable table;
flavour rows inside. Wholesaler columns (AWS · Xpress · FS · Ludicrous
— always all four): price/box + stock (IN / LOW ≤n / OUT / "Not found
Dec 3"). For comparing before choosing.

**View 2 — One wholesaler.** Pick a supplier (and brand): every
in-stock flavour they carry, price + stock badge, Reddy's shelf count
(inHand) and current ORD beside each row so he sees what he needs.
Rows use the ADD + pattern from Reddy's reference photos: "ADD +" →
stepper (remove · n · +) with line total. Reddy can change his mind
and add flavours while browsing — not only pre-counted needs. Running
total cost for that supplier stays visible (lines · boxes · units ·
cost). Filters: in-stock only (default) / all carried / needs only
(ORD > 0).

Both views share one selection:
- Checkbox on flavour rows (tick into the column's supplier),
  line/brand group checkboxes (tick whole group into a supplier),
  column select-all. A flavour ticks to one supplier at a time —
  ticking another column moves it.
- Ticked row shows boxes stepper (defaults to current ORD, else 1);
  Reddy sets quantities.
- Per-supplier subtotal bar: lines · boxes · units · cost; blocked
  lines (OUT / no price / not found) flagged in place.
- Comparison line (informational only): "All from AWS would be $X" vs
  Reddy's selected total. Never applied automatically.
- Actions per supplier: "Save draft" and "Place order". Placing sends
  only that supplier's ticked lines; other counts stay untouched.
  Blocked lines stop the send with a warning (Reddy can send anyway).
- Count stays quantities-only; Review/Verify stays the decision table
  (locked final per your ticket). Wholesale is the ordering screen.

## Data APIs (extension v1.9, committed on Reddy's yes)

- `PB.getWholesaleMatrix()` → brands→series→items {cells per supplier
  {carried,status,pricePerBox,priceLabel,selectable,snapshotLabel},
  ord, inHand, bestSupplierId, ticked:{supplierId,boxes}|null} +
  snapshot banner + approval summary. Countable flavours only.
- `PB.getWholesaleSupplierView(supplierId, {brand, onlyInStock,
  onlyNeeded})` → View 2 data: brands→series→items carried by that
  supplier {pricePerBox, stockStatus/stockLabel, inHand, ord, ticked,
  lineTotal} + per-brand inStockCount/ticked subtotals + supplier
  totals. onlyInStock defaults true; onlyNeeded keeps ORD > 0 rows.
- `PB.setWholesaleTick(supplierId, itemId, boxes)` — boxes>0 ticks
  (moves the line), 0/null unticks.
- `PB.tickWholesaleGroup(supplierId, {brand, series}, on)` — group
  checkbox (boxes = current ORD or 1).
- `PB.getWholesaleTotals()` → perSupplier {lines,boxes,units,cost,
  blockedLines,pricingComplete}, selectedCost, bestSingle (cheapest
  one-supplier cover, comparison only), deltaVsBestSingle.
- `PB.saveWholesaleOrders()` → one saved draft per supplier
  (supplier-scoped: sending it sends only its lines).
- `PB.sendWholesaleOrder(supplierId, {sendAnyway})` → places exactly
  the ticked lines; returns {ok:false, blockers} when ticked lines are
  OUT/unpriced and sendAnyway is not set. Other open counts preserved.
- Selection persists in `puffbuddy.wholesale.v1`.

## Rules the UI must keep

- No auto-assign, no auto-split, no silent quantity changes.
- Blocked ticks are allowed to exist (Reddy may tick an OUT line) but
  flagged; sending needs his explicit send-anyway.
- Pending flavours never appear (611 countable only).
- Snapshot honesty: "Checked Dec 3" banner + "Not found Dec 3" cells.

Tests: v1.9 25/25 on your Dec 7 build; 276 live-extension checks green.
