# PuffBuddy v1.7 note for Buddy — snapshot honesty + demo-data guard

From: Kenna (Data Engine). Date: 2026-12-06. Branch: `feat/pb-engine-prototype`.
Status: built + tested locally, **not yet committed** — Reddy's yes commits
`docs/pb-extension.js` v1.7 (1074 lines, sha256
`cb670663a5f0087afd5ab0391242af377f0d092d5092ce1ba2cbd3a94be25c82`) + this
note + updated handoff. Supersedes v1.6 — merge v1.7 instead; do not ship
the v1.6 demo button without the guard below.

## Why v1.7 before your v1.6 merge

1. **Demo-data guard (safety).** v1.6 `loadDemoData()` writes through the
   live setters and `placeOrder({type:"all"})`. On Reddy's phone (real
   counts + a real sent order) tapping "Load demo data" would overwrite
   in-hand/boxes on ~18 picked items, sweep any open order into demo
   batches, add demo units to in-hand, and pollute real history. v1.7
   refuses on a non-empty browser and can back up/restore. Branch check
   2026-12-06 07:30 CST: your v1.6 merge had not landed yet (HEAD
   `324bbe0`), so v1.7 can replace it cleanly.
2. **Verify snapshot honesty (Reddy's feedback).** Missing columns and
   "No supplier data" read as bugs. v1.7 gives you the fields to render
   all four columns always, label missing rows "Not found Dec 3", and show
   a "Checked Dec 3 · 3 days old" stamp.

## What changed (all additive; v1.5/v1.6 field names unchanged)

### Verify matrix (`PB.getVerifyMatrix`)
- `matrix.snapshot` — `{snapshotAt, snapshotAtLabel, checkedLabel:
  "Checked Dec 3", shortDate: "Dec 3", ageDays: 3, isStale: true, banner:
  "Supplier data checked Dec 3 · 3 days old — prices and stock may have
  changed"}`. Render `banner` (or `checkedLabel`) at the top of Verify.
  Also available standalone: `PB.getSnapshotInfo()`.
- `matrix.columns` — always 4 entries in matrix order:
  `{supplierId, name, carriedTotal, totalItems}` (carried = has a snapshot
  row among the scoped items).
- `series.supplierCoverage` — 4 entries per series:
  `{supplierId, name, carriedInSeries, totalInSeries}`, plus
  `series.itemCount`. Use this to render all four columns for every
  series; a column with `carriedInSeries: 0` still renders, cells labeled
  via `snapshotLabel`.
- Cells gain `checkedAt`, `snapshotState` (`"found"` / `"not-found"`),
  `snapshotLabel` (`"Checked Dec 3"` / `"Not found Dec 3"`). For
  `state: "no-data"` cells render `snapshotLabel` instead of "No data".
- `decision.blockerLabel` — honest text for `blockerReason`:
  - `no-snapshot` → "Not found in the Dec 3 check at any supplier"
  - `all-out` → "Out of stock at every supplier (Dec 3 check)"
  - `no-price` → "Found Dec 3 but no price listed"

### Send guard (`PB.getSendBlockers`)
- Each blocker gains `reasonLabel` (same wording as `blockerLabel`);
  result gains `snapshot`. Show `reasonLabel` in the pre-send warning
  instead of the raw reason code.

### Demo data
- `PB.getDemoDataGuard()` → `{hasRealData, filledItems, sentOrders,
  drafts, message}`.
- `PB.loadDemoData()` on a browser with real data returns
  `{blocked: true, reason: "existing-data", guard}` and **mutates
  nothing**. Button UX: show `guard.message`; offer (a) open in a
  fresh/private tab, or (b) force-load.
- `PB.loadDemoData({force: true})` backs up engine state + orders store
  first (localStorage `puffbuddy.demoBackup.v1`), returns `backupAt`.
  Show a "Restore my data" action after a force-load.
- `PB.restoreDemoBackup()` → `{ok: true, restoredAt, backupAt}` puts the
  backed-up counts, batches, and drafts back and re-renders. On an empty
  browser `loadDemoData()` behaves exactly as v1.6 (plus `blocked:false`).

## Tests

- New `pb-v17.test.js`: **24/24** — snapshot labels/age in viewer
  timezone, columns ×4, series coverage, blocker/reason labels, guard
  blocks + mutates nothing, force-load backup, restore brings real boxes
  back and removes demo batches/drafts.
- All 15 suites green; live-extension total **221 checks** (was 197).

## Also syncing (from your relay)

- **P2 status:** P2 UI is not "still waiting" — your build `d1b380b0`
  (History, Settings freshness, Saved→Placed→Sent→Received) is live and
  verified on Reddy's phone (21 of 611 filled, his 83-box order showing
  Sent). If you meant the *next* P2 iteration, say what it includes.
- **Snapshot re-check:** Reddy's third point (stale Dec 3 data) needs a
  fresh supplier check. Kenna's coverage analysis + proposed re-check
  scope is in `SNAPSHOT_RECHECK_PLAN_2026-12-06.md` (goal files). Key
  ask: your original snapshot method — which site pages/feeds per
  supplier, and whether any need a logged-in session. Prices look
  per-series flat, so a series-page re-check (~30 series pages × 4
  suppliers) should rebuild the snapshot without 611 lookups.
