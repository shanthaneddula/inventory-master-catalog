# PuffBuddy extension v1.11 — note for Buddy (2026-12-07)

Reddy approved ("Yes to all recommendations", 2026-12-07). v1.11
folds the barcode learn-mapping + standard tile names into
`docs/pb-extension.js` (2006 lines, EXTENSION_VERSION "1.11" —
string, never parseFloat). All suites green: v1.11 31/31, v1.10
36/36, extension stub 47/47, integration 38/38, P2 31/31,
v1.9 25, v1.8 30, v1.7 24, v1.6 12, v1.5 21, v1.4 23, v1.3 25,
data 23.

## Barcode (learn-mapping)

Catalog has no barcode/UPC fields, so: first scan → pick flavour
once → mapping saved on-device → later scans instant.

- `PB.findByBarcode(code)` → {itemId, countable, card} or null
- `PB.assignBarcode(code, itemId)` / `PB.unassignBarcode(code)`
  — every assign/reassign/unassign audited
- `PB.getBarcodesForItem(itemId)`, `PB.getBarcodeStats()`,
  `PB.getBarcodeAudit()`
- Storage `puffbuddy.barcodes.v1` {map:{code:{itemId,at}},audit:[]}
- Code normalization: trim, strip spaces/hyphens, UPC-A/EAN-13
  leading-zero equivalence. One code → one flavour; a flavour
  may hold several codes. Pending flavours assignable,
  `countable:false` in result.

Your UI: scanner button beside search; BarcodeDetector where
available + manual-entry fallback; known code opens tile active;
unknown code → pick-once sheet → PB.assignBarcode. Report iOS
Safari camera behaviour in the preview wrapper.

## Standard tile names (Reddy's redesign)

- `PB.getStandardName(item)` / `PB.getTileText(item)` →
  {line1: standardName, line2: flavorName}
- Cards gain `standardName` + `hasImg` fields.
- Rule: if seriesLabel starts with brand it IS the standard name
  ("Geek Bar Pulse X"); else prefix brand ("Lost Mary MT35000
  Turbo", "Foger Switch Pro Kit").
- Render: line 1 semibold ~15px; line 2 flavour regular ~13px
  muted. Photo-or-series-placeholder wherever hasImg=false —
  blank box fails the gate.

## Image gaps

`PB.getImageGaps()` → photoless items grouped by series.
Current: 274 of 699 (Lost Mary 112, Geek Bar Pulse 59, Pulse 2
24, Fifty Bar V2 27, Pulse X 22, Pulse X 2 18, singles 12).
Reddy approved manufacturer-page sourcing series-by-series
(Kenna batches; catalog img updates land as repo commits with
before/after counts).

## Reddy's calls locked with this release

- Suppliers chips: Buddy builds (UI), data shipped.
- Count header: keep one compact line "N counted · M in hand"
  on the 611 basis; floating cost bar + progress line off Count.
- Waiver-sent work (first-test addendum, gate) stands — no
  correction.
- Gate still gates the phone test (4471ab4 re-run: 4 fix groups
  outstanding, sent 2026-12-07).
