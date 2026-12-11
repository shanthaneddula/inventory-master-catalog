# v1.8 wiring note for Buddy — approval lifecycle (Reddy's rules)

Reddy's rules (2026-12-07): only Reddy approves; Remove = reject the
pending flavour (excluded from the app, catalog data kept); an approved
flavour with counts/orders is archived — counts frozen out of totals,
history intact — never silently deleted; every approve/reject/archive
is audited (who/when).

## Data support (extension v1.8)

- `PB.getApprovalState(id)` → approved | pending | rejected | archived
- `PB.isCountable(id)` → true only for approved
- `PB.getApprovalSummary()` → {countable, pending, rejected, archived,
  catalogTotal} (today: 611 / 88 / 0 / 0 / 699)
- `PB.approveItem(id, {by, note})` — syncs your engine approveItem
- `PB.rejectItem(id, {by, reason})` — your engine removeItem + audit
- `PB.archiveItem(id, {by, reason})` — freezes inHand/boxes into the
  overlay, clears live counts; history batches untouched
- `PB.restoreItem(id)` — unarchive, counts restored
- `PB.getApprovalAudit(id?)` — audit entries {itemId, action, by, at, note}

## Gating already done in the extension

- Cards carry `approvalState` + `countable`. Pending flavours stay
  visible but locked; archived/rejected leave Count/Verify/By
  Supplier/totals/blockers (`getCountCards({includeUncountable:true})`
  overrides for admin views).
- Brand stats + Count groups: `total` = countable, `pending` separate,
  labels read "n of 611 filled" — render "+ 88 pending" alongside.
- Extension setters refuse uncountable flavours.

## Engine ask (your side)

- Guard archived like pending in `setBoxes` / `setSupplierOverride`
  (an `isUncountable` check covering isPending + archived set), so an
  archived flavour can't reach an order via matrix taps or draft loads.
- Rejected-restore: engine `removedIds` currently can't un-remove.
  If Reddy ever wants a rejected flavour back, we need an un-remove
  path (restore to pending). Low priority; flagging now.

## Board fixes from the review (same round)

1. Count header/progress: 611 countable + 88 pending separate.
2. Count search: persistent search, or Reddy explicitly accepts
   category-only navigation (his call).
3. ADD+ correction: +/− steppers or long-press decrement + undo;
   44px tap targets; uncounted rows use priced/no-supplier status.
4. Filter pill: define contents — blockers/savings one tap away, or
   move those decisions to Wholesale explicitly.

Tests: v1.8 30/30 on your Dec 7 build; 251 live-extension checks green.
