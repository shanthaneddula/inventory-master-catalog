/*
 * PuffBuddy — PB data layer (Kenna, Data Engine / Back-End)
 * ---------------------------------------------------------
 * Owns: window.PB, state management, data formatting. No CSS, no DOM rendering.
 * Buddy (UI) renders from these functions and mutates state ONLY through PB calls.
 *
 * Data inputs (same shapes as the current prototype):
 *   products:  [{ id, brand, series, seriesLabel, flavorName, flavorProfile,
 *                 puffCount, nicotineLevel, batteryCapacity, img, ... }]
 *   wholesale: { "<itemId>": [ [price, stockQty, flags, note?], x4 ] }
 *              flags bitmask: 1 = carried, 2 = in stock, 4 = uncertain match
 *   Supplier column order in wholesale arrays: ludicrous, fs, aws, xpress.
 *
 * Persistence keys are unchanged from the prototype so existing counts survive:
 *   counts  "foger-shelf-count-static-v1"          { id: [shelf, order] }
 *   touched "foger-shelf-count-static-v1-touched"  { id: 1 }
 *   picks   "wholesale-picks-v1"                   { id: supplierIndex }
 */
(function (global) {
  "use strict";

  var SUPPLIERS = [
    { id: "ludicrous", name: "Ludicrous" },
    { id: "fs", name: "FS" },
    { id: "aws", name: "AWS" },
    { id: "xpress", name: "Xpress" }
  ];
  // Display order for the Verify matrix columns (Task 3).
  var SUPPLIER_ORDER = ["aws", "xpress", "fs", "ludicrous"];

  var STORE_KEY = "foger-shelf-count-static-v1";
  var TOUCHED_KEY = "foger-shelf-count-static-v1-touched";
  var PICK_KEY = "wholesale-picks-v1";

  var storage = null;
  try { storage = global.localStorage || null; } catch (e) { storage = null; }
  var memStore = {};
  function storeGet(k) {
    if (storage) { try { return storage.getItem(k); } catch (e) { /* fall through */ } }
    return Object.prototype.hasOwnProperty.call(memStore, k) ? memStore[k] : null;
  }
  function storeSet(k, v) {
    if (storage) { try { storage.setItem(k, v); return; } catch (e) { /* fall through */ } }
    memStore[k] = v;
  }

  var itemsById = {};      // itemId -> product (deduped)
  var itemOrder = [];      // itemIds in catalog order
  var wholesale = {};      // itemId -> raw supplier entries
  var counts = {};         // itemId -> [shelf, order]
  var touched = {};        // itemId -> 1
  var picks = {};          // itemId -> supplierIndex
  var listeners = [];

  function loadJSON(key, fallback) {
    try { var v = JSON.parse(storeGet(key) || "null"); return v == null ? fallback : v; }
    catch (e) { return fallback; }
  }
  function saveCounts() { storeSet(STORE_KEY, JSON.stringify(counts)); }
  function saveTouched() { storeSet(TOUCHED_KEY, JSON.stringify(touched)); }
  function savePicks() { storeSet(PICK_KEY, JSON.stringify(picks)); }

  function emit(type, itemId) {
    var evt = { type: type, itemId: itemId == null ? null : String(itemId) };
    listeners.slice().forEach(function (fn) { try { fn(evt); } catch (e) { /* UI error must not break state */ } });
  }

  function supplierIndex(supplierId) {
    for (var i = 0; i < SUPPLIERS.length; i++) if (SUPPLIERS[i].id === supplierId) return i;
    return -1;
  }
  function supplierById(supplierId) {
    var i = supplierIndex(supplierId);
    return i >= 0 ? SUPPLIERS[i] : null;
  }

  /* ---------- formatting (Kenna owns data formatting) ---------- */
  function formatMoney(v) {
    if (v == null || isNaN(v)) return "—";
    var n = Number(v);
    return "$" + (n % 1 === 0 ? String(n) : n.toFixed(2));
  }
  function formatQty(v) { return String(Math.max(0, parseInt(v, 10) || 0)); }

  /* ---------- supplier offers ---------- */
  function offerFor(itemId, idx) {
    var ws = wholesale[String(itemId)];
    var e = ws ? ws[idx] : null;
    var sup = SUPPLIERS[idx];
    if (!e) {
      return { supplierId: sup.id, name: sup.name, price: null, priceLabel: "—",
               stockQty: null, carried: false, inStock: false, uncertain: false,
               status: "—", statusLabel: "Not carried", note: null, selectable: false };
    }
    var flags = e[2] || 0;
    var carried = !!(flags & 1), inStock = !!(flags & 2), uncertain = !!(flags & 4);
    var price = (e[0] == null ? null : Number(e[0]));
    var stockQty = (e[1] == null ? null : e[1]);
    return {
      supplierId: sup.id, name: sup.name,
      price: price, priceLabel: formatMoney(price),
      stockQty: stockQty,
      carried: carried, inStock: inStock, uncertain: uncertain,
      status: !carried ? "—" : (inStock ? "IN" : "OUT"),
      statusLabel: !carried ? "Not carried" : (inStock ? (stockQty != null ? String(stockQty) + " in stock" : "In stock") : "Out of stock"),
      note: e[3] || null,
      selectable: carried
    };
  }
  function getSupplierOptions(itemId) {
    return SUPPLIERS.map(function (s, i) { return offerFor(itemId, i); });
  }
  function cheapestIdx(itemId, inStockOnly) {
    var best = -1, bestPrice = Infinity;
    SUPPLIERS.forEach(function (s, i) {
      var o = offerFor(itemId, i);
      if (!o.carried || o.price == null) return;
      if (inStockOnly && !o.inStock) return;
      if (o.price < bestPrice) { bestPrice = o.price; best = i; }
    });
    return best;
  }
  function getChosenSupplier(itemId) {
    var id = String(itemId);
    var pick = picks[id];
    if (pick != null && SUPPLIERS[pick]) {
      var picked = offerFor(id, pick);
      if (picked.carried) return picked;
    }
    var idx = cheapestIdx(id, true);
    if (idx < 0) idx = cheapestIdx(id, false);
    return idx >= 0 ? offerFor(id, idx) : null;
  }
  function chipFor(itemId) {
    var c = getChosenSupplier(itemId);
    if (!c) return { supplierId: null, label: "No supplier", priceLabel: "—", status: "—" };
    // e.g. "AWS IN · $57.50" (Buddy appends the ▾ affordance)
    return { supplierId: c.supplierId, label: c.name + " " + c.status + " · " + c.priceLabel,
             priceLabel: c.priceLabel, status: c.status, uncertain: c.uncertain };
  }
  function selectSupplier(itemId, supplierId, opts) {
    var idx = supplierIndex(supplierId);
    if (idx < 0) return false;
    var o = offerFor(itemId, idx);
    if (!o.carried) return false;
    if (opts && opts.requireInStock && !o.inStock) return false;
    picks[String(itemId)] = idx;
    savePicks();
    emit("supplier", itemId);
    return true;
  }

  /* ---------- counts state ---------- */
  function getCounts(itemId) {
    var c = counts[String(itemId)];
    return { inHand: c ? (c[0] || 0) : 0, ord: c ? (c[1] || 0) : 0, filled: !!touched[String(itemId)] };
  }
  function setCount(itemId, field, value) {
    var id = String(itemId);
    var v = Math.max(0, parseInt(value, 10) || 0);
    var c = counts[id] || [0, 0];
    if (field === "inHand" || field === "shelf") c[0] = v; else c[1] = v;
    counts[id] = c;
    if (!touched[id]) { touched[id] = 1; saveTouched(); }
    saveCounts();
    emit("counts", id);
    return getCounts(id);
  }
  function setIn(itemId, qty) { return setCount(itemId, "inHand", qty); }
  function setOrd(itemId, qty) { return setCount(itemId, "ord", qty); }
  function adjustIn(itemId, delta) { return setIn(itemId, getCounts(itemId).inHand + (parseInt(delta, 10) || 0)); }
  function adjustOrd(itemId, delta) { return setOrd(itemId, getCounts(itemId).ord + (parseInt(delta, 10) || 0)); }

  /* ---------- item view models ---------- */
  function subtitle(p) { return p.brand + " · " + (p.seriesLabel || p.series || ""); }
  function countCard(p) {
    var c = getCounts(p.id);
    return {
      itemId: p.id,
      flavorName: p.flavorName,
      brand: p.brand, series: p.series, seriesLabel: p.seriesLabel || p.series,
      subtitle: subtitle(p),
      flavorProfile: p.flavorProfile || "", puffCount: p.puffCount || "",
      nicotineLevel: p.nicotineLevel || "", batteryCapacity: p.batteryCapacity || "",
      img: p.img || "",
      inHand: c.inHand, ord: c.ord, filled: c.filled,
      chip: chipFor(p.id),
      chosenSupplier: getChosenSupplier(p.id),
      suppliers: getSupplierOptions(p.id)
    };
  }
  function sortItems(list) {
    return list.sort(function (a, b) {
      if (a.brand !== b.brand) return a.brand < b.brand ? -1 : 1;
      var sa = a.seriesLabel || a.series || "", sb = b.seriesLabel || b.series || "";
      if (sa !== sb) return sa < sb ? -1 : 1;
      return a.flavorName < b.flavorName ? -1 : (a.flavorName > b.flavorName ? 1 : 0);
    });
  }
  function allItems() { return itemOrder.map(function (id) { return itemsById[id]; }); }

  function matchesQuery(p, q) {
    if (!q) return true;
    var hay = (p.flavorName + " " + p.brand + " " + (p.seriesLabel || "") + " " + (p.flavorProfile || "")).toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every(function (t) { return hay.indexOf(t) >= 0; });
  }

  /* ---------- Task 1: brands + search ---------- */
  function getBrands() {
    var byBrand = {};
    allItems().forEach(function (p) {
      var b = byBrand[p.brand] || (byBrand[p.brand] = { brand: p.brand, total: 0, filled: 0, seriesMap: {} });
      b.total++;
      if (touched[String(p.id)]) b.filled++;
      var s = b.seriesMap[p.series] || (b.seriesMap[p.series] = { series: p.series, seriesLabel: p.seriesLabel || p.series, total: 0, filled: 0 });
      s.total++;
      if (touched[String(p.id)]) s.filled++;
    });
    return Object.keys(byBrand).sort().map(function (k) {
      var b = byBrand[k];
      return {
        brand: b.brand, total: b.total, filled: b.filled,
        label: b.filled + " of " + b.total + " filled",
        series: Object.keys(b.seriesMap).map(function (sk) {
          var s = b.seriesMap[sk];
          return { series: s.series, seriesLabel: s.seriesLabel, total: s.total, filled: s.filled,
                   label: s.filled + " of " + s.total + " filled" };
        })
      };
    });
  }
  function search(query) {
    var q = (query || "").trim();
    if (!q) return [];
    return sortItems(allItems().filter(function (p) { return matchesQuery(p, q); })).map(countCard);
  }

  /* ---------- Task 2: count list (one card per itemId) ---------- */
  function getCountItems(filter) {
    filter = filter || {};
    var seen = {};
    var out = [];
    allItems().forEach(function (p) {
      var id = String(p.id);
      if (seen[id]) return; // dedupe guard: exactly one card per product
      seen[id] = 1;
      if (filter.brand && filter.brand !== "all" && p.brand !== filter.brand) return;
      if (filter.series && filter.series !== "all" && p.series !== filter.series) return;
      if (filter.query && !matchesQuery(p, filter.query)) return;
      if (filter.onlyOrder && getCounts(p.id).ord === 0) return;
      out.push(p);
    });
    return sortItems(out).map(countCard);
  }

  /* ---------- Task 3: verify matrix ---------- */
  function getVerifyMatrix(filter) {
    var cards = getCountItems(filter || {});
    var brandMap = {}, brandOrder = [];
    cards.forEach(function (card) {
      var b = brandMap[card.brand];
      if (!b) { b = brandMap[card.brand] = { brand: card.brand, seriesMap: {}, seriesOrder: [] }; brandOrder.push(card.brand); }
      var s = b.seriesMap[card.series];
      if (!s) { s = b.seriesMap[card.series] = { series: card.series, seriesLabel: card.seriesLabel, items: [] }; b.seriesOrder.push(card.series); }
      var chosenId = card.chosenSupplier ? card.chosenSupplier.supplierId : null;
      var cells = {};
      card.suppliers.forEach(function (o) {
        cells[o.supplierId] = {
          supplierId: o.supplierId, name: o.name, price: o.price, priceLabel: o.priceLabel,
          status: o.status, statusLabel: o.statusLabel, stockQty: o.stockQty,
          carried: o.carried, inStock: o.inStock, uncertain: o.uncertain, note: o.note,
          active: o.supplierId === chosenId,
          disabled: !o.carried || !o.inStock // OUT / not-carried cells render grayed, not tappable
        };
      });
      s.items.push({
        itemId: card.itemId, flavorName: card.flavorName, subtitle: card.subtitle,
        inHand: card.inHand, ord: card.ord, filled: card.filled,
        chosenSupplierId: chosenId, cells: cells
      });
    });
    return {
      suppliers: SUPPLIER_ORDER.map(supplierById),
      brands: brandOrder.map(function (bk) {
        var b = brandMap[bk];
        return { brand: b.brand, series: b.seriesOrder.map(function (sk) { return b.seriesMap[sk]; }) };
      })
    };
  }

  /* ---------- Task 4: by supplier ---------- */
  function getBySupplier(supplierId) {
    var idx = supplierIndex(supplierId);
    if (idx < 0) return { supplier: null, items: [], summary: { total: 0, inStock: 0, out: 0, orderUnits: 0, estCost: 0 } };
    var items = [];
    var summary = { total: 0, inStock: 0, out: 0, orderUnits: 0, estCost: 0 };
    sortItems(allItems().slice()).forEach(function (p) {
      var o = offerFor(p.id, idx);
      if (!o.carried) return;
      var c = getCounts(p.id);
      var chosen = getChosenSupplier(p.id);
      items.push({
        itemId: p.id, flavorName: p.flavorName, brand: p.brand,
        series: p.series, seriesLabel: p.seriesLabel || p.series, subtitle: subtitle(p),
        img: p.img || "", inHand: c.inHand, ord: c.ord, filled: c.filled,
        offer: o, isChosenSupplier: !!chosen && chosen.supplierId === supplierId
      });
      summary.total++;
      if (o.inStock) summary.inStock++; else summary.out++;
      summary.orderUnits += c.ord;
      if (o.price != null) summary.estCost += o.price * c.ord;
    });
    summary.estCost = Math.round(summary.estCost * 100) / 100;
    summary.estCostLabel = formatMoney(summary.estCost);
    return { supplier: SUPPLIERS[idx], items: items, summary: summary };
  }

  /* ---------- totals ---------- */
  function getTotals() {
    var t = { totalItems: itemOrder.length, filledItems: 0, orderItems: 0, orderUnits: 0, estCost: 0, bySupplier: {} };
    SUPPLIERS.forEach(function (s) { t.bySupplier[s.id] = { supplierId: s.id, name: s.name, items: 0, units: 0, estCost: 0 }; });
    allItems().forEach(function (p) {
      var c = getCounts(p.id);
      if (c.filled) t.filledItems++;
      if (c.ord > 0) {
        t.orderItems++; t.orderUnits += c.ord;
        var chosen = getChosenSupplier(p.id);
        if (chosen && chosen.price != null) {
          t.estCost += chosen.price * c.ord;
          var bs = t.bySupplier[chosen.supplierId];
          bs.items++; bs.units += c.ord; bs.estCost += chosen.price * c.ord;
        }
      }
    });
    t.estCost = Math.round(t.estCost * 100) / 100;
    t.estCostLabel = formatMoney(t.estCost);
    Object.keys(t.bySupplier).forEach(function (k) {
      var bs = t.bySupplier[k];
      bs.estCost = Math.round(bs.estCost * 100) / 100;
      bs.estCostLabel = formatMoney(bs.estCost);
    });
    return t;
  }

  /* ---------- init ---------- */
  function readEmbedded(id) {
    try {
      var el = global.document && global.document.getElementById(id);
      return el ? JSON.parse(el.textContent) : null;
    } catch (e) { return null; }
  }
  function init(opts) {
    opts = opts || {};
    var products = opts.products || readEmbedded("catalog-data") || [];
    wholesale = opts.wholesale || readEmbedded("wholesale-data") || {};
    itemsById = {}; itemOrder = [];
    products.forEach(function (p) {
      var id = String(p.id);
      if (itemsById[id]) return; // dedupe by itemId at ingest
      itemsById[id] = p;
      itemOrder.push(id);
    });
    counts = loadJSON(STORE_KEY, {});
    touched = loadJSON(TOUCHED_KEY, {});
    picks = loadJSON(PICK_KEY, {});
    emit("init", null);
    return { itemCount: itemOrder.length, brands: getBrands().map(function (b) { return b.brand; }) };
  }

  function subscribe(fn) {
    if (typeof fn === "function") listeners.push(fn);
    return function () { listeners = listeners.filter(function (f) { return f !== fn; }); };
  }

  var PB = {
    SUPPLIERS: SUPPLIERS,
    SUPPLIER_ORDER: SUPPLIER_ORDER,
    init: init,
    subscribe: subscribe,
    onChange: subscribe,
    formatMoney: formatMoney,
    formatQty: formatQty,
    getBrands: getBrands,
    search: search,
    getCountItems: getCountItems,
    getSupplierOptions: getSupplierOptions,
    getChosenSupplier: getChosenSupplier,
    getChip: chipFor,
    selectSupplier: selectSupplier,
    assignSupplier: selectSupplier,
    getCounts: getCounts,
    setIn: setIn, setOrd: setOrd, adjustIn: adjustIn, adjustOrd: adjustOrd,
    getVerifyMatrix: getVerifyMatrix,
    getBySupplier: getBySupplier,
    getTotals: getTotals,
    _setStorageForTests: function (s) { storage = s; }
  };

  global.PB = PB;
  if (typeof module !== "undefined" && module.exports) module.exports = PB;
})(typeof window !== "undefined" ? window : globalThis);
