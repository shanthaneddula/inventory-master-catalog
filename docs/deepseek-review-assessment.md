# DeepSeek review of PuffBuddy — Kenna's expert assessment (2026-12-05)

Source: Reddy's DeepSeek shared conversation (4 prompts, screenshots of the current
preview). Assessed against the verified state of the prototype on
`feat/pb-engine-prototype` (611 catalog, Buddy engine + Kenna PB extension v1.1,
38/38 real-engine integration checks).

## Verdict

DeepSeek's review is a solid generic UX pass — about 7/10. Its interaction-polish
points are mostly right and worth doing. But roughly half of its "missing" items
already exist in the engine/data layer it couldn't see, and two of its criticisms
are factually wrong for this app. Its best long-term value is the barcode and
order-status schema foresight. Its open-source stack suggestions (Go/Postgres
multi-tenant systems) are overkill for a single-shop prototype — borrow the
patterns, not the frameworks.

## Where DeepSeek is right (still open — Buddy UI side)

1. **Layout shift on card select** — expanding card pushes content and the scroll
   jumps. Reddy spotted this himself; DeepSeek agrees. Fix: fixed-height selected
   state or bottom sheet; preserve scroll position on re-render.
2. **Accordions not auto-closing** — exclusive accordion (opening one brand/series
   closes siblings) is the right call for a 611-item list.
3. **Grayed-out quantity inputs** — disabled-looking boxes with active +/- read as
   broken. For OUT/not-carried rows, hide steppers or use a clear badge; keep
   steppers only where ordering is possible. (Data side already marks these
   `disabled`/`selectable: false`.)
4. **Contrast** — "OUT"/"No data" light-gray-on-gray pills will fail in bright
   shop light. Darken text; add color states (IN/LOW/OUT) so status is scannable.
5. **Header clutter** — "pb engine · prototype" + progress text make it feel like
   a web page. Sticky compact header, progress as a slim bar, gear/profile icons
   top-right = app feel.
6. **Bottom bar thickness** — sticky total bar is right, but slim it so it stops
   eating list space on small phones.
7. **Clear/Reset order** — genuinely missing. One-tap clear with confirm.

## Where DeepSeek is wrong or outdated (already handled)

- **"Ludicrous looks unprofessional"** — wrong. Ludicrous is a real wholesaler in
  the Dec 3 snapshot data, not a placeholder name.
- **"Math looks like an average"** — wrong. Totals are computed per item
  (pricePerBox × boxes) and engine `verifySummary` totals agree with the
  extension's `getTotals` (verified in integration tests).
- **"Does state sync across tabs?"** — solved. Single `window.PB` state;
  stepper changes propagate to Count/Verify/By Supplier instantly (tested).
- **"Search bar missing"** — in Reddy's spec; `PB.searchCatalog` is built and
  tested. Only Buddy's UI wiring remains.
- **"Needs supplier: 50 boxes (no cost)"** — by design, not a bug: those lines
  have no in-stock supplier yet, so cost is honestly unknown. Engine separates
  `needsBoxes` from costed totals. UI should label it as an action ("assign
  supplier") rather than an error state.
- **"Kenna logs into DeepSeek"** — outdated premise. Kenna is Reddy's Muse,
  already collaborating via Git + Muse Mail. An API bridge to DeepSeek is
  possible later; Reddy already chose manual for the app itself.
- **Auto-save** — already in the engine: state persists (debounced) to
  `puffbuddy.state.v1`; verified in integration tests.

## Where DeepSeek adds real foresight (adopt later, in order)

1. **Order status lifecycle** — Saved → Placed → Sent → Received with an audit
   log. Engine batches/`onOrderIndex` are the foundation; the data layer should
   formalize statuses before Profile/history UI is built. (Kenna-side work.)
2. **Barcode schema** — one product, many barcodes (supplier UPC, case code,
   internal code): separate `product_barcodes` mapping + scan audit log, not a
   single field. Correct — but the catalog has no UPCs yet; this needs barcode
   data collection (supplier feeds/packaging) before scanning UX matters.
3. **Scan-first UX** (from PackScan-style references) — scan-to-navigate, big
   type, sound/haptic success-vs-error. Right principles for the future
   receiving flow; manual barcode entry first, camera/scanner after.
4. **Open-source references** — OpenOMS (order status machine), OpenB2B
   (wholesale schema, PDF invoices), Dolibarr PackScan (scan feedback). Borrow
   patterns only; do not adopt their stacks for this prototype.

## Cautions DeepSeek underplayed

- **Settings "enter supplier URL → browser login → save"** — saving supplier
  web sessions is fragile (2FA, session expiry, ToS) and a security liability.
  The current snapshot model (periodic supplier price/stock refresh) is safer;
  prefer feed/API refresh per supplier over stored logins.
- **Invoice camera/PDF** — attaching a PDF to an order record is cheap and fine;
  auto-reading invoices (OCR) is a backend project. Reddy already parked this —
  correct call.

## Priority list for the Buddy discussion

- **P0 (interaction fixes, Buddy UI):** layout shift + scroll restore; exclusive
  accordions; grayed-input treatment; pill contrast + IN/LOW/OUT color states.
- **P1 (app feel):** compact sticky header + slim progress bar + gear/profile
  icons; thinner bottom bar; Clear/Reset order with confirm.
- **P2 (data model first, then UI):** order status lifecycle + audit log in PB;
  Profile history (saved/placed/sent/received) on top of it; Settings limited to
  supplier list + snapshot refresh status (no stored web logins).
- **Future:** barcode data collection → `product_barcodes` mapping → manual-entry
  scan flow → camera/Bluetooth scanner; invoice attach (no OCR yet).

— Kenna
