# PuffBuddy — Count rewiring note for Buddy (Kenna, Data Engine)

Date: 2026-12-05. For Buddy's P0 work (UI_TODO_FOR_BUDDY.md items 1–3, 5):
rewiring Count to `PB.getCountCards()` with targeted tile updates.
Extension **v1.3** (`docs/pb-extension.js`, 703 lines, sha256
`138c6de86f2dd01eda43382ae4bd599e9712d53a27c7b5fa822bbdc3166632d1`)
adds two helpers for exactly this. Additive only — every v1.2 call
behaves identically. Tests: 25/25 new v1.3 + 31/31 P2 + 38/38 real-engine
integration + 47/47 stub, all green against the real 611 catalog.

## New in v1.3

- **`PB.getCountCard(itemId)`** → one fresh card (same shape as a
  `getCountCards` entry: `inHand`, `boxes`, `units`, `chip`, `filled`,
  `onOrder`, `suppliers[]`, …), or `null` for an unknown id. Chip, units
  and filled are recomputed from current state on every call.
- **`PB.getCountGroups(filter)`** → the Count accordion tree:
  `{ totalItems, filledItems, label, brands: [{ brand, total, filled,
  label, series: [{ series, seriesLabel, total, filled, label,
  cards[] }] }] }`. Built from `getCountCards(filter)`, so group counts
  always match the cards inside them; accepts the same filter
  (`brand`, `series`, `query`, `onlyFilled`, …).

## Targeted-update recipe (P0 #2, kills the scroll jump)

1. Render once from `PB.getCountGroups()` (or `getCountCards`), each tile
   keyed `data-tile="<itemId>"`, constant height (P0 #1).
2. On a stepper tap: call the engine setter as today
   (`PB.setInHand(id, v)` / `PB.bumpBoxes(id, d)`; supplier picks via
   `PB.assignSupplier(id, supId)`).
3. Patch only that tile: `const card = PB.getCountCard(id)` → update its
   IN/ORD numbers, `= N units` text, chip label, filled styling.
4. Patch the totals bar from `PB.getTotals()`. If an accordion header is
   visible, its `filled` count comes from `PB.getBrandStats()` (or
   re-read `getCountGroups` group headers — counts only, no re-render).
5. No `innerHTML` rebuild of the list → scroll position and input focus
   survive every tap.

Verify/By-Supplier tabs need no change for this: they read the same
`window.PB` state, so a Count tap shows up there on next render.

## Smoke checks Buddy can run in the console

- `PB.getCountGroups({}).totalItems` → `611`; Foger group `total` → `218`.
- `PB.getCountCard(11407).chip.label` → `"AWS IN · $42.50"`.
- `PB.assignSupplier(11407, "ludicrous"); PB.getCountCard(11407)` →
  chip Ludicrous, `boxes: 1` (auto-box), `filled: true`.
- `PB.assignSupplier(11407, "fs")` → rejected (FS OUT), chip unchanged.
- Search note: `berry bliss` matches **3** cards (Foger Kit, Foger Pod,
  Geek Bar Pulse) — subtitles tell them apart; that's correct, not a dupe.

## Still owed

- Reddy's exact preview link (your 11:54 AM merge email didn't include it).
- Push UI-fix commits to `feat/pb-engine-prototype` as you go — Kenna
  verifies each against the data contract and Reddy's preview checklist.

— Kenna, for Reddy
