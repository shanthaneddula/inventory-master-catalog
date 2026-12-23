import { boxQuantity } from './wholesale.mjs';

export const WHOLESALE_BASKET_KEY = 'puffbuddy:wholesale-baskets:v1';

function upgradeBasket(old = {}) {
  return Object.fromEntries(Object.entries(old ?? {}).flatMap(([key, value]) => {
    const qty = boxQuantity(value);
    return qty ? [[key, { qty, revision: null }]] : [];
  }));
}

export function createWholesaleBasket({ storage, legacyKey, locks, revision }) {
  let cachedRaw, cachedLegacy, cached;
  function read() {
    const raw = storage.getItem(WHOLESALE_BASKET_KEY);
    const legacyRaw = storage.getItem(legacyKey);
    if (!cached || raw !== cachedRaw || legacyRaw !== cachedLegacy) {
      const data = raw ? JSON.parse(raw) : { scopes: {}, imported: false };
      let legacy = {};
      try { legacy = JSON.parse(legacyRaw) || {}; } catch { /* invalid legacy settings */ }
      cached = { data, legacy };
      cachedRaw = raw;
      cachedLegacy = legacyRaw;
    }
    return cached;
  }

  function snapshot(scope, source = read()) {
    return source.data.scopes[scope] ?? upgradeBasket(source.legacy.wholesaleBaskets?.[scope]);
  }

  function change(scope, update) {
    if (!locks?.request) throw new Error('Wholesale synchronization is unavailable in this browser.');
    return locks.request(WHOLESALE_BASKET_KEY, () => {
      const source = read();
      const data = structuredClone(source.data);
      const basket = { ...snapshot(scope, source) };
      if (!update(basket, data, source.legacy)) return;
      data.scopes[scope] = basket;
      storage.setItem(WHOLESALE_BASKET_KEY, JSON.stringify(data));
    });
  }

  function set(basket, key, qty) {
    if ((basket[key]?.qty ?? 0) === qty) return;
    if (qty === 0) delete basket[key];
    else basket[key] = { qty, revision: revision() };
  }

  function matches(entry, expected) {
    return entry?.qty === expected.qty && entry.revision === expected.revision;
  }

  return {
    snapshot,
    change,
    set,
    matches,
    hasLegacy() {
      const { data, legacy } = read();
      return !data.imported && Object.keys(legacy.wsOrders || {}).length > 0;
    },
    importLegacy(scope, isCurrent) {
      return change(scope, (basket, data, legacy) => {
        if (data.imported || !isCurrent()) return false;
        for (const [key, { qty }] of Object.entries(upgradeBasket(legacy.wsOrders))) {
          if (!Object.hasOwn(basket, key)) set(basket, key, qty);
        }
        data.imported = true;
        return true;
      });
    },
    acknowledge(scope, selections) {
      return change(scope, basket => {
        let changed = false;
        for (const [key, expected] of selections) {
          if (!matches(basket[key], expected)) continue;
          delete basket[key];
          changed = true;
        }
        return changed;
      });
    }
  };
}
