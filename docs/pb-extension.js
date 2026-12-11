/*
 * PuffBuddy — PB extension: Verify matrix + By Supplier (Kenna, Data Engine)
 * v1.10 (2026-12-07) — Count finish-line: checked-zero + cost-bar data.
 * Folds in Buddy's preview-only changes (quiet:true batching in bulk
 * setters + wholesale audit overlay, PB.getWholesaleAudit) so the
 * committed extension is the single source of truth.
 * A flavour is "done" when both counts are decided (inHand and boxes
 * both set, 0 counts); "checkedZero" is done at 0 in hand + 0 to order
 * (shelf checked, need none) so Buddy can grey it out as finished with
 * EDIT to reopen. PB.markChecked(id) finishes a flavour by writing
 * explicit 0 for any undecided count; PB.clearCount(id) reopens it
 * (both back to null). Cards/groups/stats/totals gain done +
 * checkedZero + needsCheck/partial fields; PB.getCountProgress() and
 * PB.getNextToCount() back Buddy's Continue button (partial first).
 * PB.getCostBarData() prices every ordered flavour at its OWN best
 * selectable price (never a per-line sample), labels unpriced flavours
 * ("Estimated $X · best prices · N unpriced"), and speaks boxes, not
 * units — the three data fixes from Kenna's cost-bar review. Verify
 * items gain done/checkedZero so checked-zero rows can collapse.
 * Snapshot honesty for mixed check dates: snapshotInfo gains
 * oldestSnapshotAt/rangeLabel/supplierDates, the banner reads
 * "checked Dec 3–6 · oldest N days old", and not-found cells label
 * their own supplier's date. Verify decisions gain assignedByReddy
 * / suggestedSupplierId / assignmentState so a best-price
 * suggestion is never rendered as Reddy's assignment.
 * Additive over v1.9; filled/progress semantics unchanged.
 * v1.9 (2026-12-07) — Wholesale manual selection per Reddy's rule: NO
 * automatic split. Reddy ticks lines into each supplier's order
 * (PB.setWholesaleTick / tickWholesaleGroup), sees per-supplier
 * subtotals + a one-supplier comparison (PB.getWholesaleTotals), saves
 * per-supplier drafts (PB.saveWholesaleOrders) and places exactly what
 * he ticked (PB.sendWholesaleOrder; blocked lines need his sendAnyway).
 * Supplier-scoped drafts send only their lines; other counts preserved.
 * v1.8 (2026-12-07) — approval lifecycle per Reddy's rules: only Reddy
 * approves; Remove = reject pending (excluded, catalog data kept);
 * approved flavours with counts are archived (frozen, history intact),
 * never silently deleted; every action audited (who/when). Pending /
 * archived / rejected flavours are locked out of counts, orders,
 * matrix, totals and blockers. Additive over v1.7.
 * v1.7 (2026-12-06) — snapshot honesty + demo-data guard. Verify matrix and
 * send blockers gain a snapshot block {snapshotAt, checkedLabel "Checked
 * Dec 3", ageDays, isStale, banner}; cells gain checkedAt, snapshotState
 * (found/not-found) and snapshotLabel ("Not found Dec 3" — a missing row
 * means "not in the Dec 3 check", not "supplier doesn't carry it");
 * decisions/blockers gain blockerLabel/reasonLabel in the same honest
 * wording; matrix gains columns[] (always all 4 suppliers) and each series
 * gains supplierCoverage so the UI renders every column instead of hiding
 * empty ones. PB.loadDemoData(opts) now refuses to touch a browser that
 * already holds real counts/orders (returns {blocked:true,...}, mutates
 * nothing); {force:true} backs up state+orders first and
 * PB.restoreDemoBackup() puts them back. Additive over v1.6.
 * v1.6 (2026-12-06) — PB.loadDemoData(): deterministic example data across
 * all 4 suppliers for testing in a fresh browser/profile (working counts,
 * saved + placed drafts, a received order, a sent order with one unassigned
 * line for the repair flow). Additive over v1.5.
 * v1.5 (2026-12-06) — Verify decision fields for the dense decision table:
 * each matrix item gains decision {priority 0 blocker / 1 savings available /
 * 2 ok / 3 no order, needsDecision, blockerReason, bestSupplierId,
 * savingsPerBox/Total}; cells gain state (assigned-best/assigned/best/
 * available/out/no-data), isBest, deltaToBest; result gains decisionCounts +
 * globally priority-sorted decisionList; items sort priority-first within
 * series. Additive over v1.4.
 * v1.4 (2026-12-05) — send guard + post-send repair: PB.getSendBlockers()
 * lists lines that would send with no supplier/price (reason no-snapshot /
 * all-out / no-price) so the UI can warn before Place Order;
 * PB.assignBatchLineSupplier(orderId, itemId, supplierId) assigns a supplier
 * to a sent/received batch line (overlay + audit, totals repriced); history
 * lines carry needsSupplier / assignedAfterSend, totals carry
 * pricingComplete + unassignedBoxes/Lines, supplier buckets flag
 * isUnassigned. Additive over v1.3.
 * v1.3 (2026-12-05) — Count-rewiring support for Buddy's P0 targeted tile
 * updates: PB.getCountCard(itemId) returns one fresh card (chip, units,
 * filled, onOrder recomputed) so a stepper tap can patch only that tile +
 * PB.getTotals(), no full-list rebuild; PB.getCountGroups(filter) returns
 * the Brand -> Series accordion tree (cards + per-group filled counts)
 * built from getCountCards, so Count accordion counts always match the
 * cards inside them. Additive only — no v1.2 behavior changed.
 * v1.2 (2026-12-05) — P2 additions over v1.1: getBySupplier brand/series
 * groups, order history + Saved->Placed->Sent->Received lifecycle with audit
 * log (localStorage 'puffbuddy.orders.v1'), supplier snapshot freshness.
 * v1.1 (2026-12-05) — engine-alignment patch over v1.0. Drop-in replacement:
 * same paste position (AFTER pb-engine + pb-seed in
 * docs/preview-pb-engine.html, branch feat/pb-engine-prototype).
 *
 * v1.1 changes (all align the extension with the preview engine's own
 * semantics in preview_engine.js, so the extension and the engine's
 * built-in Verify/Count rendering agree):
 *  1. getVerifyMatrix() default scope now matches engine matrixReport():
 *     rows are items counted (inHand != null) or ordered (boxes > 0);
 *     sent/on-order items are excluded. Pass { showAll: true } for the
 *     v1.0 full-catalog matrix. Result adds { totalItems, scope }.
 *  2. assignSupplier() now mirrors engine pickMatrixCell(): tapping a
 *     supplier cell assigns it AND auto-adds 1 box when ORD is 0, so the
 *     line appears in Verify totals. Pass { autoBox: false } (or use
 *     selectSupplier) to assign without touching qty.
 *  3. chipFor() now mirrors engine supplierLine(): the chip shows the
 *     effective supplier (assigned, else best row — an OUT row still
 *     informs), "No snapshot" when no supplier row exists, LOW shown as
 *     "● LOW ≤qty", plus assigned/needsSupplier/stale/checkedAt fields.
 *  4. Cards/matrix/By-Supplier items carry onOrder info (engine
 *     onOrderIndex); By Supplier summary boxes/cost exclude sent items
 *     (sentBoxes reported separately) and add assigned-only cost fields
 *     (assignedBoxes/assignedUnits/assignedCost) matching verifySummary.
 *  5. Compatibility aliases for the earlier pb-data.js handoff names, so
 *     UI coded against either handoff works: getBrands, search,
 *     getCountItems, getSupplierOptions, selectSupplier, adjustIn,
 *     adjustOrd, setIn, setOrd, getTotals, formatQty. Cards also carry
 *     ord / chosenSupplier / isChosenSupplier alias fields.
 * No CSS, no DOM rendering. State changes go through PB calls only.
 */
(function () {
  "use strict";
  var PB = window.PB;
  if (!PB) { console.warn("[pb-ext] window.PB not found — load after pb-engine"); return; }

  var MATRIX_ORDER = ["aws", "xpress", "fs", "ludicrous"]; // Verify column order (Task 3)

  function supById(id) {
    var s = PB.supplierById;
    if (typeof s === "function") return s(id);
    if (s && typeof s.get === "function") return s.get(id); // engine exposes a Map
    for (var i = 0; i < PB.SUPPLIERS.length; i++) if (PB.SUPPLIERS[i].id === id) return PB.SUPPLIERS[i];
    return null;
  }
  function money(v) { return v == null ? "—" : "$" + (Number(v) % 1 === 0 ? String(Number(v)) : Number(v).toFixed(2)); }
  function subtitle(c) { return c.brand + " · " + (c.seriesLabel || c.series || ""); }
  function filledOf(e) { return e.inHand != null || e.boxes != null || !!e.hold; }
  function countedOf(e) { return e.inHand != null || (e.boxes || 0) > 0; } // engine matrixReport row rule
  /* v1.10 finish-line semantics: "done" = both counts decided (explicit
     0 counts as decided; null = undecided). "checkedZero" = done at
     0 in hand + 0 to order — the shelf was checked and nothing is
     needed, so the row can finish/grey out instead of looking
     untouched forever. filled (progress) is unchanged. */
  function doneOf(e) { return e.inHand != null && e.boxes != null; }
  function checkedZeroOf(e) { return e.inHand === 0 && e.boxes === 0; }
  function statusDisplay(status, qty) {
    if (status === "LOW") return "● LOW" + (qty != null ? " ≤" + qty : "");
    return status;
  }
  /* v1.7 snapshot honesty: a missing snapshot row means "not found in the
     last supplier check", never "this supplier doesn't carry it". Labels
     carry the check date so staleness is always visible in the UI. */
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function shortDate(ts) {
    if (ts == null) return "—";
    var d = new Date(ts);
    return MONTHS[d.getMonth()] + " " + d.getDate();
  }
  function snapshotInfo() {
    var fr = PB.getSupplierFreshness();
    var at = fr.snapshotAt;
    /* Calendar-day age in the viewer's timezone: a Dec 3 evening check
       reads "3 days old" on Dec 6, matching how the date is spoken. */
    var ageDays = null;
    if (at != null) {
      var a = new Date(at), b = new Date();
      var da = new Date(a.getFullYear(), a.getMonth(), a.getDate());
      var db = new Date(b.getFullYear(), b.getMonth(), b.getDate());
      ageDays = Math.max(0, Math.round((db - da) / 86400000));
    }
    var checkedLabel = at == null ? "Not checked yet" : "Checked " + shortDate(at);
    var isStale = fr.suppliers.some(function (s) { return s.isStale; });
    /* v1.10 mixed-date honesty: suppliers are not always checked on
       the same day (live Dec 7 build: Ludicrous Dec 6, others Dec 3).
       A single "checked Dec 6" banner overstates the Dec 3 data, so
       the banner carries the range and the OLDEST age, and cells can
       label "Not found" with their own supplier's date. */
    var oldestAt = null, supplierDates = {};
    fr.suppliers.forEach(function (s) {
      if (s.checkedAt != null) {
        supplierDates[s.supplierId] = shortDate(s.checkedAt);
        if (oldestAt == null || s.checkedAt < oldestAt) oldestAt = s.checkedAt;
      }
    });
    var oldestAgeDays = null;
    if (oldestAt != null) {
      var oa = new Date(oldestAt), ob = new Date();
      oldestAgeDays = Math.max(0, Math.round(
        (new Date(ob.getFullYear(), ob.getMonth(), ob.getDate())
        - new Date(oa.getFullYear(), oa.getMonth(), oa.getDate())) / 86400000));
    }
    var mixedDates = oldestAt != null && at != null && shortDate(oldestAt) !== shortDate(at);
    var rangeEnd = "";
    if (mixedDates) {
      var dOld = new Date(oldestAt), dNew = new Date(at);
      rangeEnd = (dOld.getMonth() === dNew.getMonth() && dOld.getFullYear() === dNew.getFullYear())
        ? String(dNew.getDate()) : shortDate(at);
    }
    var rangeLabel = at == null ? "Not checked yet"
      : mixedDates ? "Checked " + shortDate(oldestAt) + "–" + rangeEnd
      : checkedLabel;
    var banner = at == null ? "No supplier check on file yet"
      : "Supplier data " + (mixedDates
          ? "checked " + shortDate(oldestAt) + "–" + rangeEnd
            + " · oldest " + oldestAgeDays + (oldestAgeDays === 1 ? " day" : " days") + " old — prices and stock may have changed"
          : "checked " + shortDate(at) + (ageDays > 0
            ? " · " + ageDays + (ageDays === 1 ? " day" : " days") + " old — prices and stock may have changed"
            : " · today"));
    return {
      snapshotAt: at, snapshotAtLabel: fr.snapshotAtLabel,
      oldestSnapshotAt: oldestAt, oldestAgeDays: oldestAgeDays,
      mixedDates: mixedDates, rangeLabel: rangeLabel, supplierDates: supplierDates,
      checkedLabel: checkedLabel, shortDate: shortDate(at),
      ageDays: ageDays, isStale: isStale, banner: banner
    };
  }
  function blockerLabelFor(reason, snap) {
    var when = snap && snap.snapshotAt != null ? snap.shortDate : null;
    if (reason === "no-snapshot") return when ? "Not found in the " + when + " check at any supplier" : "No supplier check on file";
    if (reason === "all-out") return when ? "Out of stock at every supplier (" + when + " check)" : "Out of stock at every supplier";
    if (reason === "no-price") return when ? "Found " + when + " but no price listed" : "Found but no price listed";
    return null;
  }
  function onOrderMap() {
    if (typeof PB.onOrderIndex !== "function") return new Map();
    var m = PB.onOrderIndex();
    if (m && typeof m.get === "function") return m;
    var out = new Map();
    if (m) Object.keys(m).forEach(function (k) { out.set(Number(k), m[k]); });
    return out;
  }

  function offerRow(c, sup) {
    var rows = PB.snapshotFor(c.id);
    var row = null;
    for (var i = 0; i < rows.length; i++) if (rows[i].supplier.id === sup.id) row = rows[i];
    if (!row) {
      return { supplierId: sup.id, name: sup.name, carried: false, status: "—",
               statusLabel: "Not carried", qty: null, pricePerBox: null, priceLabel: "—",
               stale: false, selectable: false };
    }
    var label;
    if (row.status === "OUT") label = "Out of stock";
    else if (row.pricePerBox == null) label = "No data";
    else if (row.status === "LOW") label = statusDisplay("LOW", row.qty);
    else label = row.qty != null ? row.qty + " in stock" : "In stock";
    return {
      supplierId: sup.id, name: sup.name, carried: true,
      status: row.status, // IN | LOW | OUT
      statusLabel: label,
      qty: row.qty, pricePerBox: row.pricePerBox, priceLabel: money(row.pricePerBox),
      stale: !!row.stale, checkedAt: row.checkedAt,
      selectable: row.status !== "OUT" && row.pricePerBox != null
    };
  }
  function allOffers(c) { return PB.SUPPLIERS.map(function (s) { return offerRow(c, s); }); }

  /* Mirrors engine supplierLine(): effective = assigned, else best row. */
  function chipFor(c) {
    var assigned = PB.assignedSupplier(c.id);
    var best = typeof PB.bestSupplier === "function" ? PB.bestSupplier(c.id) : null;
    var eff = assigned || best;
    var boxes = PB.get(c.id).boxes || 0;
    if (!eff) {
      return { supplierId: null, label: "No snapshot", status: "—", statusLabel: "No snapshot",
               priceLabel: "—", assigned: false, override: false, stale: false,
               needsSupplier: boxes > 0 };
    }
    return {
      supplierId: eff.supplier.id,
      label: eff.supplier.name + " " + statusDisplay(eff.status, eff.qty) + " · " + money(eff.pricePerBox),
      status: eff.status, statusLabel: statusDisplay(eff.status, eff.qty),
      priceLabel: money(eff.pricePerBox), stale: !!eff.stale, checkedAt: eff.checkedAt,
      assigned: !!assigned, override: !!(assigned && assigned.override),
      needsSupplier: !assigned && boxes > 0
    };
  }

  /* ============ v1.8: approval lifecycle (Reddy's rules) ============
     Only Reddy approves. Remove = reject a pending flavour (excluded
     from the app; catalog data is never deleted). An approved flavour
     with counts/orders is archived — counts frozen out of totals,
     history intact — never silently deleted. Every approve / reject /
     archive / restore writes an audit entry (who/when). Approval state
     syncs with the engine (approveItem / removeItem / isPending) when
     present; the overlay (puffbuddy.approvals.v1) holds audit +
     archived/rejected records + a fallback approved set. */
  var APPROVALS_KEY = "puffbuddy.approvals.v1";
  /* Capture engine approval functions before the extension wraps them. */
  PB._engineApproveItem = (typeof PB.approveItem === "function") ? PB.approveItem : null;
  PB._engineRemoveItem = (typeof PB.removeItem === "function") ? PB.removeItem : null;
  PB._engineIsPending = (typeof PB.isPending === "function") ? PB.isPending : null;
  function loadApprovals() {
    try {
      var raw = (typeof localStorage !== "undefined") ? localStorage.getItem(APPROVALS_KEY) : null;
      var o = raw ? JSON.parse(raw) : null;
      if (o && o.audit && o.archived && o.rejected) return o;
    } catch (e) {}
    return { audit: [], archived: {}, rejected: {}, approvedFallback: {} };
  }
  function saveApprovals(o) {
    try { if (typeof localStorage !== "undefined") localStorage.setItem(APPROVALS_KEY, JSON.stringify(o)); } catch (e) {}
  }
  function approvalAudit(o, itemId, action, by, note) {
    o.audit.push({ itemId: Number(itemId), action: action, by: by || "Reddy", at: Date.now(), note: note || "" });
  }
  function enginePending(id) {
    if (PB._engineIsPending) return !!PB._engineIsPending(id);
    var c = PB.byId.get(Number(id));
    return !!(c && c.pendingApproval);
  }
  function approvalStateOf(id) {
    var o = loadApprovals();
    if (o.archived[id]) return "archived";
    if (o.rejected[id]) return "rejected";
    if (o.approvedFallback[id]) return "approved";
    return enginePending(id) ? "pending" : "approved";
  }
  function isCountable(id) { return approvalStateOf(id) === "approved"; }

  PB.getApprovalState = function (itemId) { return approvalStateOf(Number(itemId)); };
  PB.isCountable = function (itemId) { return isCountable(Number(itemId)); };
  PB.getApprovalSummary = function () {
    var s = { countable: 0, pending: 0, rejected: 0, archived: 0, catalogTotal: PB.catalog.length };
    var o = loadApprovals();
    PB.catalog.forEach(function (c) {
      var st = o.archived[c.id] ? "archived" : o.rejected[c.id] ? "rejected"
        : o.approvedFallback[c.id] ? "approved" : (enginePending(c.id) ? "pending" : "approved");
      if (st === "approved") s.countable++; else s[st]++;
    });
    s.rejected += Object.keys(o.rejected).filter(function (id) { return !PB.byId.get(Number(id)); }).length;
    return s;
  };
  PB.getApprovalAudit = function (itemId) {
    var a = loadApprovals().audit;
    if (itemId == null) return a.slice();
    return a.filter(function (e) { return e.itemId === Number(itemId); });
  };
  PB.approveItem = function (itemId, opts) {
    opts = opts || {};
    var id = Number(itemId);
    if (approvalStateOf(id) !== "pending") return { ok: false, error: "item is not pending approval" };
    var o = loadApprovals();
    var synced = false;
    if (PB._engineApproveItem) synced = !!PB._engineApproveItem(id);
    if (!synced) o.approvedFallback[id] = { by: opts.by || "Reddy", at: Date.now() };
    approvalAudit(o, id, "approved", opts.by, opts.note);
    saveApprovals(o);
    return { ok: true, state: "approved" };
  };
  PB.rejectItem = function (itemId, opts) {
    opts = opts || {};
    var id = Number(itemId);
    if (approvalStateOf(id) !== "pending") return { ok: false, error: "only pending flavours can be rejected" };
    var o = loadApprovals();
    o.rejected[id] = { by: opts.by || "Reddy", at: Date.now(), reason: opts.reason || "" };
    approvalAudit(o, id, "rejected", opts.by, opts.reason);
    saveApprovals(o);
    if (PB._engineRemoveItem) PB._engineRemoveItem(id);
    return { ok: true, state: "rejected" };
  };
  PB.archiveItem = function (itemId, opts) {
    opts = opts || {};
    var id = Number(itemId);
    if (approvalStateOf(id) !== "approved") return { ok: false, error: "only approved flavours can be archived" };
    var e = PB.get(id);
    var o = loadApprovals();
    o.archived[id] = { by: opts.by || "Reddy", at: Date.now(), reason: opts.reason || "",
                       frozenInHand: e.inHand, frozenBoxes: e.boxes || 0 };
    approvalAudit(o, id, "archived", opts.by, opts.reason);
    saveApprovals(o);
    if (typeof PB.setBoxes === "function") PB.setBoxes(id, 0, { quiet: true });
    if (typeof PB.setInHand === "function") PB.setInHand(id, null, { quiet: true });
    return { ok: true, state: "archived" };
  };
  PB.restoreItem = function (itemId, opts) {
    opts = opts || {};
    var id = Number(itemId);
    var o = loadApprovals();
    if (o.archived[id]) {
      var rec = o.archived[id];
      delete o.archived[id];
      approvalAudit(o, id, "restored", opts.by, opts.note);
      saveApprovals(o);
      if (typeof PB.setInHand === "function" && rec.frozenInHand != null) PB.setInHand(id, rec.frozenInHand, { quiet: true });
      if (typeof PB.setBoxes === "function" && rec.frozenBoxes) PB.setBoxes(id, rec.frozenBoxes, { quiet: true });
      return { ok: true, state: "approved" };
    }
    if (o.rejected[id]) return { ok: false, error: "rejected flavours need engine restore support (removedIds) — ask Buddy to add un-remove" };
    return { ok: false, error: "item is not archived" };
  };

  function cardFor(c, ooMap) {
    var e = PB.get(c.id);
    var assigned = PB.assignedSupplier(c.id);
    var oo = ooMap ? ooMap.get(Number(c.id)) : null;
    var boxes = e.boxes || 0;
    var chosenId = assigned ? assigned.supplier.id : null;
    return {
      itemId: c.id, flavorName: c.flavorName, brand: c.brand,
      series: c.series, seriesLabel: c.seriesLabel, subtitle: subtitle(c),
      img: c.img || "", inHand: e.inHand, boxes: boxes, ord: boxes, units: PB.units(c.id),
      hold: !!e.hold, filled: filledOf(e), counted: countedOf(e),
      /* v1.10: done = both counts decided; checkedZero = finished at
         0/0; needsCheck = untouched; partial = started, not finished.
         Buddy greys done rows (EDIT reopens via PB.clearCount). */
      done: doneOf(e), checkedZero: checkedZeroOf(e),
      needsCheck: !filledOf(e), partial: filledOf(e) && !doneOf(e),
      /* v1.8 approval gating: pending flavours stay visible but locked
         (countable:false); archived/rejected are excluded upstream. */
      approvalState: approvalStateOf(c.id), countable: isCountable(c.id),
      onOrder: oo ? { boxes: oo.boxes || 0, suppliers: oo.suppliers || [], batchIds: oo.batchIds || [] } : null,
      chip: chipFor(c),
      /* Count exception status (v1.5): quantities-only cards show nothing
         normally; when ORD > 0 show 'priced' (quiet check) or 'no-supplier'
         (amber send-guard flag). null when nothing ordered. */
      exception: boxes > 0 ? (chosenId ? "priced" : "no-supplier") : null,
      chosenSupplierId: chosenId, chosenSupplier: chosenId,
      suppliers: allOffers(c)
    };
  }
  function sortCatalog(list) {
    return list.sort(function (a, b) {
      if (a.brand !== b.brand) return a.brand < b.brand ? -1 : 1;
      var sa = a.seriesLabel || "", sb = b.seriesLabel || "";
      if (sa !== sb) return sa < sb ? -1 : 1;
      return a.flavorName < b.flavorName ? -1 : (a.flavorName > b.flavorName ? 1 : 0);
    });
  }
  function matches(c, q) {
    if (!q) return true;
    var hay = (c.flavorName + " " + c.brand + " " + (c.seriesLabel || "") + " " + (c.flavorProfile || "")).toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every(function (t) { return hay.indexOf(t) >= 0; });
  }

  /* Task 1: brand stats with series breakdown (same filled rule as brandProgress).
     v1.8: total = countable flavours only; pending counted separately so
     headers read "n of 611" with "88 pending" alongside, never folded in. */
  PB.getBrandStats = function () {
    var map = {}, order = [];
    PB.catalog.forEach(function (c) {
      var b = map[c.brand];
      if (!b) { b = map[c.brand] = { brand: c.brand, total: 0, filled: 0, done: 0, pending: 0, seriesMap: {}, seriesOrder: [] }; order.push(c.brand); }
      var s = b.seriesMap[c.series];
      if (!s) { s = b.seriesMap[c.series] = { series: c.series, seriesLabel: c.seriesLabel, total: 0, filled: 0, done: 0, pending: 0 }; b.seriesOrder.push(c.series); }
      if (!isCountable(c.id)) { b.pending++; s.pending++; return; }
      b.total++;
      var e0 = PB.get(c.id);
      var f = filledOf(e0);
      if (f) b.filled++;
      if (doneOf(e0)) b.done++;
      s.total++;
      if (f) s.filled++;
      if (doneOf(e0)) s.done++;
    });
    return order.sort().map(function (k) {
      var b = map[k];
      return { brand: b.brand, total: b.total, filled: b.filled, done: b.done, pending: b.pending,
               catalogTotal: b.total + b.pending,
               label: b.filled + " of " + b.total + " filled",
               series: b.seriesOrder.map(function (sk) {
                 var s = b.seriesMap[sk];
                 return { series: s.series, seriesLabel: s.seriesLabel, total: s.total, filled: s.filled, done: s.done, pending: s.pending,
                          label: s.filled + " of " + s.total + " filled" };
               }) };
    });
  };

  /* Task 1: search bypasses brand cards (empty query -> [], show dashboard) */
  PB.searchCatalog = function (query) {
    var q = (query || "").trim();
    if (!q) return [];
    var oo = onOrderMap();
    return sortCatalog(PB.catalog.filter(function (c) { return matches(c, q); }))
      .map(function (c) { return cardFor(c, oo); });
  };

  /* Task 2: one card per itemId */
  PB.getCountCards = function (filter) {
    filter = filter || {};
    var seen = {}, out = [];
    PB.catalog.forEach(function (c) {
      if (seen[c.id]) return;
      seen[c.id] = 1;
      /* v1.8: archived/rejected flavours leave Count; pending stay visible
         but locked (card.countable === false). */
      var st = approvalStateOf(c.id);
      if (!filter.includeUncountable && (st === "archived" || st === "rejected")) return;
      if (filter.brand && filter.brand !== "all" && c.brand !== filter.brand) return;
      if (filter.series && filter.series !== "all" && c.series !== filter.series) return;
      if (filter.query && !matches(c, filter.query)) return;
      if (filter.onlyOrder && !(PB.get(c.id).boxes > 0)) return;
      if (filter.onlyFilled && !filledOf(PB.get(c.id))) return;
      if (filter.onlyDone && !doneOf(PB.get(c.id))) return;
      if (filter.onlyUnchecked && filledOf(PB.get(c.id))) return;
      if (filter.onlyRemaining && doneOf(PB.get(c.id))) return;
      out.push(c);
    });
    var oo = onOrderMap();
    var cards = sortCatalog(out).map(function (c) { return cardFor(c, oo); });
    if (filter.excludeOnOrder) cards = cards.filter(function (cd) { return !cd.onOrder; });
    return cards;
  };

  /* v1.3: one fresh card by itemId — the targeted-tile-update path.
     After a stepper tap (PB.setInHand / PB.bumpBoxes / assignSupplier),
     call getCountCard(itemId) and patch only that tile's fields, plus
     PB.getTotals() for the totals bar and PB.getBrandStats() if an
     accordion header count is on screen. Returns null for unknown ids. */
  PB.getCountCard = function (itemId) {
    var id = Number(itemId), found = null;
    for (var i = 0; i < PB.catalog.length; i++) {
      if (Number(PB.catalog[i].id) === id) { found = PB.catalog[i]; break; }
    }
    if (!found) return null;
    return cardFor(found, onOrderMap());
  };

  /* v1.3: Count accordion tree — Brand -> Series -> cards, with per-group
     total/filled counts computed from the same cards, so exclusive
     accordion headers can never disagree with the tiles inside them.
     Accepts the same filter as getCountCards. Cards stay in getCountCards
     sort order within each series. */
  PB.getCountGroups = function (filter) {
    var cards = PB.getCountCards(filter);
    var brandMap = {}, brandOrder = [], filledItems = 0, doneItems = 0, checkedZeroItems = 0, countableItems = 0, pendingItems = 0;
    cards.forEach(function (card) {
      var b = brandMap[card.brand];
      if (!b) { b = brandMap[card.brand] = { brand: card.brand, total: 0, filled: 0, done: 0, pending: 0, seriesMap: {}, seriesOrder: [] }; brandOrder.push(card.brand); }
      var s = b.seriesMap[card.series];
      if (!s) { s = b.seriesMap[card.series] = { series: card.series, seriesLabel: card.seriesLabel, total: 0, filled: 0, done: 0, pending: 0, cards: [] }; b.seriesOrder.push(card.series); }
      if (card.countable) { b.total++; s.total++; countableItems++; }
      else { b.pending++; s.pending++; pendingItems++; }
      if (card.filled) { b.filled++; s.filled++; filledItems++; }
      if (card.done) { b.done++; s.done++; doneItems++; }
      if (card.checkedZero) checkedZeroItems++;
      s.cards.push(card);
    });
    return {
      totalItems: countableItems,
      pendingItems: pendingItems,
      filledItems: filledItems,
      doneItems: doneItems,
      checkedZeroItems: checkedZeroItems,
      label: filledItems + " of " + countableItems + " filled",
      doneLabel: doneItems + " of " + countableItems + " finished",
      brands: brandOrder.sort().map(function (k) {
        var b = brandMap[k];
        return {
          brand: b.brand, total: b.total, filled: b.filled, done: b.done, pending: b.pending,
          label: b.filled + " of " + b.total + " filled",
          series: b.seriesOrder.map(function (sk) {
            var s = b.seriesMap[sk];
            return {
              series: s.series, seriesLabel: s.seriesLabel, total: s.total, filled: s.filled, done: s.done, pending: s.pending,
              label: s.filled + " of " + s.total + " filled", cards: s.cards
            };
          })
        };
      })
    };
  };

  /* Task 3: Verify matrix — Brand -> Series -> Items, tap-to-assign cells.
     Default scope = engine matrixReport(): counted or ordered items only,
     sent/on-order excluded. { showAll: true } = full catalog (v1.0). */
  PB.getVerifyMatrix = function (filter) {
    filter = filter || {};
    var showAll = !!(filter.showAll || filter.showEmpty);
    /* v1.8: pending/archived flavours never enter the decision table. */
    var cards = PB.getCountCards(filter).filter(function (cd) { return cd.countable; });
    if (!showAll) {
      cards = cards.filter(function (cd) { return cd.counted && !cd.onOrder; });
    }
    var brandMap = {}, brandOrder = [], totalItems = 0, decisionList = [];
    var snap = snapshotInfo();
    var columnCarried = {};
    MATRIX_ORDER.forEach(function (id) { columnCarried[id] = 0; });
    cards.forEach(function (card) {
      var b = brandMap[card.brand];
      if (!b) { b = brandMap[card.brand] = { brand: card.brand, seriesMap: {}, seriesOrder: [] }; brandOrder.push(card.brand); }
      var s = b.seriesMap[card.series];
      if (!s) { s = b.seriesMap[card.series] = { series: card.series, seriesLabel: card.seriesLabel, items: [] }; b.seriesOrder.push(card.series); }
      var cells = {};
      var best = null;
      card.suppliers.forEach(function (o) {
        if (o.selectable && o.pricePerBox != null && (best == null || o.pricePerBox < best.pricePerBox)) best = o;
      });
      var assignedOffer = null;
      card.suppliers.forEach(function (o) {
        if (o.supplierId === card.chosenSupplierId) assignedOffer = o;
        var isBest = !!(best && o.supplierId === best.supplierId);
        var isAssigned = o.supplierId === card.chosenSupplierId;
        if (o.carried) columnCarried[o.supplierId]++;
        cells[o.supplierId] = {
          supplierId: o.supplierId, name: o.name, carried: o.carried,
          status: o.status, statusLabel: o.statusLabel, qty: o.qty,
          pricePerBox: o.pricePerBox, priceLabel: o.priceLabel, stale: o.stale,
          checkedAt: o.checkedAt != null ? o.checkedAt : null,
          snapshotState: o.carried ? "found" : "not-found",
          snapshotLabel: o.carried ? snap.checkedLabel
            : (snap.snapshotAt != null
              ? "Not found " + ((snap.supplierDates && snap.supplierDates[o.supplierId]) || snap.shortDate)
              : "Not checked yet"),
          active: isAssigned,
          disabled: !o.selectable, // OUT / not carried / no price: grayed, not tappable
          isBest: isBest,
          state: !o.carried ? "no-data" : !o.selectable ? "out"
            : isAssigned && isBest ? "assigned-best" : isAssigned ? "assigned"
            : isBest ? "best" : "available",
          deltaToBest: (best && o.pricePerBox != null) ? Math.round((o.pricePerBox - best.pricePerBox) * 100) / 100 : null
        };
      });
      /* Decision fields for the dense Verify table (v1.5):
         priority 0 = blocker (ordered, no assignable supplier),
         1 = assigned but a cheaper supplier exists, 2 = ok, 3 = no order. */
      var rows = PB.snapshotFor(card.itemId);
      var blockerReason = null;
      if (card.boxes > 0 && !assignedOffer) {
        blockerReason = rows.length === 0 ? "no-snapshot"
          : rows.every(function (r) { return r.status === "OUT"; }) ? "all-out" : "no-price";
      }
      var savingsPerBox = (assignedOffer && best && assignedOffer.pricePerBox != null)
        ? Math.round((assignedOffer.pricePerBox - best.pricePerBox) * 100) / 100 : 0;
      var priority = card.boxes <= 0 ? 3 : blockerReason ? 0 : savingsPerBox > 0 ? 1 : 2;
      /* v1.10: distinguish Reddy's assignment from the engine's
         best-price suggestion. assignedSupplier falls back to best
         (override:false), so a Verify header that totals
         assignedSupplierId silently auto-assigns — Reddy's rule is
         that he decides. UI must render suggested-best as a
         suggestion, never as his assignment or an order. */
      var assignedNow = PB.assignedSupplier(card.itemId);
      var assignedByReddy = !!(assignedNow && assignedNow.override);
      var decision = {
        priority: priority,
        needsDecision: priority === 0 || priority === 1,
        blockerReason: blockerReason,
        blockerLabel: blockerLabelFor(blockerReason, snap),
        bestSupplierId: best ? best.supplierId : null,
        assignedSupplierId: card.chosenSupplierId || null,
        assignedByReddy: assignedByReddy,
        suggestedSupplierId: assignedByReddy ? null : (best ? best.supplierId : null),
        assignmentState: assignedByReddy ? "reddy-assigned"
          : best ? "suggested-best" : "none",
        savingsPerBox: savingsPerBox,
        savingsTotal: Math.round(savingsPerBox * card.boxes * 100) / 100
      };
      totalItems++;
      var item = {
        itemId: card.itemId, flavorName: card.flavorName, subtitle: card.subtitle,
        inHand: card.inHand, boxes: card.boxes, ord: card.boxes, units: card.units, filled: card.filled,
        done: card.done, checkedZero: card.checkedZero,
        onOrder: card.onOrder,
        chosenSupplierId: card.chosenSupplierId, chosenSupplier: card.chosenSupplierId, cells: cells,
        decision: decision
      };
      s.items.push(item);
      decisionList.push(item);
    });
    decisionList.sort(function (a, b) {
      return a.decision.priority - b.decision.priority
        || b.decision.savingsTotal - a.decision.savingsTotal
        || a.flavorName.localeCompare(b.flavorName);
    });
    var decisionCounts = { blockers: 0, savings: 0, ok: 0, noOrder: 0 };
    decisionList.forEach(function (it) {
      if (it.decision.priority === 0) decisionCounts.blockers++;
      else if (it.decision.priority === 1) decisionCounts.savings++;
      else if (it.decision.priority === 2) decisionCounts.ok++;
      else decisionCounts.noOrder++;
    });
    /* Priority-first within each series too, so accordions surface decisions. */
    brandOrder.forEach(function (bk) {
      var b = brandMap[bk];
      b.seriesOrder.forEach(function (sk) {
        b.seriesMap[sk].items.sort(function (a, b2) {
          return a.decision.priority - b2.decision.priority
            || b2.decision.savingsTotal - a.decision.savingsTotal
            || a.flavorName.localeCompare(b2.flavorName);
        });
      });
    });
    /* v1.7: every series reports coverage for ALL four suppliers so the UI
       renders all four columns; an empty column reads "Not found <date>"
       via the cells' snapshotLabel instead of disappearing. */
    brandOrder.forEach(function (bk) {
      var b = brandMap[bk];
      b.seriesOrder.forEach(function (sk) {
        var s = b.seriesMap[sk];
        s.itemCount = s.items.length;
        s.supplierCoverage = MATRIX_ORDER.map(function (id) {
          var n = 0;
          s.items.forEach(function (it) { if (it.cells[id] && it.cells[id].carried) n++; });
          return { supplierId: id, name: supById(id).name, carriedInSeries: n, totalInSeries: s.items.length };
        });
      });
    });
    return {
      suppliers: MATRIX_ORDER.map(function (id) { return supById(id); }),
      columns: MATRIX_ORDER.map(function (id) {
        return { supplierId: id, name: supById(id).name, carriedTotal: columnCarried[id], totalItems: totalItems };
      }),
      snapshot: snap,
      approval: PB.getApprovalSummary(),
      totalItems: totalItems,
      scope: showAll ? "all" : "counted",
      decisionCounts: decisionCounts,
      decisionList: decisionList,
      brands: brandOrder.map(function (bk) {
        var b = brandMap[bk];
        return { brand: b.brand, series: b.seriesOrder.map(function (sk) { return b.seriesMap[sk]; }) };
      })
    };
  };
  /* Tap-to-assign: routes through the engine's override so Verify totals
     stay correct. Mirrors engine pickMatrixCell(): when ORD is 0, tapping
     a cell also adds 1 box (pass { autoBox: false } to assign only). */
  PB.assignSupplier = function (itemId, supplierId, opts) {
    opts = opts || {};
    var c = PB.byId.get(Number(itemId));
    if (!c) return false;
    if (!isCountable(itemId)) return false; /* v1.8: pending/archived locked */
    var sup = supById(supplierId);
    if (!sup) return false;
    var o = offerRow(c, sup);
    if (!o.selectable) return false;
    PB.setSupplierOverride(itemId, supplierId);
    if (opts.autoBox !== false && (PB.get(itemId).boxes || 0) === 0 && typeof PB.setBoxes === "function") {
      PB.setBoxes(itemId, 1);
    }
    return true;
  };

  /* Task 4: By Supplier — catalog filtered to what the supplier carries.
     Summary boxes/cost cover OPEN lines only (sent/on-order excluded,
     matching verifySummary); assigned* fields count only lines whose
     effective supplier is this one. estCost = carried open boxes priced
     at this supplier (Case-2 "what if it all came from here"). */
  PB.getBySupplier = function (supplierId) {
    var sup = supById(supplierId);
    var emptySummary = { total: 0, inStock: 0, low: 0, out: 0, boxes: 0, units: 0, sentBoxes: 0,
                         estCost: 0, estCostLabel: "$0", assignedBoxes: 0, assignedUnits: 0,
                         assignedCost: 0, assignedCostLabel: "$0" };
    if (!sup) return { supplier: null, items: [], summary: emptySummary };
    var oo = onOrderMap();
    var items = [];
    var summary = { total: 0, inStock: 0, low: 0, out: 0, boxes: 0, units: 0, sentBoxes: 0,
                    estCost: 0, assignedBoxes: 0, assignedUnits: 0, assignedCost: 0 };
    sortCatalog(PB.catalog.slice()).forEach(function (c) {
      if (!isCountable(c.id)) return; /* v1.8: pending/archived excluded */
      var o = offerRow(c, sup);
      if (!o.carried) return;
      var e = PB.get(c.id);
      var assigned = PB.assignedSupplier(c.id);
      var isAssigned = !!assigned && assigned.supplier.id === supplierId;
      var sent = oo.get(Number(c.id)) || null;
      var boxes = e.boxes || 0;
      items.push({
        itemId: c.id, flavorName: c.flavorName, brand: c.brand, series: c.series,
        seriesLabel: c.seriesLabel, subtitle: subtitle(c), img: c.img || "",
        inHand: e.inHand, boxes: boxes, ord: boxes, units: PB.units(c.id), filled: filledOf(e),
        onOrder: sent ? { boxes: sent.boxes || 0, suppliers: sent.suppliers || [], batchIds: sent.batchIds || [] } : null,
        offer: o, isAssignedSupplier: isAssigned, isChosenSupplier: isAssigned
      });
      summary.total++;
      if (o.status === "IN") summary.inStock++; else if (o.status === "LOW") summary.low++; else summary.out++;
      if (sent) { summary.sentBoxes += boxes; return; } // sent lines leave the open totals
      summary.boxes += boxes;
      summary.units += PB.units(c.id);
      if (o.pricePerBox != null) summary.estCost += o.pricePerBox * boxes;
      if (isAssigned) {
        summary.assignedBoxes += boxes;
        summary.assignedUnits += PB.units(c.id);
        if (o.pricePerBox != null) summary.assignedCost += o.pricePerBox * boxes;
      }
    });
    summary.estCost = Math.round(summary.estCost * 100) / 100;
    summary.estCostLabel = money(summary.estCost);
    summary.assignedCost = Math.round(summary.assignedCost * 100) / 100;
    summary.assignedCostLabel = money(summary.assignedCost);
    /* Brand -> Series tree of carried items, so the By Supplier UI can render
       counts that match the selected supplier (P0 dropdown-mismatch fix). */
    var gMap = {}, gOrder = [];
    items.forEach(function (it) {
      var g = gMap[it.brand];
      if (!g) { g = gMap[it.brand] = { brand: it.brand, total: 0, boxes: 0, seriesMap: {}, seriesOrder: [] }; gOrder.push(it.brand); }
      var s = g.seriesMap[it.series];
      if (!s) { s = g.seriesMap[it.series] = { series: it.series, seriesLabel: it.seriesLabel, total: 0, boxes: 0, items: [] }; g.seriesOrder.push(it.series); }
      s.items.push(it); s.total++; s.boxes += it.onOrder ? 0 : it.boxes;
      g.total++; g.boxes += it.onOrder ? 0 : it.boxes;
    });
    var groups = gOrder.map(function (bk) {
      var g = gMap[bk];
      return { brand: g.brand, total: g.total, boxes: g.boxes,
               series: g.seriesOrder.map(function (sk) { return g.seriesMap[sk]; }) };
    });
    return { supplier: sup, items: items, groups: groups, summary: summary };
  };

  /* Totals across the open order (verifySummary semantics, computed here
     so it works wherever the extension loads). */
  PB.getTotals = function () {
    var oo = onOrderMap();
    var summary = PB.getApprovalSummary();
    var t = { totalItems: summary.countable, catalogTotal: summary.catalogTotal,
              pendingItems: summary.pending, archivedItems: summary.archived,
              filledItems: 0, doneItems: 0, checkedZeroItems: 0, orderItems: 0, orderUnits: 0,
              estCost: 0, needsSupplierItems: 0, bySupplier: {} };
    PB.SUPPLIERS.forEach(function (s) { t.bySupplier[s.id] = { items: 0, boxes: 0, units: 0, estCost: 0, estCostLabel: "$0" }; });
    PB.catalog.forEach(function (c) {
      if (!isCountable(c.id)) return; /* v1.8: pending/archived never totalled */
      var e = PB.get(c.id);
      if (filledOf(e)) t.filledItems++;
      if (doneOf(e)) t.doneItems++;
      if (checkedZeroOf(e)) t.checkedZeroItems++;
      var boxes = e.boxes || 0;
      if (boxes <= 0 || oo.has(Number(c.id))) return;
      t.orderItems++;
      t.orderUnits += PB.units(c.id);
      var a = PB.assignedSupplier(c.id);
      if (a && a.pricePerBox != null) {
        var g = t.bySupplier[a.supplier.id];
        g.items++; g.boxes += boxes; g.units += PB.units(c.id); g.estCost += a.pricePerBox * boxes;
        t.estCost += a.pricePerBox * boxes;
      } else {
        t.needsSupplierItems++;
      }
    });
    Object.keys(t.bySupplier).forEach(function (k) {
      var g = t.bySupplier[k];
      g.estCost = Math.round(g.estCost * 100) / 100;
      g.estCostLabel = money(g.estCost);
    });
    t.estCost = Math.round(t.estCost * 100) / 100;
    t.estCostLabel = money(t.estCost);
    return t;
  };

  /* ============ v1.10: Count finish-line (checked-zero + cost bar) ============
     Reddy's shelf flow needs a flavour at 0 in hand + 0 to order to be
     finishable ("checked, need none") instead of looking untouched.
     The engine already stores explicit 0 (setInHand(0)/setBoxes(0) are
     non-null, so filled/progress count them); what was missing is a
     finish gesture + done semantics for the UI. markChecked writes
     explicit 0 for any undecided count (a flavour with inHand 5 and
     undecided ORD finishes at 5/0, not checked-zero); clearCount is
     the EDIT/reopen path back to undecided. Both refuse non-countable
     (pending/archived/rejected) flavours. */
  PB.markChecked = function (itemId) {
    var id = Number(itemId);
    if (!isCountable(id)) return { ok: false, error: "flavour not countable (pending/archived)" };
    var e = PB.get(id);
    if (e.inHand == null) PB.setInHand(id, 0);
    if (PB.get(id).boxes == null) PB.setBoxes(id, 0, { quiet: true });
    return { ok: true, card: PB.getCountCard(id) };
  };
  PB.clearCount = function (itemId) {
    var id = Number(itemId);
    if (!isCountable(id)) return { ok: false, error: "flavour not countable (pending/archived)" };
    PB.setInHand(id, null, { quiet: true });
    PB.setBoxes(id, null);
    return { ok: true, card: PB.getCountCard(id) };
  };
  /* Progress for headers + Buddy's Continue button: done counts both
     decisions; next is the first partial flavour (started, unfinished)
     in catalog order, else the first untouched one. Optional filter
     {brand, series} scopes the walk. */
  PB.getCountProgress = function (filter) {
    filter = filter || {};
    var cards = PB.getCountCards(filter).filter(function (cd) { return cd.countable; });
    var p = { total: cards.length, filled: 0, done: 0, checkedZero: 0, partial: 0,
              remaining: 0, nextItemId: null };
    var firstPartial = null, firstUntouched = null;
    cards.forEach(function (cd) {
      if (cd.filled) p.filled++;
      if (cd.done) p.done++;
      if (cd.checkedZero) p.checkedZero++;
      if (cd.partial) { p.partial++; if (firstPartial == null) firstPartial = cd.itemId; }
      if (cd.needsCheck && firstUntouched == null) firstUntouched = cd.itemId;
    });
    p.remaining = p.total - p.done;
    p.nextItemId = firstPartial != null ? firstPartial : firstUntouched;
    p.label = p.filled + " of " + p.total + " filled";
    p.doneLabel = p.done + " of " + p.total + " finished";
    return p;
  };
  PB.getNextToCount = function (filter) {
    var p = PB.getCountProgress(filter);
    return p.nextItemId == null ? null : PB.getCountCard(p.nextItemId);
  };
  /* Cost-bar data (Buddy's sticky Count bar): every ordered flavour is
     priced at its OWN best selectable price — never a per-line sample
     price — and flavours with no priced in-stock offer are counted as
     unpriced so the estimate never reads complete when it is not.
     Quantities are boxes (PB boxes), never units. visible mirrors
     Buddy's rule: the bar appears once anything is counted. */
  function bestOfferFor(c) {
    var best = null;
    allOffers(c).forEach(function (o) {
      if (o.selectable && o.pricePerBox != null && (best == null || o.pricePerBox < best.pricePerBox)) best = o;
    });
    return best;
  }
  PB.getCostBarData = function () {
    var oo = onOrderMap();
    var d = { visible: false, countedItems: 0, doneItems: 0, checkedZeroItems: 0,
              inHandUnits: 0, orderFlavors: 0, orderBoxes: 0, orderUnits: 0,
              estCostBest: 0, estCostAssigned: 0, unpricedFlavors: 0, unpricedBoxes: 0,
              lines: [] };
    PB.catalog.forEach(function (c) {
      if (!isCountable(c.id)) return;
      var e = PB.get(c.id);
      if (filledOf(e)) d.countedItems++;
      if (doneOf(e)) d.doneItems++;
      if (checkedZeroOf(e)) d.checkedZeroItems++;
      d.inHandUnits += e.inHand || 0;
      var boxes = e.boxes || 0;
      if (boxes <= 0 || oo.has(Number(c.id))) return;
      var best = bestOfferFor(c);
      var assigned = PB.assignedSupplier(c.id);
      var assignedPrice = assigned && assigned.pricePerBox != null ? assigned.pricePerBox : null;
      d.orderFlavors++;
      d.orderBoxes += boxes;
      d.orderUnits += PB.units(c.id);
      if (best) d.estCostBest += best.pricePerBox * boxes;
      else { d.unpricedFlavors++; d.unpricedBoxes += boxes; }
      if (assignedPrice != null) d.estCostAssigned += assignedPrice * boxes;
      d.lines.push({ itemId: c.id, flavorName: c.flavorName, boxes: boxes,
                     bestSupplierId: best ? best.supplierId : null,
                     bestPricePerBox: best ? best.pricePerBox : null,
                     assignedSupplierId: assigned ? assigned.supplier.id : null,
                     assignedPricePerBox: assignedPrice,
                     unpriced: !best });
    });
    d.estCostBest = Math.round(d.estCostBest * 100) / 100;
    d.estCostAssigned = Math.round(d.estCostAssigned * 100) / 100;
    d.visible = d.countedItems > 0;
    d.orderBoxesLabel = d.orderBoxes + (d.orderBoxes === 1 ? " box" : " boxes");
    d.estCostBestLabel = "Estimated " + money(d.estCostBest) + " · best prices"
      + (d.unpricedFlavors > 0 ? " · " + d.unpricedFlavors + " unpriced" : "");
    d.estCostAssignedLabel = money(d.estCostAssigned);
    return d;
  };

  /* Compatibility aliases for the pb-data.js handoff names. */
  PB.getBrands = PB.getBrandStats;
  PB.search = PB.searchCatalog;
  PB.getCountItems = PB.getCountCards;
  PB.getSupplierOptions = function (itemId) {
    var c = PB.byId.get(Number(itemId));
    return c ? allOffers(c) : [];
  };
  PB.selectSupplier = function (itemId, supplierId) {
    return PB.assignSupplier(itemId, supplierId, { autoBox: false });
  };
  PB.adjustIn = function (itemId, delta) {
    if (!isCountable(itemId)) return PB.get(itemId).inHand;
    var cur = PB.get(itemId).inHand || 0;
    PB.setInHand(itemId, Math.max(0, cur + delta));
    return PB.get(itemId).inHand;
  };
  PB.adjustOrd = function (itemId, delta) {
    if (!isCountable(itemId)) return PB.get(itemId).boxes || 0;
    if (typeof PB.bumpBoxes === "function") PB.bumpBoxes(itemId, delta);
    else PB.setBoxes(itemId, Math.max(0, (PB.get(itemId).boxes || 0) + delta));
    return PB.get(itemId).boxes || 0;
  };
  PB.setIn = function (itemId, v) { if (!isCountable(itemId)) return PB.get(itemId).inHand; PB.setInHand(itemId, v); return PB.get(itemId).inHand; };
  PB.setOrd = function (itemId, v) { if (!isCountable(itemId)) return PB.get(itemId).boxes || 0; PB.setBoxes(itemId, v); return PB.get(itemId).boxes || 0; };
  PB.formatQty = function (v) { return v == null ? "—" : String(v); };

  /* ============ P2: order history, status lifecycle, supplier freshness ============
   * Lifecycle: saved -> placed -> sent -> received (placed may reopen to saved).
   * Engine batches (placeOrder) are 'sent' orders. Drafts + status overlays +
   * audit logs live in localStorage 'puffbuddy.orders.v1' so engine save()
   * (which persists only version/items/batches) never drops them. */
  var ORDERS_KEY = "puffbuddy.orders.v1";
  var ORDER_STATUSES = ["saved", "placed", "sent", "received"];
  var ALLOWED = { saved: ["placed", "sent"], placed: ["sent", "saved"], sent: ["received"], received: [] };
  function loadOrders() {
    try {
      var raw = (typeof localStorage !== "undefined") ? localStorage.getItem(ORDERS_KEY) : null;
      var o = raw ? JSON.parse(raw) : null;
      if (o && o.orders && o.batchMeta) return o;
    } catch (e) {}
    return { seq: 0, orders: {}, batchMeta: {} };
  }
  function saveOrders(o) {
    try { if (typeof localStorage !== "undefined") localStorage.setItem(ORDERS_KEY, JSON.stringify(o)); } catch (e) {}
  }
  function auditPush(rec, from, to, note) {
    rec.audit = rec.audit || [];
    rec.audit.push({ from: from, to: to, at: Date.now(), note: note || "" });
    rec.updatedAt = Date.now();
  }
  function lineSnapshot(c) {
    var e = PB.get(c.id);
    var a = PB.assignedSupplier(c.id);
    var boxes = e.boxes || 0;
    return {
      itemId: c.id, flavorName: c.flavorName, brand: c.brand, series: c.series,
      seriesLabel: c.seriesLabel, subtitle: subtitle(c), boxes: boxes,
      units: PB.units(c.id),
      supplierId: a ? a.supplier.id : null, supplierName: a ? a.supplier.name : null,
      pricePerBox: a ? a.pricePerBox : null, priceLabel: money(a ? a.pricePerBox : null),
      lineTotal: a && a.pricePerBox != null ? Math.round(a.pricePerBox * boxes * 100) / 100 : null,
      needsSupplier: !a
    };
  }
  function currentOrderLines() {
    var oo = onOrderMap();
    return sortCatalog(PB.catalog.slice()).filter(function (c) {
      return (PB.get(c.id).boxes || 0) > 0 && !oo.has(Number(c.id));
    }).map(lineSnapshot);
  }
  function totalsOf(lines) {
    var t = { totalBoxes: 0, totalUnits: 0, totalCost: 0, needsSupplierBoxes: 0, unassignedBoxes: 0, unassignedLines: 0 };
    lines.forEach(function (l) {
      t.totalBoxes += l.boxes; t.totalUnits += l.units;
      if (l.lineTotal != null) t.totalCost += l.lineTotal;
      else { t.needsSupplierBoxes += l.boxes; t.unassignedBoxes += l.boxes; t.unassignedLines++; }
    });
    t.pricingComplete = t.unassignedBoxes === 0;
    t.totalCost = Math.round(t.totalCost * 100) / 100;
    t.totalCostLabel = money(t.totalCost);
    return t;
  }
  function suppliersOf(lines) {
    var map = {}, order = [];
    lines.forEach(function (l) {
      var k = l.supplierId || "none";
      if (!map[k]) { map[k] = { supplierId: l.supplierId, name: l.supplierName || "Needs supplier", isUnassigned: l.supplierId == null, boxes: 0, units: 0, cost: 0 }; order.push(k); }
      map[k].boxes += l.boxes; map[k].units += l.units;
      if (l.lineTotal != null) map[k].cost += l.lineTotal;
    });
    return order.map(function (k) { var s = map[k]; s.cost = Math.round(s.cost * 100) / 100; s.costLabel = money(s.cost); return s; });
  }
  function shapeDraft(o) {
    return {
      orderId: o.id, source: "draft", status: o.status, label: o.label || "",
      createdAt: o.createdAt, placedAt: o.placedAt || null, sentAt: o.sentAt || null,
      receivedAt: o.receivedAt || null, batchId: o.batchId || null,
      lines: o.lines, suppliers: suppliersOf(o.lines),
      totals: totalsOf(o.lines), audit: o.audit || []
    };
  }
  function shapeBatch(b, meta) {
    var assigns = (meta && meta.lineSuppliers) || {};
    var lines = (b.lines || []).map(function (l) {
      var ov = assigns[l.id];
      var supId = ov ? ov.supplierId : l.supplierId;
      var supName = ov ? ov.supplierName : l.supplierName;
      var price = ov ? ov.pricePerBox : l.pricePerBox;
      return {
        itemId: l.id, flavorName: l.flavorName, brand: l.brand, seriesLabel: l.seriesLabel,
        subtitle: l.brand + " · " + l.seriesLabel, boxes: l.boxes, units: l.units,
        supplierId: supId, supplierName: supName,
        pricePerBox: price, priceLabel: money(price),
        lineTotal: price != null ? Math.round(price * l.boxes * 100) / 100 : null,
        needsSupplier: supId == null,
        assignedAfterSend: !!ov
      };
    });
    var status = (meta && meta.status) || b.status || "sent";
    var audit = [{ from: null, to: "sent", at: b.placedAt, note: "Order sent" }];
    if (meta && meta.audit) audit = audit.concat(meta.audit);
    return {
      orderId: b.id, source: "batch", status: status, label: "",
      createdAt: b.placedAt, placedAt: b.placedAt, sentAt: b.placedAt,
      receivedAt: (meta && meta.receivedAt) || b.receivedAt || null, batchId: b.id,
      scope: b.scope || null, lines: lines, suppliers: suppliersOf(lines),
      totals: totalsOf(lines), audit: audit
    };
  }

  /* Profile history: sent batches + saved/placed drafts, newest first. */
  PB.getOrderHistory = function (filter) {
    filter = filter || {};
    var store = loadOrders();
    var out = [];
    var batches = (PB.getState && PB.getState().batches) || [];
    batches.forEach(function (b) { out.push(shapeBatch(b, store.batchMeta[b.id])); });
    Object.keys(store.orders).forEach(function (k) { out.push(shapeDraft(store.orders[k])); });
    out.sort(function (a, b) { return (b.sentAt || b.createdAt) - (a.sentAt || a.createdAt); });
    if (filter.status) out = out.filter(function (o) { return o.status === filter.status; });
    if (filter.supplierId) out = out.filter(function (o) {
      return o.suppliers.some(function (s) { return s.supplierId === filter.supplierId; });
    });
    return out;
  };
  PB.getOrder = function (orderId) {
    var all = PB.getOrderHistory();
    for (var i = 0; i < all.length; i++) if (all[i].orderId === orderId) return all[i];
    return null;
  };
  PB.getOrderAudit = function (orderId) {
    var o = PB.getOrder(orderId);
    return o ? o.audit : [];
  };
  PB.ORDER_STATUSES = ORDER_STATUSES;

  PB.saveOrderDraft = function (label) {
    var lines = currentOrderLines();
    if (!lines.length) return null;
    var store = loadOrders();
    store.seq++;
    var id = "o" + store.seq + "-" + Date.now();
    var rec = { id: id, status: "saved", label: label || "", createdAt: Date.now(), lines: lines, audit: [] };
    auditPush(rec, null, "saved", label ? "Draft saved: " + label : "Draft saved");
    store.orders[id] = rec;
    saveOrders(store);
    return shapeDraft(rec);
  };
  PB.loadOrderDraft = function (orderId) {
    var store = loadOrders();
    var rec = store.orders[orderId];
    if (!rec || (rec.status !== "saved" && rec.status !== "placed")) return false;
    rec.lines.forEach(function (l) {
      PB.setBoxes(l.itemId, l.boxes, { quiet: true });
      if (l.supplierId) PB.setSupplierOverride(l.itemId, l.supplierId);
    });
    return true;
  };
  PB.deleteOrderDraft = function (orderId) {
    var store = loadOrders();
    if (!store.orders[orderId]) return false;
    delete store.orders[orderId];
    saveOrders(store);
    return true;
  };

  PB.setOrderStatus = function (orderId, next, opts) {
    opts = opts || {};
    if (ORDER_STATUSES.indexOf(next) < 0) return { ok: false, error: "unknown status" };
    var store = loadOrders();
    /* Batch order (engine placeOrder result): sent -> received only. */
    var batches = (PB.getState && PB.getState().batches) || [];
    var batch = null;
    for (var i = 0; i < batches.length; i++) if (batches[i].id === orderId) batch = batches[i];
    if (batch) {
      var meta = store.batchMeta[orderId] || { status: batch.status || "sent", audit: [] };
      if ((ALLOWED[meta.status] || []).indexOf(next) < 0) return { ok: false, error: "transition " + meta.status + " -> " + next + " not allowed" };
      var fromB = meta.status;
      meta.status = next;
      if (next === "received") meta.receivedAt = Date.now();
      if (opts.receivedLines) meta.receivedLines = opts.receivedLines;
      auditPush(meta, fromB, next, opts.note || "");
      store.batchMeta[orderId] = meta;
      batch.status = next;
      if (next === "received") batch.receivedAt = meta.receivedAt;
      saveOrders(store);
      if (next === "received" && opts.addToInHand && opts.receivedLines) {
        opts.receivedLines.forEach(function (rl) {
          var cur = PB.get(rl.itemId).inHand || 0;
          PB.setInHand(rl.itemId, cur + (rl.receivedBoxes || 0) * PB.boxUnits(rl.itemId), { quiet: true });
        });
      }
      return { ok: true, order: shapeBatch(batch, meta) };
    }
    /* Draft order. */
    var rec = store.orders[orderId];
    if (!rec) return { ok: false, error: "order not found" };
    if ((ALLOWED[rec.status] || []).indexOf(next) < 0) return { ok: false, error: "transition " + rec.status + " -> " + next + " not allowed" };
    var from = rec.status;
    if (next === "sent") {
      /* Supplier-scoped (Wholesale) drafts send ONLY their lines: snapshot
         other open counts, zero them, send, restore. Plain drafts keep
         the original apply-and-send-all behavior. */
      var scopedBefore = null, scopedSent = {};
      if (rec.supplierScoped) {
        scopedBefore = {};
        PB.catalog.forEach(function (c) { var b = PB.get(c.id).boxes || 0; if (b > 0) scopedBefore[c.id] = b; });
        rec.lines.forEach(function (l) { scopedSent[l.itemId] = l.boxes; });
        PB.catalog.forEach(function (c) { if (scopedBefore[c.id]) PB.setBoxes(c.id, 0, { quiet: true }); });
      }
      /* Apply draft lines, then send through the engine so batches/on-order stay consistent. */
      rec.lines.forEach(function (l) {
        PB.setBoxes(l.itemId, l.boxes, { quiet: true });
        if (l.supplierId) PB.setSupplierOverride(l.itemId, l.supplierId);
      });
      var newBatch = PB.placeOrder({ type: "all" }, function (c) {
        var a = PB.assignedSupplier(c.id);
        return a ? { id: a.supplier.id, name: a.supplier.name, price: a.pricePerBox } : null;
      });
      if (scopedBefore) {
        Object.keys(scopedBefore).forEach(function (id) {
          var remain = scopedBefore[id] - (scopedSent[id] || 0);
          if (remain > 0) PB.setBoxes(Number(id), remain, { quiet: true });
        });
      }
      if (!newBatch) return { ok: false, error: "nothing to send" };
      rec.batchId = newBatch.id;
      rec.sentAt = newBatch.placedAt; /* A saved Wholesale draft sent later is still a wholesale send (Buddy). */ if (rec.supplierScoped) wholesaleAudit("wholesale-send", rec.supplierId, rec.lines, { by: "Reddy", approver: "Reddy", orderId: newBatch.id, draftId: rec.id, note: "Wholesale draft sent · " + supById(rec.supplierId).name });
    }
    if (next === "placed") rec.placedAt = Date.now();
    if (next === "received") {
      rec.receivedAt = Date.now();
      if (opts.receivedLines) rec.receivedLines = opts.receivedLines;
    }
    rec.status = next;
    auditPush(rec, from, next, opts.note || "");
    store.orders[orderId] = rec;
    saveOrders(store);
    if (next === "received" && opts.addToInHand && opts.receivedLines) {
      opts.receivedLines.forEach(function (rl) {
        var cur2 = PB.get(rl.itemId).inHand || 0;
        PB.setInHand(rl.itemId, cur2 + (rl.receivedBoxes || 0) * PB.boxUnits(rl.itemId), { quiet: true });
      });
    }
    return { ok: true, order: shapeDraft(rec) };
  };
  PB.markReceived = function (orderId, opts) {
    return PB.setOrderStatus(orderId, "received", opts || {});
  };

  /* Send guard: lines that would go out with no supplier/price if sent now.
     UI should warn (not silently send) when blockers exist. */
  PB.getSendBlockers = function () {
    var oo = onOrderMap();
    var snap = snapshotInfo();
    var blockers = [], pricedBoxes = 0, pricedCost = 0;
    sortCatalog(PB.catalog.slice()).forEach(function (c) {
      if (!isCountable(c.id)) return; /* v1.8: frozen/archived lines never block a send */
      var e = PB.get(c.id);
      if (!e.boxes || e.boxes <= 0 || oo.has(Number(c.id))) return;
      var a = PB.assignedSupplier(c.id);
      if (a && a.pricePerBox != null) { pricedBoxes += e.boxes; pricedCost += a.pricePerBox * e.boxes; return; }
      var rows = PB.snapshotFor(c.id);
      var reason = rows.length === 0 ? "no-snapshot"
        : rows.every(function (r) { return r.status === "OUT"; }) ? "all-out"
        : "no-price";
      blockers.push({
        itemId: c.id, flavorName: c.flavorName, subtitle: subtitle(c),
        boxes: e.boxes, units: PB.units(c.id), reason: reason,
        reasonLabel: blockerLabelFor(reason, snap),
        offers: allOffers(c)
      });
    });
    return {
      blockers: blockers, count: blockers.length,
      blockerBoxes: blockers.reduce(function (s, b) { return s + b.boxes; }, 0),
      pricedBoxes: pricedBoxes,
      pricedCost: Math.round(pricedCost * 100) / 100,
      pricingComplete: blockers.length === 0,
      snapshot: snap
    };
  };

  /* Post-send repair: assign a supplier to a line of a sent/received batch.
     Persists via batchMeta overlay + batch line mutation; audit entry added. */
  PB.assignBatchLineSupplier = function (orderId, itemId, supplierId, opts) {
    opts = opts || {};
    var batches = (PB.getState && PB.getState().batches) || [];
    var batch = null;
    for (var i = 0; i < batches.length; i++) if (batches[i].id === orderId) batch = batches[i];
    if (!batch) return { ok: false, error: "batch order not found" };
    var line = null;
    (batch.lines || []).forEach(function (l) { if (Number(l.id) === Number(itemId)) line = l; });
    if (!line) return { ok: false, error: "line not in order" };
    var sup = supById(supplierId);
    if (!sup) return { ok: false, error: "unknown supplier" };
    var row = null;
    PB.snapshotFor(itemId).forEach(function (r) { if (r.supplier.id === supplierId) row = r; });
    if (!row || row.pricePerBox == null) return { ok: false, error: "supplier has no price for this item" };
    var store = loadOrders();
    var meta = store.batchMeta[orderId] || { status: batch.status || "sent", audit: [] };
    meta.lineSuppliers = meta.lineSuppliers || {};
    meta.lineSuppliers[itemId] = { supplierId: supplierId, supplierName: sup.name, pricePerBox: row.pricePerBox, at: Date.now() };
    var status = meta.status || batch.status || "sent";
    auditPush(meta, status, status, "Assigned " + sup.name + " to " + line.flavorName + (opts.note ? " · " + opts.note : ""));
    store.batchMeta[orderId] = meta;
    saveOrders(store);
    line.supplierId = supplierId; line.supplierName = sup.name; line.pricePerBox = row.pricePerBox;
    batch.total = (batch.lines || []).reduce(function (s, l) { return s + (l.pricePerBox ? l.pricePerBox * l.boxes : 0); }, 0);
    return { ok: true, order: shapeBatch(batch, meta) };
  };

  /* Settings: per-supplier snapshot freshness (checkedAt / stale per engine rule). */
  PB.getSupplierFreshness = function () {
    var agg = {};
    PB.SUPPLIERS.forEach(function (s) {
      agg[s.id] = { supplierId: s.id, name: s.name, carried: 0, fresh: 0, stale: 0, newestCheckedAt: null, oldestCheckedAt: null };
    });
    var snapshotAt = null;
    PB.catalog.forEach(function (c) {
      PB.snapshotFor(c.id).forEach(function (row) {
        var a = agg[row.supplier.id];
        if (!a) return;
        a.carried++;
        if (row.stale) a.stale++; else a.fresh++;
        if (row.checkedAt != null) {
          if (a.newestCheckedAt == null || row.checkedAt > a.newestCheckedAt) a.newestCheckedAt = row.checkedAt;
          if (a.oldestCheckedAt == null || row.checkedAt < a.oldestCheckedAt) a.oldestCheckedAt = row.checkedAt;
          if (snapshotAt == null || row.checkedAt > snapshotAt) snapshotAt = row.checkedAt;
        }
      });
    });
    function dlabel(ts) {
      if (ts == null) return "—";
      var d = new Date(ts);
      var m = String(d.getMonth() + 1); if (m.length < 2) m = "0" + m;
      var day = String(d.getDate()); if (day.length < 2) day = "0" + day;
      return d.getFullYear() + "-" + m + "-" + day;
    }
    var suppliers = PB.SUPPLIERS.map(function (s) {
      var a = agg[s.id];
      a.checkedAt = a.newestCheckedAt;
      a.checkedAtLabel = dlabel(a.newestCheckedAt);
      a.isStale = a.stale > 0;
      a.statusLabel = a.carried === 0 ? "No snapshot data"
        : (a.stale === 0 ? "Fresh · " + a.checkedAtLabel : "Stale · updated " + a.checkedAtLabel);
      return a;
    });
    return { snapshotAt: snapshotAt, snapshotAtLabel: dlabel(snapshotAt), suppliers: suppliers };
  };
  /* v1.7: one-call snapshot banner data for Verify/Settings headers. */
  PB.getSnapshotInfo = snapshotInfo;

  /* ============ v1.9: Wholesale manual selection (Reddy decides) ============
     Reddy's rule (2026-12-07): NO automatic split. Reddy decides which
     lines go to which supplier and how many boxes. The data layer only
     records his ticks, prices them per supplier, shows a one-supplier
     comparison, and places exactly what he ticked — per supplier, on
     his tap. Selection persists in puffbuddy.wholesale.v1. A line can
     be ticked to one supplier at a time (ticking elsewhere moves it). */
  var WHOLESALE_KEY = "puffbuddy.wholesale.v1";
  function loadWholesale() {
    try {
      var raw = (typeof localStorage !== "undefined") ? localStorage.getItem(WHOLESALE_KEY) : null;
      var o = raw ? JSON.parse(raw) : null;
      if (o && o.selection) return o;
    } catch (e) {}
    return { selection: {} };
  }
  function saveWholesale(o) {
    try { if (typeof localStorage !== "undefined") localStorage.setItem(WHOLESALE_KEY, JSON.stringify(o)); } catch (e) {}
  }
  function tickedOf(sel, itemId) {
    var found = null;
    Object.keys(sel).forEach(function (sid) {
      if (sel[sid][itemId] != null) found = { supplierId: sid, boxes: sel[sid][itemId] };
    });
    return found;
  }
  function wholesaleRow(c, sup) {
    var o = offerRow(c, sup);
    return { supplierId: sup.id, carried: o.carried, status: o.status, pricePerBox: o.pricePerBox,
             priceLabel: money(o.pricePerBox), selectable: o.selectable, snapshotLabel: o.snapshotLabel };
  }
  PB.getWholesaleMatrix = function () {
    var sel = loadWholesale().selection;
    var brandMap = {}, brandOrder = [];
    sortCatalog(PB.catalog.slice()).forEach(function (c) {
      if (!isCountable(c.id)) return;
      var b = brandMap[c.brand];
      if (!b) { b = brandMap[c.brand] = { brand: c.brand, seriesMap: {}, seriesOrder: [] }; brandOrder.push(c.brand); }
      var s = b.seriesMap[c.series];
      if (!s) { s = b.seriesMap[c.series] = { series: c.series, seriesLabel: c.seriesLabel, items: [] }; b.seriesOrder.push(c.series); }
      var e = PB.get(c.id);
      var cells = {};
      MATRIX_ORDER.forEach(function (sid) { cells[sid] = wholesaleRow(c, supById(sid)); });
      var best = null;
      MATRIX_ORDER.forEach(function (sid) {
        var cell = cells[sid];
        if (cell.selectable && cell.pricePerBox != null && (!best || cell.pricePerBox < best.pricePerBox)) best = cell;
      });
      s.items.push({
        itemId: c.id, flavorName: c.flavorName, subtitle: subtitle(c),
        inHand: e.inHand, ord: e.boxes || 0, units: PB.units(c.id),
        cells: cells, bestSupplierId: best ? best.supplierId : null,
        ticked: tickedOf(sel, c.id)
      });
    });
    return {
      suppliers: MATRIX_ORDER.map(function (id) { return supById(id); }),
      snapshot: snapshotInfo(), approval: PB.getApprovalSummary(),
      brands: brandOrder.sort().map(function (bk) {
        var b = brandMap[bk];
        return { brand: b.brand, series: b.seriesOrder.map(function (sk) { return b.seriesMap[sk]; }) };
      })
    };
  };
  PB.getWholesaleSelection = function () { return loadWholesale().selection; };
  /* Per-supplier browse view (Reddy, 2026-12-07): pick ONE wholesaler,
     see everything they carry — in-stock flavours of the brand with
     price, shelf count + current ORD beside each row so Reddy sees what
     he needs, ADD -> stepper ticking, running total for that supplier.
     opts: {brand, onlyInStock (default true), onlyNeeded} — onlyNeeded
     keeps rows with ORD > 0 (his counted needs) for a needs-first pass;
     default browse shows all in-stock so he can add on sight. */
/* ---------- Wholesale audit ----------
     Same storage pattern as the approval audit: a localStorage overlay
     holding entries, each with who/when. Every wholesale draft save and
     every wholesale send writes one entry per supplier — maker + approver
     (both Reddy: only Reddy approves), supplier, lines, boxes, units,
     cost. Survives reload; read via PB.getWholesaleAudit(). */
  var WHOLESALE_AUDIT_KEY = "puffbuddy.wholesale.audit.v1";
  function loadWholesaleAudit() {
    try {
      var raw = (typeof localStorage !== "undefined") ? localStorage.getItem(WHOLESALE_AUDIT_KEY) : null;
      var o = raw ? JSON.parse(raw) : null;
      if (o && o.entries) return o;
    } catch (e) {}
    return { entries: [] };
  }
  function saveWholesaleAudit(o) {
    try { if (typeof localStorage !== "undefined") localStorage.setItem(WHOLESALE_AUDIT_KEY, JSON.stringify(o)); } catch (e) {}
  }
  function wholesaleAudit(action, supplierId, lines, opts) {
    opts = opts || {};
    var t = totalsOf(lines || []);
    var o = loadWholesaleAudit();
    o.entries.push({
      action: action, supplierId: supplierId, supplierName: supById(supplierId).name,
      lines: (lines || []).length, boxes: t.totalBoxes, units: t.totalUnits,
      cost: t.totalCost, costLabel: t.totalCostLabel,
      by: opts.by || "Reddy", approver: opts.approver || "Reddy",
      at: Date.now(), orderId: opts.orderId || null, draftId: opts.draftId || null,
      note: opts.note || ""
    });
    if (o.entries.length > 200) o.entries = o.entries.slice(o.entries.length - 200);
    saveWholesaleAudit(o);
  }
  PB.getWholesaleAudit = function (supplierId) {
    var a = loadWholesaleAudit().entries.slice();
    if (supplierId != null) a = a.filter(function (e) { return e.supplierId === supplierId; });
    return a.sort(function (x, y) { return y.at - x.at; });
  };

  PB.getWholesaleSupplierView = function (supplierId, opts) {
    opts = opts || {};
    var sup = supById(supplierId);
    if (!sup) return { supplier: null, brands: [], totals: null };
    var onlyInStock = opts.onlyInStock !== false;
    var sel = loadWholesale().selection;
    var brandMap = {}, brandOrder = [];
    sortCatalog(PB.catalog.slice()).forEach(function (c) {
      if (!isCountable(c.id)) return;
      if (opts.brand && opts.brand !== "all" && c.brand !== opts.brand) return;
      var row = null;
      PB.snapshotFor(c.id).forEach(function (r) { if (r.supplier.id === supplierId) row = r; });
      if (!row) return; /* supplier doesn't carry it (or not in Dec 3 check) */
      var inStock = row.status === "IN" || row.status === "LOW";
      if (onlyInStock && !inStock) return;
      var e = PB.get(c.id);
      if (opts.onlyNeeded && !((e.boxes || 0) > 0)) return;
      var b = brandMap[c.brand];
      if (!b) { b = brandMap[c.brand] = { brand: c.brand, seriesMap: {}, seriesOrder: [], inStockCount: 0, tickedBoxes: 0, tickedCost: 0 }; brandOrder.push(c.brand); }
      var s = b.seriesMap[c.series];
      if (!s) { s = b.seriesMap[c.series] = { series: c.series, seriesLabel: c.seriesLabel, items: [] }; b.seriesOrder.push(c.series); }
      var ticked = tickedOf(sel, c.id);
      var mine = ticked && ticked.supplierId === supplierId ? ticked : null;
      if (inStock) b.inStockCount++;
      if (mine && row.pricePerBox != null) { b.tickedBoxes += mine.boxes; b.tickedCost += row.pricePerBox * mine.boxes; }
      s.items.push({
        itemId: c.id, flavorName: c.flavorName, subtitle: subtitle(c), img: c.img || "",
        pricePerBox: row.pricePerBox, priceLabel: money(row.pricePerBox),
        stockStatus: row.status, stockQty: row.qty != null ? row.qty : null,
        stockLabel: row.status === "OUT" ? "Out of stock"
          : row.status === "LOW" ? ("Low stock" + (row.qty != null ? " · " + row.qty + " left" : ""))
          : "In stock",
        inHand: e.inHand, ord: e.boxes || 0,
        ticked: mine, tickedElsewhere: ticked && !mine ? ticked : null,
        lineTotal: mine && row.pricePerBox != null ? Math.round(row.pricePerBox * mine.boxes * 100) / 100 : null
      });
    });
    var totals = PB.getWholesaleTotals().perSupplier[supplierId];
    return {
      supplier: sup, snapshot: snapshotInfo(), approval: PB.getApprovalSummary(),
      totals: totals,
      brands: brandOrder.sort().map(function (bk) {
        var b = brandMap[bk];
        return { brand: b.brand, inStockCount: b.inStockCount,
                 tickedBoxes: b.tickedBoxes, tickedCost: Math.round(b.tickedCost * 100) / 100,
                 tickedCostLabel: money(b.tickedCost),
                 series: b.seriesOrder.map(function (sk) { return b.seriesMap[sk]; }) };
      })
    };
  };
  PB.setWholesaleTick = function (supplierId, itemId, boxes) {
    var sup = supById(supplierId);
    if (!sup) return { ok: false, error: "unknown supplier" };
    if (!isCountable(itemId)) return { ok: false, error: "flavour not countable (pending/archived)" };
    var o = loadWholesale();
    Object.keys(o.selection).forEach(function (sid) { delete o.selection[sid][itemId]; });
    if (boxes != null && boxes > 0) {
      o.selection[supplierId] = o.selection[supplierId] || {};
      o.selection[supplierId][itemId] = Math.floor(boxes);
    }
    saveWholesale(o);
    return { ok: true, ticked: tickedOf(o.selection, itemId) };
  };
  PB.tickWholesaleGroup = function (supplierId, group, on) {
    group = group || {};
    var n = 0;
    PB.catalog.forEach(function (c) {
      if (!isCountable(c.id)) return;
      if (group.brand && c.brand !== group.brand) return;
      if (group.series && c.series !== group.series) return;
      var cur = PB.get(c.id).boxes || 0;
      PB.setWholesaleTick(supplierId, c.id, on ? (cur > 0 ? cur : 1) : 0);
      n++;
    });
    return { ok: true, affected: n };
  };
  PB.clearWholesaleSelection = function (supplierId) {
    var o = loadWholesale();
    if (supplierId) delete o.selection[supplierId]; else o.selection = {};
    saveWholesale(o);
    return { ok: true };
  };
  function wholesaleLines(supplierId) {
    var sel = loadWholesale().selection[supplierId] || {};
    return Object.keys(sel).map(function (id) {
      var c = PB.byId.get(Number(id));
      if (!c) return null;
      var boxes = sel[id];
      var row = null;
      PB.snapshotFor(c.id).forEach(function (r) { if (r.supplier.id === supplierId) row = r; });
      var priced = !!(row && row.pricePerBox != null);
      return {
        itemId: c.id, flavorName: c.flavorName, brand: c.brand, series: c.series,
        seriesLabel: c.seriesLabel, subtitle: subtitle(c), boxes: boxes,
        units: boxes * PB.boxUnits(c.id),
        supplierId: supplierId, supplierName: supById(supplierId).name,
        pricePerBox: priced ? row.pricePerBox : null,
        priceLabel: money(priced ? row.pricePerBox : null),
        lineTotal: priced ? Math.round(row.pricePerBox * boxes * 100) / 100 : null,
        stockStatus: row ? row.status : null,
        needsSupplier: !priced,
        blockedReason: !row ? "no-snapshot" : (!priced ? "no-price" : (row.status === "OUT" ? "out" : null))
      };
    }).filter(Boolean);
  }
  PB.getWholesaleTotals = function () {
    var per = {}, selectedCost = 0, tickedLines = [];
    MATRIX_ORDER.forEach(function (sid) {
      var lines = wholesaleLines(sid);
      var cost = 0, boxes = 0, units = 0, blocked = [];
      lines.forEach(function (l) {
        boxes += l.boxes; units += l.units;
        if (l.lineTotal != null) cost += l.lineTotal;
        if (l.blockedReason) blocked.push({ itemId: l.itemId, flavorName: l.flavorName, reason: l.blockedReason });
        tickedLines.push(l);
      });
      cost = Math.round(cost * 100) / 100;
      selectedCost += cost;
      per[sid] = { supplierId: sid, name: supById(sid).name, lines: lines.length,
                   boxes: boxes, units: units, cost: cost, costLabel: money(cost),
                   blockedLines: blocked, pricingComplete: blocked.length === 0 };
    });
    /* One-supplier comparison: cheapest single supplier covering every
       ticked line with a price (comparison only — never auto-applied). */
    var bestSingle = null;
    MATRIX_ORDER.forEach(function (sid) {
      var cost = 0, missing = 0;
      tickedLines.forEach(function (l) {
        var row = null;
        PB.snapshotFor(l.itemId).forEach(function (r) { if (r.supplier.id === sid) row = r; });
        if (row && row.pricePerBox != null) cost += row.pricePerBox * l.boxes; else missing++;
      });
      cost = Math.round(cost * 100) / 100;
      if (missing === 0 && tickedLines.length && (!bestSingle || cost < bestSingle.cost)) {
        bestSingle = { supplierId: sid, name: supById(sid).name, cost: cost, costLabel: money(cost) };
      }
    });
    selectedCost = Math.round(selectedCost * 100) / 100;
    return {
      perSupplier: per, selectedCost: selectedCost, selectedCostLabel: money(selectedCost),
      tickedLines: tickedLines.length,
      bestSingle: bestSingle,
      deltaVsBestSingle: bestSingle ? Math.round((selectedCost - bestSingle.cost) * 100) / 100 : null,
      snapshot: snapshotInfo()
    };
  };
  PB.saveWholesaleOrders = function () {
    var store = loadOrders(), made = [];
    MATRIX_ORDER.forEach(function (sid) {
      var lines = wholesaleLines(sid);
      if (!lines.length) return;
      store.seq++;
      var id = "o" + store.seq + "-" + Date.now();
      var rec = { id: id, status: "saved", label: "Wholesale · " + supById(sid).name,
                  createdAt: Date.now(), lines: lines, audit: [],
                  supplierScoped: true, supplierId: sid };
      auditPush(rec, null, "saved", "Wholesale selection saved for " + supById(sid).name);
      store.orders[id] = rec; /* Wholesale audit: maker + approver Reddy (Buddy). */ wholesaleAudit("wholesale-save", sid, lines, { by: "Reddy", approver: "Reddy", draftId: id, note: rec.label });
      made.push(shapeDraft(rec));
    });
    saveOrders(store);
    return made;
  };
  /* Place exactly Reddy's ticked lines for one supplier. Other open
     counts are preserved: snapshot boxes, zero, set ticked lines, send,
     restore the rest (including any unticked remainder of ticked lines). */
  PB.sendWholesaleOrder = function (supplierId, opts) {
    opts = opts || {};
    var sup = supById(supplierId);
    if (!sup) return { ok: false, error: "unknown supplier" };
    var lines = wholesaleLines(supplierId);
    if (!lines.length) return { ok: false, error: "nothing ticked for this supplier" };
    var blocked = lines.filter(function (l) { return l.blockedReason; });
    if (blocked.length && !opts.sendAnyway) {
      return { ok: false, error: "blocked lines need Reddy's call", blockers: blocked };
    }
    var before = {};
    PB.catalog.forEach(function (c) { var b = PB.get(c.id).boxes || 0; if (b > 0) before[c.id] = b; });
    PB.catalog.forEach(function (c) { if (before[c.id]) PB.setBoxes(c.id, 0, { quiet: true }); });
    lines.forEach(function (l) {
      PB.setBoxes(l.itemId, l.boxes, { quiet: true });
      PB.setSupplierOverride(l.itemId, supplierId);
    });
    var batch = PB.placeOrder({ type: "all" }, function (c) {
      var row = null;
      PB.snapshotFor(c.id).forEach(function (r) { if (r.supplier.id === supplierId) row = r; });
      return row && row.pricePerBox != null ? { id: supplierId, name: sup.name, price: row.pricePerBox } : null;
    });
    /* Restore pre-send counts minus what was sent. */
    var sent = {};
    lines.forEach(function (l) { sent[l.itemId] = l.boxes; });
    Object.keys(before).forEach(function (id) {
      var remain = before[id] - (sent[id] || 0);
      if (remain > 0) PB.setBoxes(Number(id), remain, { quiet: true });
    });
    if (!batch) return { ok: false, error: "nothing to send" };
    var store = loadOrders();
    var meta = store.batchMeta[batch.id] || { status: "sent", audit: [] };
    auditPush(meta, "sent", "sent", "Wholesale order placed by Reddy · " + sup.name);
    store.batchMeta[batch.id] = meta;
    saveOrders(store);
    /* Wholesale audit: maker + approver Reddy (Buddy). */ wholesaleAudit("wholesale-send", supplierId, lines, { by: "Reddy", approver: "Reddy", orderId: batch.id, note: "Wholesale order sent · " + sup.name }); PB.clearWholesaleSelection(supplierId);
    return { ok: true, order: shapeBatch(batch, meta) };
  };

  /* Demo-data guard (v1.7): loadDemoData writes through the live setters
     and placeOrder({type:"all"}), so on a browser holding real counts it
     would overwrite in-hand/boxes on picked items, sweep any open order
     into demo batches, and add demo units to in-hand. The guard refuses
     unless the browser is empty; {force:true} backs up state + orders
     first, and restoreDemoBackup() puts the real data back. */
  var DEMO_BACKUP_KEY = "puffbuddy.demoBackup.v1";
  var ENGINE_STATE_KEY = "puffbuddy.state.v1"; // engine persistence key
  var _demoBackup = null;
  function deepCopy(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  PB.getDemoDataGuard = function () {
    var filled = PB.getTotals().filledItems || 0;
    var batches = (PB.getState && PB.getState().batches) || [];
    var drafts = Object.keys(loadOrders().orders || {}).length;
    var has = filled > 0 || batches.length > 0 || drafts > 0;
    return {
      hasRealData: has, filledItems: filled, sentOrders: batches.length, drafts: drafts,
      message: has
        ? "This browser already has real counts or orders, so demo data was not loaded. Open the preview in a fresh or private tab for demo data — or force-load to back up and replace, then restore."
        : "This browser is empty — demo data can load safely."
    };
  };
  function backupForDemo() {
    var st = (PB.getState && PB.getState()) || { items: {}, batches: [] };
    var bk = { at: Date.now(), items: deepCopy(st.items || {}), batches: deepCopy(st.batches || []), orders: deepCopy(loadOrders()) };
    _demoBackup = bk;
    try { if (typeof localStorage !== "undefined") localStorage.setItem(DEMO_BACKUP_KEY, JSON.stringify(bk)); } catch (e) {}
    return bk;
  }
  PB.restoreDemoBackup = function () {
    var bk = _demoBackup;
    if (!bk) {
      try {
        var raw = (typeof localStorage !== "undefined") ? localStorage.getItem(DEMO_BACKUP_KEY) : null;
        if (raw) bk = JSON.parse(raw);
      } catch (e) {}
    }
    if (!bk) return { ok: false, error: "no demo backup found" };
    var st = PB.getState();
    st.items = deepCopy(bk.items || {});
    st.batches = deepCopy(bk.batches || []);
    saveOrders(deepCopy(bk.orders || { seq: 0, orders: {}, batchMeta: {} }));
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(ENGINE_STATE_KEY, JSON.stringify({ version: st.version || 1, items: st.items, batches: st.batches }));
      }
    } catch (e) {}
    /* Same-value setter so the engine re-saves and the UI re-renders. */
    var first = PB.catalog[0];
    if (first) PB.setInHand(first.id, PB.get(first.id).inHand);
    return { ok: true, restoredAt: Date.now(), backupAt: bk.at };
  };

  /* Demo/test seed (v1.6, guarded in v1.7): deterministic example data
     across all 4 suppliers so a fresh browser/profile shows a populated
     app for testing. Picks items by supplier state (priced, savings, LOW,
     all-out, no-snapshot) rather than hard-coded ids. Creates: working
     counts, a saved draft, a placed draft, a received order, and a sent
     order containing one unassigned line (for the repair flow). UI: call
     from a "Load demo data" button; on {blocked:true} show guard.message
     and offer force-load (backs up first) or a fresh tab. */
  PB.loadDemoData = function (opts) {
    opts = opts || {};
    var guard = PB.getDemoDataGuard();
    var backupAt = null;
    if (guard.hasRealData) {
      if (!opts.force) return { blocked: true, reason: "existing-data", guard: guard };
      backupAt = backupForDemo().at;
    }
    function pick(pred, n, used) {
      var out = [];
      for (var i = 0; i < PB.catalog.length && out.length < n; i++) {
        var c = PB.catalog[i];
        if (used[c.id]) continue;
        if (pred(c)) { out.push(c); used[c.id] = true; }
      }
      return out;
    }
    function rowsOf(c) { return PB.snapshotFor(c.id); }
    var used = {};
    var priced = pick(function (c) { var a = PB.assignedSupplier(c.id); return a && a.pricePerBox != null; }, 10, used);
    var savings = pick(function (c) {
      var rs = rowsOf(c).filter(function (r) { return r.status !== "OUT" && r.pricePerBox != null; });
      return rs.length >= 2;
    }, 2, used);
    var low = pick(function (c) { return rowsOf(c).some(function (r) { return r.status === "LOW"; }); }, 2, used);
    var allOut = pick(function (c) { var rs = rowsOf(c); return rs.length > 0 && rs.every(function (r) { return r.status === "OUT"; }); }, 2, used);
    var noSnap = pick(function (c) { return rowsOf(c).length === 0; }, 2, used);

    function sendCurrent(note) {
      return PB.placeOrder({ type: "all" }, function (c) {
        var a = PB.assignedSupplier(c.id);
        return a ? { id: a.supplier.id, name: a.supplier.name, price: a.pricePerBox } : null;
      });
    }
    /* Received order (history example). */
    priced.slice(0, 3).forEach(function (c, i) { PB.setInHand(c.id, 4 + i); PB.setBoxes(c.id, 2); });
    var b1 = sendCurrent();
    if (b1) PB.markReceived(b1.id, { note: "Demo: delivered", receivedLines: b1.lines.map(function (l) { return { itemId: l.id, receivedBoxes: l.boxes }; }), addToInHand: true });
    /* Sent order with one unassigned line (repair-flow example). */
    priced.slice(3, 6).forEach(function (c) { PB.setBoxes(c.id, 3); });
    if (noSnap[0]) PB.setBoxes(noSnap[0].id, 1);
    var b2 = sendCurrent();
    /* Saved + placed drafts. */
    priced.slice(6, 8).forEach(function (c) { PB.setBoxes(c.id, 2); });
    var dSaved = PB.saveOrderDraft("Demo saved draft");
    priced.slice(6, 8).forEach(function (c) { PB.setBoxes(c.id, 0, { quiet: true }); });
    priced.slice(8, 10).forEach(function (c) { PB.setBoxes(c.id, 1); });
    var dPlaced = PB.saveOrderDraft("Demo placed draft");
    if (dPlaced) PB.setOrderStatus(dPlaced.orderId, "placed", { note: "Demo: ready to send" });
    priced.slice(8, 10).forEach(function (c) { PB.setBoxes(c.id, 0, { quiet: true }); });
    /* Working counts for Count/Verify demo: blockers, savings, LOW, priced. */
    savings.forEach(function (c) {
      var rs = rowsOf(c).filter(function (r) { return r.status !== "OUT" && r.pricePerBox != null; })
        .sort(function (a, b) { return b.pricePerBox - a.pricePerBox; });
      PB.setBoxes(c.id, 2);
      if (rs[0]) PB.setSupplierOverride(c.id, rs[0].supplier.id); // pricier pick -> savings row
    });
    low.forEach(function (c) { PB.setInHand(c.id, 1); PB.setBoxes(c.id, 2); });
    allOut.forEach(function (c) { PB.setBoxes(c.id, 1); });
    if (noSnap[1]) PB.setBoxes(noSnap[1].id, 2);
    priced.slice(0, 4).forEach(function (c, i) { PB.setInHand(c.id, 6 + i); });
    return {
      blocked: false,
      backupAt: backupAt,
      receivedOrderId: b1 ? b1.id : null,
      sentOrderId: b2 ? b2.id : null,
      savedDraftId: dSaved ? dSaved.orderId : null,
      placedDraftId: dPlaced ? dPlaced.orderId : null,
      blockers: PB.getSendBlockers().count
    };
  };

  PB.MATRIX_ORDER = MATRIX_ORDER;
  PB.formatMoney = money;
  PB.EXTENSION_VERSION = "1.11";
})();

/* ============ v1.11 (2026-12-07): barcode learn-mapping + standard names ============ */
/* PuffBuddy v1.11 candidate — barcode learn-mapping + standard tile
   names (Kenna, Data Engine, 2026-12-07). Additive paste-after layer:
   load AFTER pb-extension.js (v1.10). No v1.10 behaviour changes;
   cards only gain fields. Not committed — folds into the extension
   on Reddy's yes.

   Why learn-mapping: the 699-item catalog carries no barcode/UPC/EAN
   fields (checked 2026-12-07 across catalog, seed, engine and
   extension), so a scanner cannot resolve codes from catalog data.
   Reddy scans a box once, picks the flavour once, the mapping is
   saved on-device, and every later scan of that code opens the tile
   instantly. One code maps to one flavour; a flavour may carry
   several codes (unit box vs case). Every assign/reassign/unassign
   writes an audit entry. Storage: localStorage
   'puffbuddy.barcodes.v1' = { map: {code: {itemId, at}}, audit: [] }.

   Standard name (Reddy's tile redesign, 2026-12-07): line 1 is the
   standard product name — brand + series in one form everywhere
   ("Geek Bar Pulse X", "Foger Switch Pro Kit"); line 2 is the
   flavour, smaller and not thick. seriesLabel already embeds the
   brand for Geek Bar / Fifty Bar, so the rule is: if seriesLabel
   starts with the brand, it IS the standard name; otherwise prefix
   the brand. Lost Mary ("MT35000 Turbo") and Foger ("Switch Pro
   Kit") get the prefix. */
(function () {
  var PB = window.PB;
  if (!PB) return;

  var BARCODES_KEY = "puffbuddy.barcodes.v1";
  var AUDIT_CAP = 200;

  function catalogItem(itemId) {
    var id = Number(itemId);
    for (var i = 0; i < PB.catalog.length; i++) {
      if (Number(PB.catalog[i].id) === id) return PB.catalog[i];
    }
    return null;
  }

  /* ---------- standard tile names ---------- */

  function standardNameOf(c) {
    if (!c) return "";
    var brand = (c.brand || "").trim();
    var label = (c.seriesLabel || "").trim();
    if (!label) return brand;
    if (!brand) return label;
    if (label.toLowerCase().indexOf(brand.toLowerCase()) === 0) return label;
    return brand + " " + label;
  }

  PB.getStandardName = function (itemId) {
    return standardNameOf(catalogItem(itemId));
  };

  /* Everything Buddy needs to render Reddy's tile text order:
     standard name first (semibold), flavour second (regular,
     muted), photo as primary identifier. hasImg=false means the
     tile must show the series placeholder, never a wrong-flavour
     photo (274 of 699 items have no img yet — see getImageGaps). */
  PB.getTileText = function (itemId) {
    var c = catalogItem(itemId);
    if (!c) return null;
    return {
      itemId: c.id,
      standardName: standardNameOf(c),
      flavourName: c.flavorName,
      brand: c.brand,
      series: c.series,
      seriesLabel: c.seriesLabel,
      img: c.img || "",
      hasImg: !!c.img
    };
  };

  /* Additive card enrichment: standardName + hasImg on every card
     Buddy renders (Count, search, groups ride on getCountCards). */
  function enrich(card) {
    if (!card) return card;
    card.standardName = standardNameOf({
      brand: card.brand, seriesLabel: card.seriesLabel
    });
    card.hasImg = !!card.img;
    return card;
  }
  var baseGetCountCard = PB.getCountCard;
  if (typeof baseGetCountCard === "function") {
    PB.getCountCard = function (itemId) { return enrich(baseGetCountCard(itemId)); };
  }
  var baseGetCountCards = PB.getCountCards;
  if (typeof baseGetCountCards === "function") {
    PB.getCountCards = function (filter) {
      return baseGetCountCards(filter).map(enrich);
    };
  }
  var baseSearch = PB.searchCatalog;
  if (typeof baseSearch === "function") {
    PB.searchCatalog = function (query) { return baseSearch(query).map(enrich); };
    PB.search = PB.searchCatalog;
  }

  /* ---------- image gaps (sourcing worklist) ---------- */

  /* Per-series missing-photo counts so image sourcing is a bounded
     job: [{brand, seriesLabel, total, withImg, missing}] sorted by
     missing desc, plus totals. Placeholder tiles are a data gap,
     not a UI choice — this is the list that closes it. */
  PB.getImageGaps = function () {
    var bySeries = {}, order = [];
    var total = 0, withImg = 0;
    PB.catalog.forEach(function (c) {
      var k = c.brand + "|" + c.seriesLabel;
      if (!bySeries[k]) {
        bySeries[k] = { brand: c.brand, seriesLabel: c.seriesLabel,
                        standardName: standardNameOf(c),
                        total: 0, withImg: 0, missing: 0, missingIds: [] };
        order.push(k);
      }
      var s = bySeries[k];
      s.total++; total++;
      if (c.img) { s.withImg++; withImg++; }
      else { s.missing++; s.missingIds.push(c.id); }
    });
    var series = order.map(function (k) { return bySeries[k]; })
      .sort(function (a, b) { return b.missing - a.missing; });
    return { total: total, withImg: withImg, missing: total - withImg, series: series };
  };

  /* ---------- barcode learn-mapping ---------- */

  function normalizeCode(code) {
    if (code == null) return null;
    var s = String(code).replace(/[\s-]+/g, "").toUpperCase();
    if (!/^[A-Z0-9]{4,32}$/.test(s)) return null;
    return s;
  }
  PB.normalizeBarcode = normalizeCode;

  function loadBarcodes() {
    try {
      var raw = (typeof localStorage !== "undefined") ? localStorage.getItem(BARCODES_KEY) : null;
      var o = raw ? JSON.parse(raw) : null;
      if (o && o.map && o.audit) return o;
    } catch (e) {}
    return { map: {}, audit: [] };
  }
  function saveBarcodes(o) {
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(BARCODES_KEY, JSON.stringify(o));
    } catch (e) {}
  }
  function audit(o, entry) {
    entry.at = new Date().toISOString();
    o.audit.push(entry);
    if (o.audit.length > AUDIT_CAP) o.audit = o.audit.slice(-AUDIT_CAP);
  }

  /* Scan entry point. Known code -> the flavour's fresh card (Buddy
     opens its tile active). Unknown code -> found:false so Buddy
     shows the pick-once sheet; invalid code -> ok:false. */
  PB.findByBarcode = function (code) {
    var c = normalizeCode(code);
    if (!c) return { ok: false, found: false, code: code == null ? null : String(code), error: "invalid-code" };
    var o = loadBarcodes();
    var rec = o.map[c];
    if (!rec) return { ok: true, found: false, code: c };
    var item = catalogItem(rec.itemId);
    if (!item) return { ok: true, found: false, code: c, staleItemId: rec.itemId };
    return {
      ok: true, found: true, code: c, itemId: item.id,
      assignedAt: rec.at || null,
      countable: typeof PB.isCountable === "function" ? PB.isCountable(item.id) : true,
      card: typeof PB.getCountCard === "function" ? PB.getCountCard(item.id) : null,
      tile: PB.getTileText(item.id)
    };
  };

  /* Pick-once save. Reassigning a code to a different flavour is
     allowed (wrong pick correction) and audited with the previous
     itemId. Pending flavours may be assigned (the box exists on the
     shelf) but the result flags countable:false so the tile stays
     locked until Reddy approves the flavour. */
  PB.assignBarcode = function (code, itemId, opts) {
    var c = normalizeCode(code);
    if (!c) return { ok: false, error: "invalid-code" };
    var item = catalogItem(itemId);
    if (!item) return { ok: false, error: "unknown-item", itemId: itemId };
    var o = loadBarcodes();
    var prev = o.map[c] ? o.map[c].itemId : null;
    o.map[c] = { itemId: item.id, at: new Date().toISOString() };
    audit(o, { action: prev == null ? "assign" : "reassign", code: c,
               itemId: item.id, prevItemId: prev,
               by: (opts && opts.by) || "reddy" });
    saveBarcodes(o);
    return {
      ok: true, code: c, itemId: item.id, prevItemId: prev,
      countable: typeof PB.isCountable === "function" ? PB.isCountable(item.id) : true,
      tile: PB.getTileText(item.id)
    };
  };

  PB.unassignBarcode = function (code, opts) {
    var c = normalizeCode(code);
    if (!c) return { ok: false, error: "invalid-code" };
    var o = loadBarcodes();
    var prev = o.map[c] ? o.map[c].itemId : null;
    if (prev == null) return { ok: true, code: c, removed: false };
    delete o.map[c];
    audit(o, { action: "unassign", code: c, itemId: null, prevItemId: prev,
               by: (opts && opts.by) || "reddy" });
    saveBarcodes(o);
    return { ok: true, code: c, removed: true, prevItemId: prev };
  };

  PB.getBarcodesForItem = function (itemId) {
    var id = Number(itemId), o = loadBarcodes(), out = [];
    Object.keys(o.map).forEach(function (code) {
      if (Number(o.map[code].itemId) === id) out.push(code);
    });
    return out.sort();
  };

  PB.getBarcodeStats = function () {
    var o = loadBarcodes(), items = {}, mapped = 0, pendingMapped = 0;
    Object.keys(o.map).forEach(function (code) {
      mapped++;
      items[o.map[code].itemId] = 1;
      if (typeof PB.isCountable === "function" && !PB.isCountable(o.map[code].itemId)) pendingMapped++;
    });
    return {
      mappedCodes: mapped,
      mappedItems: Object.keys(items).length,
      pendingMappedCodes: pendingMapped,
      catalogItems: PB.catalog.length,
      auditEntries: o.audit.length
    };
  };

  PB.getBarcodeAudit = function () { return loadBarcodes().audit.slice(); };

  PB.BARCODE_LAYER_VERSION = "1.11";
})();
