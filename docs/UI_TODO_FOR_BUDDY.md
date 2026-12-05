# PuffBuddy — Final UI to-do list for Buddy (2026-12-05)

Agreed in Reddy + Kenna + DeepSeek discussion. Data side (Kenna) is done and
committed on `feat/pb-engine-prototype`: `docs/pb-extension.js` v1.1
(47/47 stub tests, 38/38 real-engine integration), `docs/pb-data.js`,
`docs/pb-data-handoff.md`. Items below are Buddy's UI work unless marked Kenna.

## Decisions locked

- **Layout shift fix = constant-height cards + targeted updates, NOT a bottom
  sheet for counting.** Counting is high-frequency stepper work across 611
  items; a sheet per item adds open/close taps and breaks thumb rhythm.
  Bottom Sheet stays for supplier selection (per spec) and item detail only.
- **No stored supplier web logins.** Settings v1 = supplier list + snapshot
  freshness/refresh status. (Wholesalers don't offer OAuth for this; saved
  browser sessions are fragile and a security liability.)
- **Profile history ships read-only first** from existing engine batches;
  Saved/Placed/Received lifecycle comes after a small data-layer status model.

## P0 — interaction fixes

1. **Constant-height count cards.** Card height must not change across states:
   move "= N units" inline into the controls row; Hold becomes a visual state
   (border/flag), not an extra pill line; reserve meta-row space for
   Sent-today / Last-ordered. (Root cause: `tileHTML` conditional lines.)
2. **Targeted tile updates.** Stop rebuilding the whole list on every tap
   (`renderCount` innerHTML swap). Update only the tapped tile
   (`[data-tile="<itemId>"]`) + totals bar. Preserves scroll + input focus.
   Rewire Count to `PB.getCountCards()` while doing this.
3. **Exclusive accordions.** Opening a brand/series closes siblings (Count and
   By Supplier).
4. **Grayed-input treatment.** OUT / not-carried rows: no steppers, clear badge
   instead. Data marks these `disabled`/`selectable: false` in matrix cells
   and `offer` in By Supplier.
5. **By Supplier filter fix.** `renderSupplier()` currently trees the whole
   catalog, so brand counts ignore the selected supplier. Build the tree from
   `PB.getBySupplier(supId).items` (carried only) so counts and rows match the
   dropdown.
6. **Contrast + status colors.** Darken OUT/No-data pill text; IN/LOW/OUT get
   distinct color states, scannable in bright light.

## P1 — app feel

7. **Header:** compact sticky header; "79 of 611 filled" becomes a slim
   progress bar; gear (Settings) + profile icons top-right; drop
   "pb engine · prototype" from the main header.
8. **Bottom bar:** keep sticky totals, make it slimmer; keep
   `padding-bottom: 120px` scroll clearance per spec.
9. **Clear/Reset order** with confirm (Verify tab). Data: zero boxes via PB
   calls; Kenna confirms no state side effects.
10. **Search wiring:** top Search uses `PB.searchCatalog()` (built, tested);
    results replace brand cards while typing, per spec.

## P2 — new pages (data model first where noted)

11. **Profile → History (read-only v1):** list sent batches from engine state
    (date, supplier, boxes, cost). Kenna exposes a `PB.getOrderHistory()`
    helper if Buddy wants it shaped.
12. **Order status lifecycle (Kenna, data layer):** Saved → Placed → Sent →
    Received + status-change audit log in PB state; Profile filters on top.
    No server backend needed — state stays local for the prototype.
13. **Settings v1:** supplier list (AWS, Xpress, FS, Ludicrous) with snapshot
    checked-at + stale indicator (data already carries `checkedAt`/`stale`);
    "refresh snapshot" action stubbed until supplier feeds are wired.
    No URL-login/session saving.

## Future (parked, agreed)

- Barcode: collect UPCs (supplier feeds/packaging) → `product_barcodes`
  one-to-many mapping + scan audit → manual-entry scan flow → camera/Bluetooth
  scanner with scan-first UX (big type, sound/haptic feedback).
- Invoice attach to order record (no OCR yet).
- Open-source pattern references only: OpenOMS (order status machine),
  OpenB2B (wholesale schema/PDF invoices), Dolibarr PackScan (scan feedback).

## Merge reminder

Paste `docs/pb-extension.js` after `pb-engine` + `pb-seed`; integration proof
38/38 on the real engine already sent. Push Reddy's preview link and reply
with the link; Reddy's 5-minute preview test checklist is ready.
