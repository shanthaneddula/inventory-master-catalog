/*
 * PuffBuddy — PB extension: Verify matrix + By Supplier (Kenna, Data Engine)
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
  function statusDisplay(status, qty) {
    if (status === "LOW") return "● LOW" + (qty != null ? " ≤" + qty : "");
    return status;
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
      onOrder: oo ? { boxes: oo.boxes || 0, suppliers: oo.suppliers || [], batchIds: oo.batchIds || [] } : null,
      chip: chipFor(c),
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

  /* Task 1: brand stats with series breakdown (same filled rule as brandProgress) */
  PB.getBrandStats = function () {
    var map = {}, order = [];
    PB.catalog.forEach(function (c) {
      var b = map[c.brand];
      if (!b) { b = map[c.brand] = { brand: c.brand, total: 0, filled: 0, seriesMap: {}, seriesOrder: [] }; order.push(c.brand); }
      b.total++;
      var f = filledOf(PB.get(c.id));
      if (f) b.filled++;
      var s = b.seriesMap[c.series];
      if (!s) { s = b.seriesMap[c.series] = { series: c.series, seriesLabel: c.seriesLabel, total: 0, filled: 0 }; b.seriesOrder.push(c.series); }
      s.total++;
      if (f) s.filled++;
    });
    return order.sort().map(function (k) {
      var b = map[k];
      return { brand: b.brand, total: b.total, filled: b.filled,
               label: b.filled + " of " + b.total + " filled",
               series: b.seriesOrder.map(function (sk) {
                 var s = b.seriesMap[sk];
                 return { series: s.series, seriesLabel: s.seriesLabel, total: s.total, filled: s.filled,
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
      if (filter.brand && filter.brand !== "all" && c.brand !== filter.brand) return;
      if (filter.series && filter.series !== "all" && c.series !== filter.series) return;
      if (filter.query && !matches(c, filter.query)) return;
      if (filter.onlyOrder && !(PB.get(c.id).boxes > 0)) return;
      if (filter.onlyFilled && !filledOf(PB.get(c.id))) return;
      out.push(c);
    });
    var oo = onOrderMap();
    var cards = sortCatalog(out).map(function (c) { return cardFor(c, oo); });
    if (filter.excludeOnOrder) cards = cards.filter(function (cd) { return !cd.onOrder; });
    return cards;
  };

  /* Task 3: Verify matrix — Brand -> Series -> Items, tap-to-assign cells.
     Default scope = engine matrixReport(): counted or ordered items only,
     sent/on-order excluded. { showAll: true } = full catalog (v1.0). */
  PB.getVerifyMatrix = function (filter) {
    filter = filter || {};
    var showAll = !!(filter.showAll || filter.showEmpty);
    var cards = PB.getCountCards(filter);
    if (!showAll) {
      cards = cards.filter(function (cd) { return cd.counted && !cd.onOrder; });
    }
    var brandMap = {}, brandOrder = [], totalItems = 0;
    cards.forEach(function (card) {
      var b = brandMap[card.brand];
      if (!b) { b = brandMap[card.brand] = { brand: card.brand, seriesMap: {}, seriesOrder: [] }; brandOrder.push(card.brand); }
      var s = b.seriesMap[card.series];
      if (!s) { s = b.seriesMap[card.series] = { series: card.series, seriesLabel: card.seriesLabel, items: [] }; b.seriesOrder.push(card.series); }
      var cells = {};
      card.suppliers.forEach(function (o) {
        cells[o.supplierId] = {
          supplierId: o.supplierId, name: o.name, carried: o.carried,
          status: o.status, statusLabel: o.statusLabel, qty: o.qty,
          pricePerBox: o.pricePerBox, priceLabel: o.priceLabel, stale: o.stale,
          active: o.supplierId === card.chosenSupplierId,
          disabled: !o.selectable // OUT / not carried / no price: grayed, not tappable
        };
      });
      totalItems++;
      s.items.push({
        itemId: card.itemId, flavorName: card.flavorName, subtitle: card.subtitle,
        inHand: card.inHand, boxes: card.boxes, ord: card.boxes, units: card.units, filled: card.filled,
        onOrder: card.onOrder,
        chosenSupplierId: card.chosenSupplierId, chosenSupplier: card.chosenSupplierId, cells: cells
      });
    });
    return {
      suppliers: MATRIX_ORDER.map(function (id) { return supById(id); }),
      totalItems: totalItems,
      scope: showAll ? "all" : "counted",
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
    return { supplier: sup, items: items, summary: summary };
  };

  /* Totals across the open order (verifySummary semantics, computed here
     so it works wherever the extension loads). */
  PB.getTotals = function () {
    var oo = onOrderMap();
    var t = { totalItems: PB.catalog.length, filledItems: 0, orderItems: 0, orderUnits: 0,
              estCost: 0, needsSupplierItems: 0, bySupplier: {} };
    PB.SUPPLIERS.forEach(function (s) { t.bySupplier[s.id] = { items: 0, boxes: 0, units: 0, estCost: 0, estCostLabel: "$0" }; });
    PB.catalog.forEach(function (c) {
      var e = PB.get(c.id);
      if (filledOf(e)) t.filledItems++;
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
    var cur = PB.get(itemId).inHand || 0;
    PB.setInHand(itemId, Math.max(0, cur + delta));
    return PB.get(itemId).inHand;
  };
  PB.adjustOrd = function (itemId, delta) {
    if (typeof PB.bumpBoxes === "function") PB.bumpBoxes(itemId, delta);
    else PB.setBoxes(itemId, Math.max(0, (PB.get(itemId).boxes || 0) + delta));
    return PB.get(itemId).boxes || 0;
  };
  PB.setIn = function (itemId, v) { return PB.setInHand(itemId, v); };
  PB.setOrd = function (itemId, v) { return PB.setBoxes(itemId, v); };
  PB.formatQty = function (v) { return v == null ? "—" : String(v); };

  PB.MATRIX_ORDER = MATRIX_ORDER;
  PB.formatMoney = money;
  PB.EXTENSION_VERSION = "1.1";
})();
