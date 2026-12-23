import { orderCSV, saveCatalogPhoto } from './lib/catalog-tools.mjs';
import { createWholesaleBasket, WHOLESALE_BASKET_KEY } from './lib/wholesale-basket.mjs';
import { priceInCents, formatCents, boxQuantity, unitsPerBox } from './lib/wholesale.mjs';
import { createCountOutbox } from './lib/count-outbox.mjs';
import { createSession } from './lib/session.mjs';
import { safeImageUrl, buildThumbElement } from './lib/escape.js';

// WP-03 CSP-safe visibility & layout helpers (zero inline element style mutations)
function setVisible(el, visible, mode = 'default') {
  if (!el) return;
  if (!visible) {
    el.classList.add('is-hidden');
    el.classList.remove('is-shown', 'is-shown-flex');
    return;
  }
  el.classList.remove('is-hidden', 'is-shown', 'is-shown-flex');
  if (mode === 'block') el.classList.add('is-shown');
  else if (mode === 'flex') el.classList.add('is-shown-flex');
}

function setHeaderShiftClass(headerEl, px) {
  if (!headerEl) return;
  for (const cls of [...headerEl.classList]) {
    if (cls.startsWith('header-shift-')) headerEl.classList.remove(cls);
  }
  if (px > 0) {
    const quantized = Math.min(1600, Math.ceil(px / 16) * 16);
    headerEl.classList.add(`header-shift-${quantized}`);
  }
}

// =========================================================
// 0. SUPABASE DATA LAYER (Round 3) — plain fetch against PostgREST
// (/rest/v1/) and GoTrue (/auth/v1/). No client library and no new
// CDN dependency: the shop WiFi is flaky and the page must not depend
// on one more remote file (the same reason the ZXing decoder is
// inlined). The publishable key below is designed to ship in page
// code; row-level security in the database is the protection. The
// service key never appears here.
// =========================================================
const SUPABASE_URL = 'https://wnznfynyfqagmyynjvcp.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_fJfaA4MZPQhQoY7M83dVOg_8hMr2x_Z';
const AUTH_KEY = 'puffbuddy_auth_session_v1';
const STORE_KEY = 'puffbuddy_active_store_v1';

const auth = createSession({
  key: AUTH_KEY, endpoint: SUPABASE_URL + '/auth/v1', apiKey: SUPABASE_ANON_KEY,
  onEnd: () => {
    appReady = false;
    catalogAdmin = false;
    activeStore = null;
    userStores = [];
    clearTimeout(syncTimer);
    document.body.classList.add('pb-locked');
    document.body.replaceChildren();
    location.reload();
  }
});
window.addEventListener('storage', event => {
  if (event.key === AUTH_KEY || event.key === null) auth.reconcile();
  if (event.key === WHOLESALE_BASKET_KEY && appReady && state.activeTab === 'wholesale') renderWholesaleTable();
});
window.addEventListener('pageshow', auth.reconcile);
document.addEventListener('visibilitychange', auth.reconcile);
let appReady = false;         // true once products + counts are loaded
let activeStore = null;       // { id, name, role }
let userStores = [];          // [{ id, name, role }]
let productUuidByLegacy = {}; // '11709' -> products.id (uuid)
let legacyByProductUuid = {}; // products.id (uuid) -> '11709'
let pendingDbProducts = [];   // products rows with approval_state = 'pending', Review-shaped
let dbAssignments = [];       // every barcode_assignments row (any state)
let dbProductRows = [];       // every products row, as last loaded
let dbActivity = [];          // latest activity_log rows, newest first (cap 100)
let priceColumnOk = true;     // products.user_price exists in loaded rows
let catalogAdmin = false;
// Assignment indexes, rebuilt by rebuildAssignmentIndexes() at load
// and after every assignment write.
let pendingAssignments = [];  // state = 'pending' rows
let rejectedCodes = new Set();// normalized codes with a 'rejected' row — never re-prompt
let assignmentCodeByProduct = {}; // product uuid -> raw code of its pending/approved assignment

function signOut() {
  appReady = false;
  document.body.classList.add('pb-locked');
  try { localStorage.removeItem(STORE_KEY); } catch {}
  return auth.logout();
}

async function sbRest(path, opts = {}) {
  const method = opts.method || 'GET';
  const body = opts.body === undefined ? undefined : JSON.stringify(opts.body);
  const result = await auth.authorized(async access => {
    const headers = { apikey: SUPABASE_ANON_KEY, Accept: 'application/json',
      ...opts.headers, Authorization: 'Bearer ' + access };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(SUPABASE_URL + '/rest/v1/' + path, { method, headers, body });
    const text = res.ok && res.status !== 204 ? await res.text() : '';
    return { status: res.status, ok: res.ok, value: text ? JSON.parse(text) : null };
  });
  if (!result.ok) throw new Error('Database error ' + result.status);
  return result.value;
}
// SELECT with paging: PostgREST caps a response at 1000 rows, so walk
// Range windows until a short page comes back (supplier_prices alone
// holds 1,148 rows).
async function sbSelectAll(path) {
  const rows = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    const page = await sbRest(path, { headers: { 'Range-Unit': 'items', Range: from + '-' + (from + size - 1) } });
    const arr = Array.isArray(page) ? page : [];
    rows.push(...arr);
    if (arr.length < size) break;
  }
  return rows;
}


// --- Stage B: lifecycle writes (products, assignments, activity) ---

// Every lifecycle event lands in activity_log with the signed-in
// user as actor. Fire-and-forget by design (a failed log write must
// not block the action it describes), but the in-memory list updates
// only when the row lands, so what he sees is what the database
// holds. Store-scoped events pass the active store's id (the
// activity policy only lets a member write their own store's
// rows); catalog decisions pass null and stay global.
async function sbUpdateProduct(uuid, patch) {
  const row = await sbRest('rpc/edit_catalog_product', { method: 'POST', body: { p_product: uuid, p_patch: patch } });
  if (row?.id !== uuid) throw new Error('Update affected no matching row.');
}
async function sbInsertAssignment(fields) {
  const row = await sbRest('rpc/submit_catalog_barcode', { method: 'POST', body: {
    p_store: activeStore.id, p_product: fields.product_id, p_code: fields.barcode, p_source: fields.source
  } });
  if (!row?.id) throw new Error('Barcode submission returned no row.');
  return row;
}
function rebuildAssignmentIndexes() {
  pendingAssignments = dbAssignments.filter(a => a.state === 'pending');
  // Only a product-less rejected row is a true Ignore ("never ask
  // again"). A rejected row WITH a product means a link was decided
  // against or removed — scanning that code asks again, exactly
  // like the old app did once a learned code was deleted.
  rejectedCodes = new Set(dbAssignments.filter(a => a.state === 'rejected' && !a.product_id).map(a => normalizeCode(a.barcode)));
  assignmentCodeByProduct = {};
  dbAssignments.forEach(a => {
    if (a.state === 'pending' || a.state === 'approved') assignmentCodeByProduct[a.product_id] = a.barcode;
  });
  // A pending product's code lives on its pending assignment (its
  // products.barcode stays null until an assignment is approved).
  pendingDbProducts.forEach(p => {
    const a = pendingAssignments.find(x => x.product_id === p.uuid);
    if (a) p.code = a.barcode;
  });
}
function pendingAssignmentForCode(norm, productUuid) {
  return pendingAssignments.find(a => normalizeCode(a.barcode) === norm && (!productUuid || a.product_id === productUuid)) || null;
}
// Pending assignments whose product is already approved get their
// own Review rows. A pending product's assignments are decided by
// approving the product itself, so they are never listed twice.
function reviewAssignments() {
  return pendingAssignments.filter(a => !pendingDbProducts.some(p => p.uuid === a.product_id));
}
function productNameForUuid(uuid) {
  const p = pendingDbProducts.find(r => r.uuid === uuid);
  if (p) return p.name;
  const key = legacyByProductUuid[uuid];
  if (key) { const f = findCatalogItemById(key); if (f) return f.item.name; }
  return 'a product';
}
function brandIdForName(name) {
  const slug = slugify(name);
  return slug === 'scanned-products' ? 'scanned' : slug;
}

async function sbResolveStores() {
  const members = await sbSelectAll('store_members?select=store_id,role&user_id=eq.' + encodeURIComponent(auth.current.user.id));
  if (!members.length) return [];
  const ids = members.map(m => m.store_id);
  const stores = await sbSelectAll('stores?select=id,name&id=in.(' + ids.join(',') + ')');
  const roleByStore = {};
  members.forEach(m => { roleByStore[m.store_id] = m.role; });
  return stores.map(s => ({ id: s.id, name: s.name, role: roleByStore[s.id] || 'staff' }));
}

// Build the app's nested CATALOG from flat products rows, keyed by
// legacy_catalog_id so every existing reference keeps working. Prices
// follow the embedded semantics exactly: ref carries the price
// whenever a row exists; prices carries it only when IN or LOW; and
// when a product+supplier somehow has rows from two snapshots, the
// latest snapshot_date wins.
// The catalog's series slugs are curated short forms ('kit',
// 'pod'), not slugified names — a row written with a made-up slug
// would split its series into a duplicate group when the catalog is
// rebuilt. Writers reuse the slug of any existing row with the
// same brand + series; only a genuinely new series gets a slug.
function seriesSlugFor(brandName, seriesName) {
  const hit = dbProductRows.find(r => r.brand === brandName && (r.series || 'Unassigned') === seriesName && r.series_slug);
  return hit ? hit.series_slug : slugify(seriesName);
}

function buildCatalogFromDb(productRows, priceRows, supplierRows) {
  const appIdBySupplierId = {};
  (supplierRows || []).forEach(s => { appIdBySupplierId[s.id] = String(s.name || '').toLowerCase(); });
  const latest = {};
  (priceRows || []).forEach(r => {
    const key = r.product_id + '|' + r.supplier_id;
    if (!latest[key] || String(r.snapshot_date) > String(latest[key].snapshot_date)) latest[key] = r;
  });
  const priceByProduct = {};
  Object.values(latest).forEach(r => {
    const appId = appIdBySupplierId[r.supplier_id];
    if (!appId) return;
    (priceByProduct[r.product_id] = priceByProduct[r.product_id] || {})[appId] = r;
  });
  productUuidByLegacy = {};
  legacyByProductUuid = {};
  pendingDbProducts = [];
  const brands = new Map();
  const sorted = [...productRows].sort((a, b) => (a.legacy_catalog_id || 0) - (b.legacy_catalog_id || 0));
  for (const row of sorted) {
    // Item key: the legacy catalog id when the row has one; rows
    // born in the app (scanned new entries) have none, so their
    // uuid is the key. Either way productUuidByLegacy maps the key
    // back to the uuid for counts and writes.
    const itemKey = row.legacy_catalog_id != null ? String(row.legacy_catalog_id) : row.id;
    productUuidByLegacy[itemKey] = row.id;
    legacyByProductUuid[row.id] = itemKey;
    if (row.approval_state === 'pending') {
      pendingDbProducts.push({
        id: 'dbp-' + row.id, uuid: row.id, dbPending: true, code: row.barcode || '', name: row.flavour,
        createdAt: row.created_at ? Date.parse(row.created_at) : Date.now(), pendingApproval: true,
        brandId: brandIdForName(row.brand), brandName: row.brand, seriesName: row.series || 'Unassigned',
        price: (typeof row.user_price === 'number' && row.user_price > 0) ? row.user_price : null, img: row.photo_url || ''
      });
      continue;
    }
    if (row.approval_state !== 'approved') continue; // rejected / archived: retained, invisible
    const brandId = brandIdForName(row.brand);
    if (!brands.has(brandId)) brands.set(brandId, { brandId, brandName: row.brand, series: [] });
    const brand = brands.get(brandId);
    const seriesName = row.series || 'Unassigned';
    const seriesId = brandId + '-' + (row.series_slug || slugify(seriesName));
    let series = brand.series.find(s => s.seriesId === seriesId);
    if (!series) { series = { seriesId, seriesName, items: [] }; brand.series.push(series); }
    const item = {
      id: itemKey, category: row.category || 'Disposable Vapes',
      barcode: row.barcode || null, sku: null, name: row.flavour, posQty: null,
      userPrice: (typeof row.user_price === 'number' && row.user_price > 0) ? row.user_price : null,
      img: row.photo_url || '', hand: 0, order: 0, packSize: unitsPerBox(row.pack_size),
      snapshots: {}, supplierIds: {},
      stock: { aws: null, xpress: null, fs: null, ludicrous: null },
      ref: { aws: null, xpress: null, fs: null, ludicrous: null },
      prices: { aws: null, xpress: null, fs: null, ludicrous: null }
    };
    const bySupplier = priceByProduct[row.id] || {};
    Object.keys(bySupplier).forEach(appId => {
      const r = bySupplier[appId];
      const cents = priceInCents(r.price_per_box);
      const price = cents === null ? null : cents / 100;
      if (!item.stock.hasOwnProperty(appId)) return;
      item.stock[appId] = r.stock_state;
      item.snapshots[appId] = r.snapshot_date;
      item.supplierIds[appId] = r.supplier_id;
      item.ref[appId] = price;
      item.prices[appId] = (r.stock_state === 'IN' || r.stock_state === 'LOW') ? price : null;
    });
    series.items.push(item);
  }
  // Series order follows the catalog's curated order per brand (the
  // old file listed Kit before Pod etc.), and items sort by name as
  // they did in the old file. Unlisted series keep first-appearance
  // order after the listed ones.
  const SERIES_ORDER = {
    'foger': ['kit', 'pod', 'bit', 'battery'],
    'geek-bar': ['pulse', 'pulse-x', 'mate-kit', 'mate-pod'],
    'fifty-bar': ['air', 'mini', 'dvrt', 'black-series', 'white-series', 'midnight-series', 'texas-edition', 'silver-series', 'nixodine', 'x-fruitia', 'x-hidden-hills', 'x-humble'],
    'lost-mary': ['mt35000-turbo', 'nera-fullview-kit', 'nera-fullview-pod', 'viz-55k']
  };
  brands.forEach(brand => {
    const order = SERIES_ORDER[brand.brandId] || [];
    brand.series.forEach((s, i) => {
      s.__ord = i;
      s.items.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    });
    brand.series.sort((a, b) => {
      const slugA = a.seriesId.slice(brand.brandId.length + 1);
      const slugB = b.seriesId.slice(brand.brandId.length + 1);
      const ia = order.indexOf(slugA); const ib = order.indexOf(slugB);
      const ka = ia === -1 ? 1000 + a.__ord : ia;
      const kb = ib === -1 ? 1000 + b.__ord : ib;
      return ka - kb;
    });
    brand.series.forEach(s => { delete s.__ord; });
  });
  // Brand order follows the app's canonical order (the order the
  // catalog has always shown), not raw legacy-id order — the ids
  // came from different source systems per brand. Unknown brands
  // follow in first-appearance order.
  const knownOrder = ['foger', 'geek-bar', 'fifty-bar', 'lost-mary'];
  const ordered = [];
  knownOrder.forEach(id => { if (brands.has(id)) { ordered.push(brands.get(id)); brands.delete(id); } });
  brands.forEach(b => ordered.push(b));
  return ordered;
}

let storeLoadGeneration = 0;
async function loadAppData(store = activeStore, { switching = false } = {}) {
  if (switchingStore && !switching) throw new Error('Store is switching.');
  const generation = ++storeLoadGeneration;
  const [productRows, priceRows, supplierRows, countRows, assignmentRows, activityRows, adminResult] = await Promise.all([
    // The authenticated product projection already has table-wide SELECT.
    // Optional fields can be absent from returned rows without a schema-error probe.
    sbSelectAll('products?select=*&order=legacy_catalog_id.asc,id.asc'),
    sbSelectAll('supplier_prices?select=product_id,supplier_id,price_per_box,stock_state,snapshot_date'),
    sbSelectAll('suppliers?select=id,name'),
    sbSelectAll('inventory_counts?select=product_id,in_hand,order_qty,checked,in_hand_version,order_qty_version,checked_version&store_id=eq.' + encodeURIComponent(store.id)),
    sbSelectAll('barcode_assignments?select=id,barcode,product_id,state,source,created_by,created_at,decided_at&order=created_at.asc'),
    sbRest('activity_log?select=id,store_id,actor,action,product_id,detail,created_at&order=created_at.desc,id.desc&limit=100'),
    sbRest('rpc/is_catalog_admin', { method: 'POST', body: {} }).catch(() => false)
  ]);
  const nextPriceColumnOk = productRows.length === 0 || productRows.some(row => Object.hasOwn(row, 'user_price'));
  for (const row of productRows) {
    const price = row.user_price == null ? null : Number(row.user_price);
    row.user_price = Number.isFinite(price) ? price : null;
  }
  auth.reconcile();
  if (!auth.current) throw new Error('Session changed.');
  const account = auth.current.user.id;
  let candidateLease = null;
  try {
    candidateLease = await sbRest('rpc/issue_count_lease', { method: 'POST', body: { p_store: store.id } });
  } catch { /* loaded counts can be drafted without a lease */ }
  auth.reconcile();
  if (auth.current?.user.id !== account) throw new Error('Session changed.');
  if (generation !== storeLoadGeneration || (!switching && activeStore !== store)) {
    throw new Error('Store load superseded.');
  }
  let pending;
  try { pending = countOutbox.list(account, store.id); }
  catch { throw new Error('Saved count drafts are unavailable. Restore browser storage and retry.'); }
  countLease = candidateLease;
  countVersions = new Map(countRows.map(row => [row.product_id, {
    in_hand: row.in_hand_version, order_qty: row.order_qty_version, checked: row.checked_version
  }]));
  priceColumnOk = nextPriceColumnOk;
  catalogAdmin = adminResult === true;
  if (switching) {
    activeStore = store;
    state.counts = {};
    try { localStorage.setItem(STORE_KEY, store.id); } catch { /* optional preference */ }
  }
  dbAssignments = assignmentRows || [];
  dbActivity = (activityRows || []).slice(0, 100);
  dbProductRows = productRows;
  CATALOG = buildCatalogFromDb(productRows, priceRows, supplierRows);
  rebuildAssignmentIndexes();
  // Counts: the database rows are the truth for catalog products.
  (countRows || []).forEach(r => {
    const legacyId = legacyByProductUuid[r.product_id];
    if (!legacyId) return;
    const hand = r.in_hand || 0, order = r.order_qty || 0;
    state.counts[legacyId] = { hand, order, checked: r.checked === true };
  });
  for (const row of pending) applyDraft(row);
  setSyncState(pending.length ? 'error' : 'saved');
  if (!catalogAdmin && editTargetId !== null && !newProductDraft) closeEditSheet();
}

// --- Count sync: debounced upserts into inventory_counts. A failed
// write retries once; after that the Saved pill turns into a sync
// error and tapping it retries — a count is never silently
// pretended saved.
const countOutbox = createCountOutbox();
let countLease = null;
let countVersions = new Map();
let countFlight = null;
const countFields = { in_hand: 'hand', order_qty: 'order', checked: 'checked' };

function scopedDrafts() {
  if (!auth.current || !activeStore) return [];
  return countOutbox.list(auth.current.user.id, activeStore.id);
}

function hasPendingCounts() {
  try { return scopedDrafts().length > 0 || Boolean(countFlight); }
  catch { return true; }
}

function applyDraft(row) {
  const item = legacyByProductUuid[row.product];
  if (!item) return;
  const entry = state.counts[item] || { hand: 0, order: 0, checked: false };
  state.counts[item] = { ...entry, [countFields[row.field]]: row.value };
}
let syncTimer = null;
function setSyncState(mode) {
  const pill = document.getElementById('sync-pill');
  const text = document.getElementById('sync-text');
  const dot = document.getElementById('sync-dot');
  if (!pill || !text) return;
  if (mode === 'error') {
    text.textContent = 'Sync error — tap to retry';
    pill.classList.add('sync-error');
    if (dot) { dot.classList.add('sync-dot-err'); dot.classList.remove('sync-dot-pending'); }
  } else if (mode === 'saving') {
    text.textContent = 'Saving…';
    pill.classList.remove('sync-error');
    if (dot) { dot.classList.add('sync-dot-pending'); dot.classList.remove('sync-dot-err'); }
  } else {
    text.textContent = 'Saved';
    pill.classList.remove('sync-error');
    if (dot) dot.classList.remove('sync-dot-err', 'sync-dot-pending');
  }
}
function saveCountDraft(item, field, value) {
  if (switchingStore || !appReady || !activeStore || !auth.current) return;
  const product = productUuidByLegacy[item];
  if (!product) return;
  try {
    const drafts = scopedDrafts().filter(row => row.product === product && row.field === field);
    const version = Math.max(countVersions.get(product)?.[field] ?? 0,
      ...drafts.map(row => row.version + 1));
    const row = { account: auth.current.user.id, store: activeStore.id, product,
      lease: countLease, id: crypto.randomUUID(), field, version, value };
    countOutbox.append(row);
    applyDraft(row);
  } catch {
    alert('Count was not changed. Browser storage is unavailable.');
    return;
  }
  setSyncState('saving');
  clearTimeout(syncTimer);
  syncTimer = setTimeout(flushSyncCounts, 300);
  renderCountScreen();
}

function flushSyncCounts(allowConfirmation = false) {
  if (countFlight) {
    return countFlight.then(saved => saved ? flushSyncCounts(allowConfirmation) : undefined);
  }
  clearTimeout(syncTimer);
  syncTimer = null;
  const account = auth.current?.user.id;
  const store = activeStore?.id;
  if (!account || !store) return;
  const locks = globalThis.navigator?.locks;
  const sharedDraftUpdates = !globalThis.navigator || Boolean(locks);
  const drain = async () => {
    try {
      const blocked = new Set();
      for (let row of countOutbox.list(account, store)) {
        const fieldKey = row.product + ':' + row.field;
        if (blocked.has(fieldKey)) continue;
        if (auth.current?.user.id !== account || activeStore?.id !== store) return;
        if (!row.lease) {
          if (!sharedDraftUpdates) throw new Error('Browser cannot coordinate draft updates.');
          countLease ||= await sbRest('rpc/issue_count_lease', { method: 'POST', body: { p_store: store } });
          row = countOutbox.replace(row, { lease: countLease });
          if (!row) continue;
        }
        const body = { p_lease: row.lease, p_mutation: row.id, p_store: row.store,
          p_product: row.product, p_field: row.field, p_version: row.version, p_value: row.value };
        let result = await sbRest('rpc/save_inventory_count', { method: 'POST', body });
        if (result?.status === 'confirmation_required' && allowConfirmation &&
            confirm('This pending count is over 24 hours old. Apply the saved change?')) {
          result = await sbRest('rpc/save_inventory_count', {
            method: 'POST', body: { ...body, p_confirm_stale: result.challenge }
          });
        }
        if (result?.status !== 'saved') {
          if (allowConfirmation && sharedDraftUpdates && ['conflict', 'stale_expired'].includes(result?.status)) {
            await resolveBlockedCount(row, result.status);
          }
          blocked.add(fieldKey);
          continue;
        }
        countOutbox.remove(row);
        const versions = countVersions.get(row.product) || {};
        versions[row.field] = result.version;
        countVersions.set(row.product, versions);
      }
      setSyncState(scopedDrafts().length ? 'error' : 'saved');
      return true;
    } catch {
      setSyncState('error');
    }
  };
  countFlight = (locks ? locks.request('puffbuddy:count:drain:' + account + ':' + store, drain) : drain())
    .finally(() => { countFlight = null; });
  return countFlight;
}

async function resolveBlockedCount(row, status) {
  const rows = await sbRest('inventory_counts?select=' + row.field + ',' + row.field + '_version' +
    '&store_id=eq.' + encodeURIComponent(row.store) + '&product_id=eq.' + encodeURIComponent(row.product));
  if (auth.current?.user.id !== row.account || activeStore?.id !== row.store) return;
  const server = rows[0];
  const serverValue = server?.[row.field] ?? (row.field === 'checked' ? false : 0);
  const version = server?.[row.field + '_version'] ?? 0;
  const siblings = scopedDrafts().filter(item => item.product === row.product && item.field === row.field);
  if (!siblings.some(item => item.id === row.id)) return;
  const reason = status === 'conflict' ? 'The server count changed.' : 'The saved count lease expired.';
  const description = reason + ' Field: ' + row.field + '. Server: ' + serverValue + '.';
  const tied = new Set(siblings.map(item => item.version)).size < siblings.length;
  let chosen = siblings.at(-1);
  let replace = false;
  let discard = false;
  if (tied) {
    // Drafts at the same version can originate in separate tabs. Their IDs
    // distinguish the choices, but do not establish which was entered last.
    const choices = siblings.map((item, index) => (index + 1) + '. ' + item.value).join('\n');
    const selection = prompt(description + '\nMultiple local drafts share a version.\n' + choices +
      '\nEnter a number to choose a local value, or 0 to keep the server value. Cancel keeps all drafts.');
    const input = selection?.trim();
    if (!input || !/^\d+$/.test(input)) return;
    const index = Number(input);
    if (!Number.isSafeInteger(index) || index > siblings.length) return;
    if (index === 0) {
      discard = confirm('Keep the server value ' + serverValue + ' and discard all local drafts shown?');
    } else {
      chosen = siblings[index - 1];
      replace = confirm('Prepare a new save for ' + chosen.value +
        ' and discard the other local drafts shown? Tap Retry to send it.');
    }
  } else {
    const summary = description + ' Latest local draft: ' + chosen.value + '.';
    replace = confirm(summary + ' Prepare a new save for the local value? Tap Retry to send it.');
    if (!replace) discard = confirm(summary + ' Discard these local edits and keep the server value?');
  }
  if (replace) {
    const lease = await sbRest('rpc/issue_count_lease', { method: 'POST', body: { p_store: row.store } });
    if (auth.current?.user.id !== row.account || activeStore?.id !== row.store) return;
    // Keep the original stored until its replacement is durable.
    const replacement = countOutbox.replace(chosen, { lease, version, id: crypto.randomUUID() });
    if (!replacement) return;
    for (const item of siblings) if (item.id !== chosen.id) countOutbox.remove(item);
    applyDraft(replacement);
  } else if (discard) {
    for (const item of siblings) countOutbox.remove(item);
    const versions = countVersions.get(row.product) || {};
    versions[row.field] = version;
    countVersions.set(row.product, versions);
    applyDraft({ ...row, value: serverValue });
  }
  renderCountScreen();
}

function retrySyncCounts() {
  if (!hasPendingCounts()) return;
  setSyncState('saving');
  flushSyncCounts(true);
}

// --- Gate flow -------------------------------------------------------
function showAuthError(msg) {
  const el = document.getElementById('auth-error');
  if (el) { el.textContent = msg || ''; setVisible(el, Boolean(msg), 'block'); }
}
function showAuthStatus(msg) {
  const el = document.getElementById('auth-status');
  if (el) { el.textContent = msg || ''; setVisible(el, Boolean(msg), 'block'); }
}
function showLoadError(msg) {
  if (!auth.current) return;
  showAuthStatus('');
  const text = document.getElementById('auth-load-error-text');
  if (text) text.textContent = msg;
  setVisible(document.getElementById('auth-load-error'), true, 'block');
  setVisible(document.getElementById('auth-form'), false);
  setVisible(document.getElementById('store-picker'), false);
}
function enterApp() {
  auth.reconcile();
  if (!auth.current) return;
  appReady = true;
  document.body.classList.remove('pb-locked');
  document.getElementById('view-auth').classList.remove('active');
  switchTab(['count', 'wholesale', 'settings'].includes(state.activeTab) ? state.activeTab : 'count');
  renderSettings();
}
async function loadIntoStore(store) {
  activeStore = store;
  try { localStorage.setItem(STORE_KEY, store.id); } catch (e) {}
  showAuthStatus('Loading your store data…');
  try { await loadAppData(); }
  catch (e) { showLoadError('Could not load the catalog. ' + e.message); return; }
  showAuthStatus('');
  enterApp();
}
async function proceedAfterSignIn() {
  showAuthError('');
  showAuthStatus('Loading your store data…');
  try { userStores = await sbResolveStores(); }
  catch (e) { showLoadError('Could not load your stores. ' + e.message); return; }
  if (!userStores.length) {
    showLoadError('No store is assigned to this account yet. Ask for the account to be added to a store, then tap Retry.');
    return;
  }
  let chosen = null;
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved) chosen = userStores.find(s => s.id === saved) || null;
  } catch (e) {}
  if (!chosen && userStores.length === 1) chosen = userStores[0];
  if (!chosen) { showStorePicker(); return; }
  await loadIntoStore(chosen);
}
function showStorePicker() {
  showAuthStatus('');
  setVisible(document.getElementById('auth-form'), false);
  const list = document.getElementById('store-picker-list');
  if (list) {
    const btns = userStores.map((s) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'unknown-choice store-pick-btn';
      btn.dataset.action = 'pick-store';
      btn.dataset.storeId = s.id;
      btn.textContent = s.name;
      return btn;
    });
    list.replaceChildren(...btns);
  }
  setVisible(document.getElementById('store-picker'), true, 'block');
}
async function pickStore(storeId) {
  const s = userStores.find(x => x.id === storeId);
  if (!s) return;
  setVisible(document.getElementById('store-picker'), false);
  await loadIntoStore(s);
}
async function retryLoadData() {
  setVisible(document.getElementById('auth-load-error'), false);
  if (!auth.current) { location.reload(); return; }
  if (!userStores.length || !activeStore) {
    setVisible(document.getElementById('auth-form'), false);
    await proceedAfterSignIn();
    return;
  }
  showAuthStatus('Loading your store data…');
  try { await loadAppData(); }
  catch (e) { showLoadError('Could not load the catalog. ' + e.message); return; }
  showAuthStatus('');
  enterApp();
}
function submitSignIn(ev) {
  if (ev) ev.preventDefault();
  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-password').value;
  if (!email || !password) { showAuthError('Enter your email and password.'); return false; }
  showAuthError('');
  const btn = document.getElementById('auth-submit');
  if (btn) { btn.disabled = true; btn.textContent = 'Signing in…'; }
  auth.signIn(email, password)
    .then(() => {
      document.getElementById('auth-password').value = '';
      setVisible(document.getElementById('auth-form'), false);
      return proceedAfterSignIn();
    })
    .catch(err => { showAuthError(err.message || 'Sign-in failed — check the email and password.'); })
    .finally(() => { const b = document.getElementById('auth-submit'); if (b) { b.disabled = false; b.textContent = 'Sign in'; } });
  return false;
}
function renderSettings() {
  const storeEl = document.getElementById('settings-store-name');
  if (storeEl) storeEl.textContent = activeStore ? activeStore.name : '—';
  const emailEl = document.getElementById('settings-user-email');
  if (emailEl) emailEl.textContent = (auth.current && auth.current.user && auth.current.user.email) || '—';
  const switchWrap = document.getElementById('settings-store-switch');
  const list = document.getElementById('settings-store-list');
  if (switchWrap && list) {
    if (userStores.length > 1) {
      setVisible(switchWrap, true, 'default');
      const btns = userStores.map((s) => {
        const isCurrent = Boolean(activeStore && s.id === activeStore.id);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'unknown-choice store-pick-btn';
        btn.disabled = isCurrent;
        btn.dataset.action = 'switch-store';
        btn.dataset.storeId = s.id;
        btn.textContent = isCurrent ? `${s.name} · current` : s.name;
        return btn;
      });
      list.replaceChildren(...btns);
    } else {
      setVisible(switchWrap, false);
    }
  }
  const posEl = document.getElementById('settings-pos-check');
  if (posEl) posEl.textContent = 'Disabled in this build';
}
let switchingStore = false;
async function switchStore(storeId) {
  const target = userStores.find(store => store.id === storeId);
  if (!appReady || switchingStore || !target || target.id === activeStore?.id) return;
  if (hasPendingCounts()) {
    alert('Save pending inventory counts before switching stores.');
    return;
  }
  switchingStore = true;
  try {
    await loadAppData(target, { switching: true });
    renderSettings();
    renderCountScreen();
  } catch (error) {
    if (auth.current) alert('Could not load that store. ' + error.message);
  } finally {
    switchingStore = false;
    if (activeStore?.id === target.id && state.activeTab === 'wholesale') renderWholesaleTable();
  }
}
async function bootApp() {
  loadState();
  if (!auth.current) return;
  // Resolve membership over the network before showing any cached UI.
  setVisible(document.getElementById('auth-form'), false);
  await proceedAfterSignIn();
}

// =========================================================
// 1. SUPPLIER IDS — the catalog itself is built from Supabase at sign-in (section 0).
// =========================================================
const SUPPLIERS = [
  { id: 'aws', name: 'AWS' },
  { id: 'xpress', name: 'Xpress' },
  { id: 'fs', name: 'FS' },
  { id: 'ludicrous', name: 'Ludicrous' },
];

// The catalog is built from the Supabase products table at sign-in
// (section 0, buildCatalogFromDb), keyed by legacy_catalog_id. The
// embedded copy that used to live here was removed in Round 3 — the
// database is the source of truth now, and a failed load shows an
// error with Retry instead of falling back to stale data.
let CATALOG = [];

// =========================================================
// 1b. PENDING PRODUCTS + LEARNED CODES (Round 3, Stage B)
// =========================================================
// Everything in this section lives in Supabase now. Products with
// approval_state = 'pending' wait in pendingDbProducts (section 0)
// until Reddy approves them in Review. A learned code is a
// barcode_assignments row: 'pending' until approved (approval is
// what writes products.barcode), 'rejected' for codes he said are
// not needed — so no device ever re-prompts for them. The local
// scanned pending/approved lists, learn-map and ignored-map that
// used to live here retired in Stage B.
function slugify(s) {
  return String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
}
function findPendingByCode(rawCode) {
  const target = normalizeCode(rawCode);
  if (!target) return null;
  const a = pendingAssignmentForCode(target);
  if (a) { const p = pendingDbProducts.find(r => r.uuid === a.product_id); if (p) return p; }
  return pendingDbProducts.find(r => r.code && normalizeCode(r.code) === target) || null;
}

// =========================================================
// 1c. PRODUCT EDITS (Round 3, Stage B)
// =========================================================
// Edits write straight to the products row (see saveEditSheet) —
// the local catalog overlay that used to live here retired.

// =========================================================
// 2. PERSISTENT STATE (LOCALSTORAGE)
// =========================================================
const STORAGE_KEY = 'puffbuddy_unified_scanner_v2';
const PREFERENCES_KEY = STORAGE_KEY + ':preferences';
const wholesaleSelections = createWholesaleBasket({
  storage: { getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value) },
  legacyKey: STORAGE_KEY, locks: navigator.locks, revision: () => crypto.randomUUID()
});
let state = {
  activeTab: 'count',
  selectedBrandId: 'lost-mary',
  countPath: { category: null, brandId: null, seriesId: null },
  lowStockOnly: false,
  expandedItemId: null,
  scannedItemId: null,
  selectedSupplierId: null,
  activeCell: null,
  collapsedSeries: {},
  collapseAll: false,
  counts: {} // itemId -> { hand, order, checked }
};

function loadState() {
  let raw;
  try { raw = localStorage.getItem(PREFERENCES_KEY) ?? localStorage.getItem(STORAGE_KEY); } catch { raw = null; }
  if (raw) {
    try {
      const { wsOrders, wholesaleBaskets, ...preferences } = JSON.parse(raw);
      state = { ...state, ...preferences };
      // Counts are never read back from local storage: the
      // database is the source of truth and section 0 hydrates
      // state.counts from inventory_counts at load.
      state.counts = {};
      return;
    } catch (e) {}
  }
  state.counts = {}; // counts hydrate from Supabase (section 0)
}

function saveState() {
  // Only UI state persists locally. Counts live in Supabase
  // (section 0) and are never written here.
  try { localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ ...state, counts: {} })); } catch { /* storage is optional */ }
}

function clearLocalPreferences() {
  if (hasPendingCounts()) {
    alert('Save pending inventory counts before clearing display preferences.');
    return;
  }
  if (!confirm('Clear local display preferences? Inventory counts and Wholesale drafts will be kept.')) return;
  Object.assign(state, {
    selectedBrandId: 'lost-mary',
    countPath: { category: null, brandId: null, seriesId: null },
    lowStockOnly: false,
    expandedItemId: null,
    selectedSupplierId: null,
    activeCell: null,
    collapsedSeries: {},
    collapseAll: false
  });
  saveState();
}

// =========================================================
// 4. BARCODE / USB HID / CAMERA SCANNER & VARIANCE CARD
// =========================================================
let scanBuffer = '';
let zxingTimer = null; // ZXing decode loop timer
let scanLoopRunning = false; // true only while a decode loop is actually running
let scanHealthTimer = null; // camera health-check timer after start
let zxingBusy = false; // true while a ZXing decode attempt is in flight
let zxingTickCount = 0; // ZXing attempts since the loop started
let zxingMultiReader = null; // low-level reader for cropped-frame decode
let zxingHints = null; // hints map, passed to one-shot decode() per attempt
// Deskew angles, tried one per tick in rotation: a tilted barcode is
// deskewed when the angle is within ~10 degrees of its tilt (verified
// statically: a 30-degree tilt decodes at deskew 20-40 degrees).
const scanDeskewAngles = [15, -15, 30, -30, 45, -45, 90, -90];
let scanDeskewIndex = 0;
let scanCropCanvas = null; // reusable canvas for the crop decode
let scanDeskewCanvas = null; // reusable canvas for deskewed-crop decode
let scanFullCanvas = null; // reusable canvas for the full-frame fallback
let lastKeyTime = 0;
let cameraStream = null;
let scanRafId = null;

function normalizeCode(val) {
  return String(val || '').trim().replace(/\s+/g, '').replace(/^0+/, '').replace(/[A-Z]/g, letter => letter.toLowerCase());
}

function findCatalogItemById(itemId) {
  for (const b of CATALOG) {
    for (const s of b.series) {
      const found = s.items.find(it => it.id === itemId);
      if (found) return { brand: b, series: s, item: found };
    }
  }
  return null;
}

function findCatalogItemByCode(rawCode) {
  const target = normalizeCode(rawCode);
  if (!target) return null;
  const all = [];
  CATALOG.forEach(b => b.series.forEach(s => s.items.forEach(it => all.push({ brand: b, series: s, item: it }))));
  // A product's own approved barcode matches first (products.barcode
  // is written only when an assignment is approved — section 0).
  const direct = all.find(x => x.item.barcode && normalizeCode(x.item.barcode) === target);
  if (direct) return direct;
  // An approved assignment is a learned code too: a product can
  // carry more than one (e.g. a UPC and an EAN printing), and the
  // single displayed code (products.barcode) must not hide the rest.
  const asgHit = dbAssignments.find(a => a.state === 'approved' && normalizeCode(a.barcode) === target);
  if (asgHit) {
    const key = legacyByProductUuid[asgHit.product_id];
    const hit = key != null ? all.find(x => String(x.item.id) === String(key)) : null;
    if (hit) return hit;
  }
  // Typing a flavour name (or a code) still finds it — indexed search
  // across brand, series, flavour, SKU, id, and learned codes.
  const hits = searchCatalogItems(rawCode, 1);
  return hits.length ? hits[0] : null;
}

// --- Indexed product search ------------------------------------------
// Every product search on this page (scan input, assign/learn picker,
// Wholesale table) runs through here. Matches across brand, series,
// flavour name, SKU, barcode, item id, and learned codes — not just the
// flavour name. The query is tokenized (split on spaces; ALL tokens
// must match, each token may match a different field); exact matches
// rank above prefix matches, prefix above substring. Results carry the
// Brand . Series sublabel so duplicate flavour names (Cool Mint x9)
// stay distinguishable.
function searchCatalogItems(query, limit) {
  const tokens = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const all = [];
  CATALOG.forEach(b => b.series.forEach(s => s.items.forEach(it => all.push({ brand: b, series: s, item: it }))));
  const max = (typeof limit === 'number' && limit > 0) ? limit : 8;
  if (!tokens.length) return all.slice(0, max);
  const scored = [];
  for (const x of all) {
    const learnedCode = assignmentCodeByProduct[productUuidByLegacy[x.item.id]] || '';
    const fields = [
      x.item.name.toLowerCase(),
      x.brand.brandName.toLowerCase(),
      x.series.seriesName.toLowerCase(),
      String(x.item.sku || '').toLowerCase(),
      String(x.item.barcode || '').toLowerCase(),
      String(x.item.id || '').toLowerCase(),
      learnedCode
    ].filter(Boolean);
    let score = 0, ok = true;
    for (const rawTok of tokens) {
      const ntok = normalizeCode(rawTok);
      let best = 0;
      for (const f of fields) {
        if (f === rawTok || (ntok && f === ntok)) best = Math.max(best, 3);
        else if (f.startsWith(rawTok) || (ntok && f.startsWith(ntok))) best = Math.max(best, 2);
        else if (f.includes(rawTok) || (ntok && f.includes(ntok))) best = Math.max(best, 1);
      }
      if (!best) { ok = false; break; }
      score += best;
    }
    if (ok) scored.push({ brand: x.brand, series: x.series, item: x.item, _score: score });
  }
  scored.sort((a, b) => b._score - a._score);
  return scored.slice(0, max);
}

// Learned codes are barcode_assignments rows in Supabase (section
// 0): a code is a proposal until Reddy approves it in Review, and
// approval is what writes products.barcode. Codes he said are not
// needed are 'rejected' rows (rejectedCodes in section 0), so no
// device ever re-prompts for them. The on-device learn-map and
// ignored-map that used to live here retired in Stage B.
let pendingLearnCode = null;
// Raw code as scanned, per item id — so the tile shows the code
// exactly as it came off the product (e.g. a leading zero), not the
// normalized key. In-memory only; the product's barcode or its
// assignment is the fallback.
let scannedCodeByItem = {};

// Scan activity: every lifecycle event is an activity_log row in
// transactional catalog RPCs — when, what, who (the
// signed-in user) and what changed, carried in the row's detail.
// The list below renders the latest rows from the database, so
// every device sees the same history. The local activity store
// that used to live here retired in Stage B.
const ACTIVITY_VERBS = { added: 'Added', assigned: 'Assigned', ignored: 'Ignored', renamed: 'Renamed', edited: 'Edited', approved: 'Approved', removed: 'Removed', rejected: 'Rejected', archived: 'Archived', restored: 'Restored', code: 'Added code', 'code-removed': 'Removed code' };
let activityLogOpen = false;
function toggleActivityLog() {
  activityLogOpen = !activityLogOpen;
  renderActivityLog();
}
function renderActivityLog() {
  const wrap = document.getElementById('activity-log');
  if (!wrap) return;
  if (!dbActivity.length) { setVisible(wrap, false); return; }
  setVisible(wrap, true, 'block');
  document.getElementById('activity-count').textContent = `(${dbActivity.length})`;
  document.getElementById('activity-chevron').textContent = activityLogOpen ? '▾' : '›';
  const list = document.getElementById('activity-list');
  setVisible(list, activityLogOpen, 'block');
  if (!activityLogOpen) { list.replaceChildren(); return; }
  const fmt = (at) => new Date(at).toLocaleString([], { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const rows = dbActivity.slice(0, 10).map((e) => {
    const d = e.detail || {};
    const div = document.createElement('div');
    div.className = 'activity-row';
    const verb = ACTIVITY_VERBS[e.action] || e.action;
    const codePart = d.code ? ` · Code ${d.code}` : '';
    const detailPart = d.detail ? ` — ${d.detail}` : '';
    div.textContent = `${fmt(e.created_at)} · ${verb} “${d.name || ''}”${codePart} · ${e.actor || ''}${detailPart}`;
    return div;
  });
  list.replaceChildren(...rows);
}

// --- Scan confirmation: beep + green flash + vibration (where supported).
// Fires on every successful DECODE (known and unknown codes alike) — the
// trigger is the decode, not a catalog match. iOS Safari has no Vibration
// API, so on Reddy's iPhone the confirmation is beep + flash only.
let scanAudioCtx = null;
let scanDecoded = false;
let scanHintTimer = null;
function ensureScanAudio() {
  try {
    if (!scanAudioCtx) scanAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (scanAudioCtx.state === 'suspended') scanAudioCtx.resume();
  } catch (e) { scanAudioCtx = null; }
}
function playScanBeep() {
  try {
    if (!scanAudioCtx) return false;
    if (scanAudioCtx.state === 'suspended') scanAudioCtx.resume();
    const t = scanAudioCtx.currentTime;
    const osc = scanAudioCtx.createOscillator();
    const gain = scanAudioCtx.createGain();
    osc.type = 'sine'; osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.2, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    osc.connect(gain); gain.connect(scanAudioCtx.destination);
    osc.start(t); osc.stop(t + 0.15);
    window.__scanBeepCount = (window.__scanBeepCount || 0) + 1;
    return true;
  } catch (e) { return false; }
}
function clearScanHint() {
  if (scanHintTimer) { clearTimeout(scanHintTimer); scanHintTimer = null; }
  setVisible(document.getElementById('scan-hint'), false);
}
function scanFeedback(code) {
  scanDecoded = true;
  clearScanHint();
  playScanBeep();
  try {
    if (navigator.vibrate) { navigator.vibrate(100); window.__scanVibrateAttempted = true; }
    else { window.__scanVibrateAttempted = false; }
  } catch (e) { window.__scanVibrateAttempted = false; }
  setScanStatus(`Scanned: ${code}`, 'var(--green-text)');
  const videoEl = document.getElementById('scan-video');
  if (videoEl && videoEl.classList.contains('is-shown')) {
    videoEl.classList.add('scanned');
    setTimeout(() => videoEl.classList.remove('scanned'), 600);
  }
}

// Idle status is short — "Ready to scan" — with the longer explanation
// behind the info button next to it. Live states (Scanning…, Scanned:…,
// errors) replace the line and hide the info button; see setScanStatus.
const SCAN_READY_TEXT = 'Ready to scan';
function setScanStatus(text, color) {
  // Any newer status supersedes a pending transient revert.
  transientStatusToken++;
  const statusEl = document.getElementById('scan-status');
  if (statusEl) {
    statusEl.textContent = text;
    statusEl.classList.remove('scan-status-ok', 'scan-status-err');
    if (color === 'var(--green-text)') statusEl.classList.add('scan-status-ok');
    else if (color === 'var(--red-text)') statusEl.classList.add('scan-status-err');
  }
  const infoBtn = document.getElementById('scan-status-info-btn');
  setVisible(infoBtn, text === SCAN_READY_TEXT, 'default');
  if (text !== SCAN_READY_TEXT) {
    const infoText = document.getElementById('scan-status-info-text');
    if (infoText) infoText.classList.remove('open');
  }
}
// Brief confirmation that returns to "Ready to scan" on its own
// (save / ignore). A newer status supersedes it — the token guard
// means the timer never wipes a status that came after it.
let transientStatusToken = 0;
function showTransientStatus(text, color, ms) {
  setScanStatus(text, color);
  const token = transientStatusToken;
  setTimeout(() => { if (token === transientStatusToken) setScanStatus(SCAN_READY_TEXT); }, ms || 2500);
}
// Info buttons: tap to show/hide the hint text behind them. Delegated,
// so it also covers buttons rendered later.
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-info-target]');
  if (!btn) return;
  const target = document.getElementById(btn.getAttribute('data-info-target'));
  if (target) target.classList.toggle('open');
});
// Reset the scan field after a scan task completes (save / approve /
// assign / cancel) so the next scan starts with an empty field and no
// stale "Scanned: ..." status. The landing (landOnScannedProduct) is
// the confirmation the user sees instead of the status line.
function resetScanField() {
  const inputEl = document.getElementById('barcode-input');
  if (inputEl) inputEl.value = '';
  setScanStatus(SCAN_READY_TEXT);
}

// iOS keyboard: when the keyboard opens, the field being typed in can
// end up underneath it (Reddy couldn't see what he typed in the Review
// rename and the edit sheet). The previous fix centered the field in the
// *visual* viewport — but the fixed docked summary bar + bottom nav ride
// up and cover the bottom ~118px of that viewport, so a field behind the
// summary bar passed the "already visible" check and was never scrolled
// (his 21:07 screenshot: the rename row cut off behind the docked
// "3 flavours to order" bar). The usable region is now the visual
// viewport MINUS the docked bars, measured live from their rects.
function dockedBarsTop() {
  let top = Infinity;
  document.querySelectorAll('.docked-summary-bar, .bottom-nav').forEach(el => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    const r = el.getBoundingClientRect();
    if (r.height > 0 && r.top < top) top = r.top;
  });
  return top;
}
function usableViewportTop() {
  const vv = window.visualViewport;
  return vv ? (vv.offsetTop || 0) : 0;
}
function usableViewportBottom() {
  const vv = window.visualViewport;
  const vvBottom = vv ? ((vv.offsetTop || 0) + vv.height) : window.innerHeight;
  return Math.min(vvBottom, dockedBarsTop());
}
// The sticky header problem: fields inside .app-header (rename input,
// learn search, scan toolbar) live in a `position: sticky` header.
// Once the page has scrolled, the header sticks and window.scrollBy()
// cannot move those fields at all — the repeated re-centers just scroll
// the page underneath them (proven in the harness: scrollY 0→867, the
// field frozen at 384–409). If a header field is still out of the
// usable region after the window scroll, shift the header itself up by
// the residual amount; the shift clears when no header field is
// focused. There are two .app-header elements (Count / Wholesale), so
// the shift always targets the header that holds the focused field.
let shiftedHeader = null;
let headerShift = 0;
function applyHeaderShift(headerEl, px) {
  if (shiftedHeader && shiftedHeader !== headerEl) setHeaderShiftClass(shiftedHeader, 0);
  shiftedHeader = headerEl;
  const rawPx = Math.max(0, Math.round(px));
  headerShift = rawPx > 0 ? Math.min(1600, Math.ceil(rawPx / 16) * 16) : 0;
  if (headerEl) setHeaderShiftClass(headerEl, headerShift);
  if (!headerShift) shiftedHeader = null;
}
function clearHeaderShift() {
  if (shiftedHeader) setHeaderShiftClass(shiftedHeader, 0);
  shiftedHeader = null;
  headerShift = 0;
}
function ensureFieldVisible(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return;
  const usableTop = usableViewportTop();
  const usableBottom = usableViewportBottom();
  const MARGIN = 8;
  const headerEl = el.closest('.app-header');
  let rect = el.getBoundingClientRect();
  if (rect.top >= usableTop + MARGIN && rect.bottom <= usableBottom - MARGIN) {
    if (headerEl && headerShift > 0) {
      const unTop = rect.top + headerShift;
      const unBottom = rect.bottom + headerShift;
      if (unTop >= usableTop + MARGIN && unBottom <= usableBottom - MARGIN) {
        applyHeaderShift(headerEl, 0);
      }
    }
    return;
  }
  // Center the field in the usable region (above the docked bars).
  // Instant scroll: smooth scrolls race the keyboard animation and the
  // repeated re-centers below.
  const targetCenter = usableTop + (usableBottom - usableTop) / 2;
  const delta = (rect.top + rect.height / 2) - targetCenter;
  window.scrollBy({ top: delta, behavior: 'auto' });
  // Stuck sticky header: the window scroll cannot move a field inside
  // it. Re-measure; if it is still out of the usable region, shift the
  // header itself up by the residual amount (or back down if a previous
  // shift pushed it too high).
  if (headerEl) {
    rect = el.getBoundingClientRect();
    const unTop = rect.top + headerShift;
    const unBottom = rect.bottom + headerShift;
    let shift = headerShift;
    if (unBottom > usableBottom - MARGIN) {
      shift = unBottom - (usableBottom - MARGIN);
    } else if (rect.top < usableTop + MARGIN || unTop >= usableTop + MARGIN) {
      shift = 0;
    }
    if (shift !== headerShift) applyHeaderShift(headerEl, shift);
  }
}
// Scroll any element (row / tile / sheet) into the usable region above
// the docked bars — same math as ensureFieldVisible, for the landing
// scrolls (which used to center in the layout viewport and could park
// a row behind the keyboard / docked bars).
function scrollIntoUsableView(el, behavior) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return;
  const usableTop = usableViewportTop();
  const usableBottom = usableViewportBottom();
  const MARGIN = 8;
  const rect = el.getBoundingClientRect();
  if (rect.top >= usableTop + MARGIN && rect.bottom <= usableBottom - MARGIN) return;
  const targetCenter = usableTop + (usableBottom - usableTop) / 2;
  const delta = (rect.top + rect.height / 2) - targetCenter;
  window.scrollBy({ top: delta, behavior: behavior || 'auto' });
}
function fieldNeedsKeyboardHelp(el) {
  if (!el) return false;
  const tag = el.tagName;
  if (tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'TEXTAREA') return false;
  if (el.type === 'checkbox' || el.type === 'radio' || el.type === 'file' || el.type === 'button') return false;
  return !!el.closest('#edit-sheet, #pending-list, #learn-picker, .scan-toolbar, #scan-result-wrap, #view-new-product');
}
document.addEventListener('focusin', (e) => {
  const el = e.target;
  if (!fieldNeedsKeyboardHelp(el)) return;
  ensureFieldVisible(el);
  // The keyboard animates in over ~300 ms on iOS (slower on first
  // open); re-center after it lands, and once more after that.
  setTimeout(() => ensureFieldVisible(el), 350);
  setTimeout(() => ensureFieldVisible(el), 750);
});
if (window.visualViewport) {
  const onVisualViewportChange = () => {
    const el = document.activeElement;
    if (fieldNeedsKeyboardHelp(el)) ensureFieldVisible(el);
  };
  window.visualViewport.addEventListener('resize', onVisualViewportChange);
  window.visualViewport.addEventListener('scroll', onVisualViewportChange);
}
window.addEventListener('resize', () => {
  const el = document.activeElement;
  if (fieldNeedsKeyboardHelp(el)) ensureFieldVisible(el);
});
document.addEventListener('focusout', () => {
  // The header shift (if any) goes away once no header field is
  // focused. Defer a tick: focusout fires before the next field's
  // focusin, so check the element that actually ends up focused.
  setTimeout(() => {
    const el = document.activeElement;
    if (!el || !fieldNeedsKeyboardHelp(el) || !el.closest('.app-header')) clearHeaderShift();
  }, 0);
});

// A product whose own approved barcode is this code, or null. The
// search fallback in findCatalogItemByCode also matches proposed
// (pending) codes — those must NOT land on a tile, so the scan flow
// checks this first.
function findItemByBarcode(rawCode) {
  const target = normalizeCode(rawCode);
  if (!target) return null;
  for (const b of CATALOG) for (const s of b.series) {
    const hit = s.items.find(it => it.barcode && normalizeCode(it.barcode) === target);
    if (hit) return { brand: b, series: s, item: hit };
  }
  return null;
}

function handleBarcodeScan(rawCode, fromCamera) {
  const cleaned = String(rawCode || '').trim();
  const statusEl = document.getElementById('scan-status');
  if (!cleaned) return;
  if (!appReady) return; // sign-in gate: no data loaded, no scan actions

  // A code with a pending assignment is still a proposal: unless it
  // is another product's confirmed barcode today, a scan lands on
  // the Review row where the decision waits — never on a tile.
  const paHit = pendingAssignmentForCode(normalizeCode(cleaned));
  if (paHit && !findItemByBarcode(cleaned)) {
    hideLearnPicker();
    setScanStatus(`Scanned: ${cleaned} — awaiting catalog approval`, 'var(--green-text)');
    const pProd = pendingDbProducts.find(p => p.uuid === paHit.product_id);
    openPendingReview(pProd ? pProd.id : 'asg-' + paHit.id);
    return;
  }

  const match = findCatalogItemByCode(cleaned);
  // Manual / HID scans beep too — but only for code-like input (digits).
  // Typed flavour names don't beep. Camera scans already beeped in the
  // decode loop, so fromCamera skips it here (no double beep).
  const viaLearn = !!pendingAssignmentForCode(normalizeCode(cleaned)) || rejectedCodes.has(normalizeCode(cleaned));
  if (!fromCamera && /^[0-9][0-9\- ]*$/.test(cleaned) && (viaLearn || !match)) scanFeedback(cleaned);

  if (match) {
    hideLearnPicker();
    // Only treat the typed/scanned text as the tile's barcode when it
    // actually matched an approved barcode on this item. A partial code
    // (e.g. last 5 digits "68733") or a typed flavour name must fall
    // back to codeForItem(item) to display the full barcode.
    const target = normalizeCode(cleaned);
    const exactBarcodeMatch = !!(
      target && (
        (match.item.barcode && normalizeCode(match.item.barcode) === target) ||
        dbAssignments.some(a =>
          a.state === 'approved' &&
          String(legacyByProductUuid[a.product_id]) === String(match.item.id) &&
          normalizeCode(a.barcode) === target
        )
      )
    );
    if (exactBarcodeMatch) scannedCodeByItem[match.item.id] = cleaned;
    else delete scannedCodeByItem[match.item.id];
    setScanStatus(`Matched: ${match.brand.brandName} · ${match.item.name}`, 'var(--green-text)');

    state.selectedBrandId = match.brand.brandId;
    drillPathToItem(match.item.id);
    state.scannedItemId = match.item.id;
    state.expandedItemId = match.item.id;
    saveState();
    renderCountScreen();
    const tileWrap = document.getElementById('scan-result-wrap');
    if (tileWrap) scrollIntoUsableView(tileWrap, 'smooth');
    return;
  }

  // Code learned to a product that is still awaiting approval: open Review.
  const pending = findPendingByCode(cleaned);
  if (pending) {
    hideLearnPicker();
    setScanStatus(`Scanned: ${cleaned} — awaiting catalog approval`, 'var(--green-text)');
    openPendingReview(pending.id);
    return;
  }

  // Code Reddy already said is not needed: never re-prompt for it.
  if (rejectedCodes.has(normalizeCode(cleaned))) {
    hideLearnPicker();
    const inputEl = document.getElementById('barcode-input');
    if (inputEl) inputEl.value = '';
    showTransientStatus(`Ignored: ${cleaned} — not needed`, '');
    return;
  }

  pendingLearnCode = cleaned;
  setScanStatus(`Scanned: ${cleaned} — not in catalog`, 'var(--red-text)');
  showUnknownSheet(cleaned);
}

function showUnknownSheet(code) {
  if (!code) return;
  pendingLearnCode = code;
  document.getElementById('learn-picker-title').textContent = `Barcode ${code} not found`;
  document.getElementById('learn-picker-sub').textContent = 'This code isn’t in your catalog yet.';
  setVisible(document.getElementById('unknown-choices'), true, 'flex');
  setVisible(document.getElementById('learn-assign-wrap'), false);
  setVisible(document.getElementById('learn-picker'), true, 'block');
}

function showAssignView() {
  setVisible(document.getElementById('unknown-choices'), false);
  setVisible(document.getElementById('learn-assign-wrap'), true, 'block');
  document.getElementById('learn-search').value = '';
  renderLearnResults('');
  document.getElementById('learn-search').focus();
}

// New entry: the full-page form (not the old two-step confirm). The
// record is created only when he saves — Cancel discards the draft
// and nothing is saved or logged.
function openNewEntryFromSheet() {
  const code = pendingLearnCode;
  if (!code) return;
  hideLearnPicker();
  newProductDraft = { code };
  editTargetId = null;
  editPhotoDataUrl = null;
  editPhotoRemoved = false;
  document.getElementById('np-title').textContent = 'New product';
  document.getElementById('edit-barcode-line').textContent = 'Barcode ' + code + ' · read-only';
  setVisible(document.getElementById('edit-barcode-line'), true, 'default');
  setVisible(document.getElementById('edit-code-section'), false);
  stopEditorScan();
  codeConflictApproved = false;
  hideCodeConflict();
  document.getElementById('edit-name').value = 'Scanned product ' + code;
  document.getElementById('edit-brand').value = 'scanned';
  document.getElementById('edit-brand-custom').value = '';
  syncEditBrandCustom();
  document.getElementById('edit-series').value = '';
  document.getElementById('edit-price').value = '';
  renderEditPhotoPreview();
  setVisible(document.getElementById('edit-photo-error'), false);
  showNpSaveError('');
  refreshEditSeriesSuggestions();
  showNewProductPage();
}

// Ignore: record the code as a rejected assignment so a rescan
// never re-prompts for it — on any device, not just this one.
async function ignoreScannedCode() {
  const code = pendingLearnCode;
  if (!code) return;
  try {
    const row = await sbInsertAssignment({ barcode: code, product_id: null, state: 'rejected', source: 'scan' });
    dbAssignments.push(row);
    rebuildAssignmentIndexes();

  } catch (e) {
    setScanStatus('Could not save that — check the connection and try again.', 'var(--red-text)');
    return;
  }
  hideLearnPicker();
  const inputEl = document.getElementById('barcode-input');
  if (inputEl) inputEl.value = '';
  showTransientStatus('Ignored — not needed', '');
}

function showLearnPicker(code) {
  showUnknownSheet(code);
}

function hideLearnPicker() {
  pendingLearnCode = null;
  setVisible(document.getElementById('learn-picker'), false);
  setVisible(document.getElementById('unknown-choices'), false);
  setVisible(document.getElementById('learn-assign-wrap'), false);
}

// --- Review: scanned-new products awaiting approval (pendingApproval).
// They are NOT in CATALOG, so they can't be counted or ordered and never
// appear in Wholesale. Approve moves one into CATALOG (Scanned products /
// Unassigned, no price/photo); Remove drops it and un-learns its code.
let pendingHighlightId = null;
let pendingHighlightTimer = null;
// The approval list hides behind a small chip ("N awaiting approval")
// instead of sitting open on the scan screen. Tapping the chip opens
// it; tapping the chip again, the ×, or anywhere outside closes it.
let pendingListOpen = false;
function togglePendingList() {
  if (!catalogAdmin) return;
  pendingListOpen = !pendingListOpen;
  renderPendingReview();
}
function closePendingList() {
  pendingListOpen = false;
  renderPendingReview();
}
document.addEventListener('click', (e) => {
  if (!pendingListOpen) return;
  if (e.target.closest('#pending-review') || e.target.closest('#pending-chip')) return;
  closePendingList();
});
function pendingMetaText(r) {
  const bits = [];
  if (r.brandId && r.brandId !== 'scanned') bits.push(brandDisplayName(r.brandId));
  if (r.seriesName && r.seriesName !== 'Unassigned') bits.push(r.seriesName);
  if (typeof r.price === 'number' && r.price > 0) bits.push('Price: $' + r.price.toFixed(2) + ' / box');
  return bits.length ? ' · ' + bits.join(' · ') : '';
}
function renderPendingReview() {
  const wrap = document.getElementById('pending-review');
  if (!wrap) return;
  const list = document.getElementById('pending-list');
  const chip = document.getElementById('pending-chip');
  if (!catalogAdmin) {
    pendingListOpen = false;
    setVisible(wrap, false);
    setVisible(chip, false);
    list.replaceChildren();
    document.getElementById('set-aside-list')?.replaceChildren();
    return;
  }
  const asgRows = reviewAssignments();
  const totalPending = pendingDbProducts.length + asgRows.length;
  const asideRows = setAsideRows();
  if (!totalPending && !asideRows.length) {
    pendingListOpen = false;
    setVisible(wrap, false);
    setVisible(chip, false);
    list.replaceChildren();
    const saList = document.getElementById('set-aside-list');
    if (saList) saList.replaceChildren();
    return;
  }
  if (chip) {
    setVisible(chip, true, 'default');
    // The chip count is pending-only: set-aside items never
    // inflate it. With nothing pending, the chip is still the
    // only way into the panel, so it names the set-aside list.
    chip.textContent = totalPending
      ? (totalPending === 1 ? '1 awaiting approval' : totalPending + ' awaiting approval')
      : (asideRows.length === 1 ? '1 set aside' : asideRows.length + ' set aside');
  }
  // The list stays hidden behind the chip until he taps it — the big
  // yellow box no longer sits open on the scan screen.
  setVisible(wrap, pendingListOpen, 'block');
  if (!pendingListOpen) return;
  document.getElementById('pending-count').textContent = `(${totalPending})`;

  const pendingNodes = pendingDbProducts.map((r) => {
    const row = document.createElement('div');
    row.className = `pending-row${pendingHighlightId === r.id ? ' flash' : ''}`;
    row.id = `pending-row-${r.id}`;
    row.appendChild(buildThumbElement(r.img));

    const main = document.createElement('div');
    main.className = 'pending-main';
    const inp = document.createElement('input');
    inp.className = 'pending-name-input';
    inp.type = 'text';
    inp.value = r.name || '';
    inp.dataset.action = 'rename-pending';
    inp.dataset.id = r.id;
    const meta = document.createElement('div');
    meta.className = 'pending-code';
    meta.textContent = `${r.code ? 'Barcode ' + r.code + ' · ' : ''}Scanned ${new Date(r.createdAt).toLocaleDateString()}${pendingMetaText(r)}`;
    main.append(inp, meta);

    const actions = document.createElement('div');
    actions.className = 'pending-actions';
    for (const [cls, act, label] of [
      ['btn-mini-outline', 'edit-pending', 'Edit'],
      ['btn-mini-blue', 'approve-pending', 'Approve'],
      ['btn-mini-outline', 'remove-pending', 'Remove'],
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.dataset.action = act;
      b.dataset.id = r.id;
      b.textContent = label;
      actions.appendChild(b);
    }

    row.append(main, actions);
    return row;
  });

  // Pending code assignments for products that are already approved
  // ride the same list: approving one writes the product's barcode
  // (completing a move off another product first, if it carries the
  // code today); Remove rejects the proposal. A pending product's
  // own assignments are decided with the product, not listed here.
  const asgNodes = asgRows.map((a) => {
    const owner = findCodeOwner(normalizeCode(a.barcode), a.product_id);
    const target = pendingDbProducts.find(p => p.uuid === a.product_id) || null;
    const key = legacyByProductUuid[a.product_id];
    const found = key ? findCatalogItemById(key) : null;
    const img = target ? target.img : (found ? found.item.img : '');

    const row = document.createElement('div');
    row.className = `pending-row${pendingHighlightId === 'asg-' + a.id ? ' flash' : ''}`;
    row.id = `pending-row-asg-${a.id}`;
    row.appendChild(buildThumbElement(img));

    const main = document.createElement('div');
    main.className = 'pending-main';
    const nameEl = document.createElement('div');
    nameEl.className = 'pending-name-static';
    nameEl.textContent = productNameForUuid(a.product_id);
    const codeEl = document.createElement('div');
    codeEl.className = 'pending-code';
    codeEl.textContent = `Barcode ${a.barcode} · Link this code to this product${owner ? ' · On “' + owner.name + '” now' : ''}`;
    main.append(nameEl, codeEl);

    const actions = document.createElement('div');
    actions.className = 'pending-actions';
    for (const [cls, act, label] of [
      ['btn-mini-blue', 'approve-assignment', 'Approve'],
      ['btn-mini-outline', 'reject-assignment', 'Remove'],
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.dataset.action = act;
      b.dataset.id = String(a.id);
      b.textContent = label;
      actions.appendChild(b);
    }

    row.append(main, actions);
    return row;
  });

  list.replaceChildren(...pendingNodes, ...asgNodes);
  renderSetAside(asideRows);
}
// --- Set aside: products retired to 'rejected' or 'archived'.
// They stay in the database (nothing is ever deleted) and are
// invisible everywhere else; the collapsed section at the foot of
// the approval panel is the only place they can be seen — and
// Restore is the way back.
let setAsideOpen = false;
function toggleSetAside() {
  setAsideOpen = !setAsideOpen;
  renderPendingReview();
}
function setAsideRows() {
  return (dbProductRows || []).filter(r => r.approval_state === 'rejected' || r.approval_state === 'archived');
}
function renderSetAside(asideRows) {
  const wrapEl = document.getElementById('set-aside-wrap');
  if (!wrapEl) return;
  const listEl = document.getElementById('set-aside-list');
  if (!asideRows.length) { setVisible(wrapEl, false); listEl.replaceChildren(); return; }
  setVisible(wrapEl, true, 'block');
  document.getElementById('set-aside-count').textContent = `(${asideRows.length})`;
  document.getElementById('set-aside-chevron').textContent = setAsideOpen ? '▾' : '›';
  setVisible(listEl, setAsideOpen, 'block');
  if (!setAsideOpen) { listEl.replaceChildren(); return; }
  const nodes = asideRows.map((r) => {
    const bits = [r.brand, (r.series && r.series !== 'Unassigned') ? r.series : '', r.approval_state === 'archived' ? 'Archived' : 'Set aside'].filter(Boolean);
    const row = document.createElement('div');
    row.className = 'pending-row';
    row.id = `set-aside-row-${r.id}`;
    row.appendChild(buildThumbElement(r.photo_url));

    const main = document.createElement('div');
    main.className = 'pending-main';
    const nameEl = document.createElement('div');
    nameEl.className = 'pending-name-static';
    nameEl.textContent = r.flavour || '';
    const codeEl = document.createElement('div');
    codeEl.className = 'pending-code';
    codeEl.textContent = bits.join(' · ');
    main.append(nameEl, codeEl);

    const actions = document.createElement('div');
    actions.className = 'pending-actions';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn-mini-blue';
    b.dataset.action = 'restore-set-aside';
    b.dataset.id = r.id;
    b.textContent = 'Restore';
    actions.appendChild(b);

    row.append(main, actions);
    return row;
  });
  listEl.replaceChildren(...nodes);
}
// Bring a set-aside product back. A rejected one returns to
// Review ('pending') for a fresh decision; an archived one was
// approved before, so it returns to 'approved' and is countable
// again. The restore is logged like every lifecycle event.
async function restoreSetAsideItem(uuid) {
  if (!catalogAdmin) return;
  const row = (dbProductRows || []).find(r => r.id === uuid);
  if (!row) return;
  try {
    await sbRest('rpc/restore_product', { method: 'POST', body: { p_product: uuid, p_expected: row.approval_state } });
  } catch (e) { setScanStatus('Could not restore — ' + e.message, 'var(--red-text)'); return; }
  // Reload from the database so the pending list and the catalog
  // reflect the new state; keep the panel open on the result.
  try { await loadAppData(); } catch (e) {}
  pendingListOpen = true;
  renderCountScreen();
}
function openPendingReview(id) {
  if (!catalogAdmin) return;
  pendingListOpen = true;
  pendingHighlightId = id;
  if (pendingHighlightTimer) clearTimeout(pendingHighlightTimer);
  renderCountScreen();
  const row = document.getElementById('pending-row-' + id);
  if (row) scrollIntoUsableView(row, 'smooth');
  pendingHighlightTimer = setTimeout(() => { pendingHighlightId = null; pendingHighlightTimer = null; renderPendingReview(); }, 2500);
}
// Land on a scanned product after a task completes: still pending -> its
// Review approval card (highlighted, Approve/Remove visible); countable
// -> its Count-style tile (with +1 in hand and Scan next). Never leave
// the user on a static screen with no next action after a save.
function landOnScannedProduct(rec) {
  if (!rec) return;
  if (rec.pendingApproval) { openPendingReview(rec.id); return; }
  state.selectedBrandId = (rec.brandId && CATALOG.some(b => b.brandId === rec.brandId)) ? rec.brandId : 'scanned';
  drillPathToItem(rec.id);
  state.scannedItemId = rec.id;
  state.expandedItemId = rec.id;
  saveState();
  renderCountScreen();
  const wrap = document.getElementById('scan-result-wrap');
  if (wrap) scrollIntoUsableView(wrap, 'smooth');
}
async function renamePendingItem(id, name) {
  if (!catalogAdmin) return;
  const rec = pendingDbProducts.find(r => r.id === id);
  if (!rec) return;
  const n = String(name || '').trim();
  if (!n || n === rec.name) return;
  try { await sbUpdateProduct(rec.uuid, { flavour: n }); }
  catch (e) { setScanStatus('Could not rename — ' + e.message, 'var(--red-text)'); renderPendingReview(); return; }
  rec.name = n;

  resetScanField();
  // Land back on this product's Review card (highlighted, Approve /
  // Remove visible) instead of a re-rendered list with no next action.
  // The scroll is delayed: the keyboard is collapsing on blur and an
  // immediate scroll can be overridden by iOS.
  pendingHighlightId = id;
  if (pendingHighlightTimer) clearTimeout(pendingHighlightTimer);
  renderPendingReview();
  pendingHighlightTimer = setTimeout(() => { pendingHighlightId = null; pendingHighlightTimer = null; renderPendingReview(); }, 2500);
  setTimeout(() => {
    const row = document.getElementById('pending-row-' + id);
    if (row) scrollIntoUsableView(row, 'smooth');
  }, 250);
}
async function approvePendingItem(id) {
  if (!catalogAdmin) return;
  const entry = pendingDbProducts.find(r => r.id === id);
  if (!entry) return;
  const uuid = entry.uuid;
  try {
    await sbRest('rpc/decide_pending_product', { method: 'POST', body: { p_product: uuid, p_approve: true } });
  } catch (e) { setScanStatus('Could not approve — ' + e.message, 'var(--red-text)'); return; }
  // Reload from the database so the catalog, counts and indexes all
  // reflect the new state, then land on the product's tile.
  try { await loadAppData(); } catch (e) {}
  const itemKey = legacyByProductUuid[uuid];
  const found = itemKey ? findCatalogItemById(itemKey) : null;
  if (found) landOnScannedProduct({ id: itemKey, brandId: found.brand.brandId, pendingApproval: false });
  else renderCountScreen();
  resetScanField();
}
async function removePendingItem(id) {
  if (!catalogAdmin) return;
  const entry = pendingDbProducts.find(r => r.id === id);
  if (!entry) return;
  const uuid = entry.uuid;
  try {
    await sbRest('rpc/decide_pending_product', { method: 'POST', body: { p_product: uuid, p_approve: false } });
  } catch (e) { setScanStatus('Could not save — ' + e.message, 'var(--red-text)'); return; }
  try { await loadAppData(); } catch { /* the server decision has already committed */ }
  resetScanField();
  renderCountScreen();
}
async function approveAssignment(id) {
  if (!catalogAdmin) return;
  const a = dbAssignments.find(x => x.id === id);
  if (!a) return;
  const uuid = a.product_id;
  const code = a.barcode;
  try {
    // The decision itself — the state change, the barcode write,
    // and taking the code off a previous owner (a code belongs to
    // exactly one product) — is ONE atomic server call
    // (decide_assignment): admin-gated and row-locked in the
    // database. What is computed locally here is only the log
    // wording and, after the call lands, the in-memory mirror of
    // its outcome.
    const owner = findCodeOwner(normalizeCode(code), uuid);
    let ownerItem = null;
    if (owner && owner.uuid) {
      const ownerKey = legacyByProductUuid[owner.uuid];
      const of = ownerKey ? findCatalogItemById(ownerKey) : null;
      if (of && of.item.barcode && normalizeCode(of.item.barcode) === normalizeCode(code)) {
        ownerItem = of.item;
      }
    }
    await sbRest('rpc/decide_assignment', { method: 'POST', body: { p_assignment_id: id, p_approve: true } });
    if (ownerItem) ownerItem.barcode = null;
    a.state = 'approved';
    const key = legacyByProductUuid[uuid];
    const f = key ? findCatalogItemById(key) : null;
    if (f) f.item.barcode = code;
    rebuildAssignmentIndexes();
  } catch (e) { setScanStatus('Could not approve that code — ' + e.message, 'var(--red-text)'); return; }
  resetScanField();
  renderCountScreen();
}
async function rejectAssignment(id) {
  if (!catalogAdmin) return;
  const a = dbAssignments.find(x => x.id === id);
  if (!a) return;
  try {
    // The same atomic server decision as approval
    // (decide_assignment), never a direct assignment write.
    await sbRest('rpc/decide_assignment', { method: 'POST', body: { p_assignment_id: id, p_approve: false } });
    a.state = 'rejected';
    rebuildAssignmentIndexes();
  } catch (e) { setScanStatus('Could not save — ' + e.message, 'var(--red-text)'); return; }
  resetScanField();
  renderCountScreen();
}

// --- Edit page for any product ---------------------------------------
// Scanned products edit their record; catalog products edit through
// the local overlay (section 1c), so the catalog data in this file is
// never rewritten. Either way the editor can also attach the
// product's barcode (type it or scan it) — the code links through
// the learn-map, so a later scan finds the product directly.
// The editor's target, whichever list the product lives in: a
// pending product (Review) or an approved one (the catalog). Every
// product is a database row now, so the descriptor always carries
// its uuid — edits write to that row.
function resolveEditTarget(itemId) {
  const p = pendingDbProducts.find(r => r.id === itemId);
  if (p) return { uuid: p.uuid, itemKey: null, name: p.name || '', brandId: p.brandId || 'scanned', brandName: p.brandName || '', seriesName: p.seriesName || '', price: (typeof p.price === 'number' ? p.price : null), img: p.img || '', code: p.code || '' };
  const found = findCatalogItemById(itemId);
  if (!found) return null;
  return { uuid: productUuidByLegacy[itemId], itemKey: itemId, name: found.item.name || '', brandId: found.brand.brandId, brandName: found.brand.brandName, seriesName: found.series.seriesName || '', price: (typeof found.item.userPrice === 'number' ? found.item.userPrice : null), img: found.item.img || '', code: codeForItem(found.item) || '' };
}
function brandDisplayName(brandId) {
  const known = { 'foger': 'Foger', 'geek-bar': 'Geek Bar', 'fifty-bar': 'Fifty Bar', 'lost-mary': 'Lost Mary', 'scanned': 'Scanned products' };
  if (known[brandId]) return known[brandId];
  const b = CATALOG.find(x => x.brandId === brandId);
  return b ? b.brandName : String(brandId || '');
}
let editTargetId = null;
let editTargetUuid = null;
let editPhotoDataUrl = null;
let editPhotoRemoved = false;
// Barcode section state (edit any product): the code linked to the
// target when the editor opened, and the move-conflict handshake.
let editCodeAtOpen = { raw: '', norm: '' };
let codeConflictApproved = false;
let codeConflictOwner = null;
// Draft for a brand-new entry: the record is created only on save,
// so Cancel discards it with nothing saved and nothing logged.
let newProductDraft = null;
// The full-page form takes over the screen: Count and Wholesale
// hide, the bottom nav hides, and the form scrolls as a normal page
// (no sticky header over it) so fields stay visible above the
// keyboard while typing — the structural fix for the rename-field
// problem.
function showNewProductPage() {
  stopCameraScan();
  document.getElementById('view-count').classList.remove('active');
  document.getElementById('view-wholesale').classList.remove('active');
  document.getElementById('view-new-product').classList.add('active');
  setVisible(document.getElementById('edit-sheet'), true, 'block');
  document.body.classList.add('np-open');
  window.scrollTo(0, 0);
}
function exitNewProductPage() {
  stopEditorScan();
  newProductDraft = null;
  editTargetId = null;
  setVisible(document.getElementById('edit-sheet'), false);
  document.getElementById('view-new-product').classList.remove('active');
  document.body.classList.remove('np-open');
  switchTab('count');
  window.scrollTo(0, 0);
  const inputEl = document.getElementById('barcode-input');
  if (inputEl) inputEl.value = '';
}
// Cancel and exit: discard the draft / any unsaved edits, back to
// ready-to-scan. Nothing is saved and nothing is logged.
function cancelNewProductPage() {
  closeEditSheet();
}
function showNpSaveError(msg) {
  const el = document.getElementById('np-save-error');
  if (!el) return;
  el.textContent = msg || '';
  setVisible(el, Boolean(msg), 'block');
}
// Read the full-page form into a scanned-product record. Returns the
// trimmed name, or '' when the name is empty (caller focuses it).
function readEditFormInto(rec) {
  const name = document.getElementById('edit-name').value.trim();
  if (!name) return '';
  rec.name = name;
  const brandVal = document.getElementById('edit-brand').value;
  if (brandVal === '__custom') {
    const customName = document.getElementById('edit-brand-custom').value.trim();
    if (customName) { rec.brandId = 'scan-brand-' + slugify(customName); rec.brandName = customName; }
    else { rec.brandId = 'scanned'; rec.brandName = 'Scanned products'; }
  } else {
    rec.brandId = brandVal;
    rec.brandName = brandDisplayName(brandVal);
  }
  const seriesVal = document.getElementById('edit-series').value.trim();
  rec.seriesName = seriesVal || 'Unassigned';
  const priceVal = parseFloat(document.getElementById('edit-price').value);
  rec.price = (isFinite(priceVal) && priceVal > 0) ? Math.round(priceVal * 100) / 100 : null;
  rec.img = editPhotoRemoved ? '' : (editPhotoDataUrl || '');
  return name;
}
function uploadCatalogPhoto(raw) {
  return saveCatalogPhoto(raw, { validate: safeImageUrl, auth, origin: SUPABASE_URL, apiKey: SUPABASE_ANON_KEY });
}

async function saveNewProductDraft() {
  const draft = newProductDraft, scope = currentOrderScope();
  const code = newProductDraft.code;
  const tmp = { name: '', brandId: 'scanned', brandName: 'Scanned products', seriesName: 'Unassigned', price: null, img: '' };
  const name = readEditFormInto(tmp);
  if (!name) { document.getElementById('edit-name').focus(); return; }
  // A real products row, born pending: it waits in Review like any
  // new flavour, and its scanned code goes through the assignment
  // flow (a pending proposal — approval writes products.barcode).
  const fields = { brand: tmp.brandName, series: tmp.seriesName, series_slug: seriesSlugFor(tmp.brandName, tmp.seriesName), flavour: tmp.name, photo_url: null, approval_state: 'pending' };
  if (priceColumnOk && typeof tmp.price === 'number' && tmp.price > 0) fields.user_price = tmp.price;
  let row, assignment;
  try {
    const selected = tmp.img;
    if (selected) fields.photo_url = tmp.img = await uploadCatalogPhoto(selected);
    if (!scope || scope !== currentOrderScope() || draft !== newProductDraft) return;
    if (selected) {
      if (editPhotoDataUrl !== selected || editPhotoRemoved) return;
      editPhotoDataUrl = fields.photo_url;
    }
    const result = await sbRest('rpc/create_pending_product_with_barcode', {
      method: 'POST', body: { p_store: activeStore.id, p_code: code, p_fields: fields }
    });
    if (!result?.product?.id || !result?.assignment?.id) throw new Error('Missing saved product or barcode.');
    ({ product: row, assignment } = result);
  }
  catch (e) { showNpSaveError('Couldn’t save — ' + e.message); return; } // keep the page open so nothing is lost
  const entry = {
    id: 'dbp-' + row.id, uuid: row.id, dbPending: true, code, name: tmp.name,
    createdAt: Date.now(), pendingApproval: true,
    brandId: tmp.brandId, brandName: tmp.brandName, seriesName: tmp.seriesName,
    price: (typeof tmp.price === 'number' && tmp.price > 0) ? tmp.price : null, img: tmp.img || ''
  };
  pendingDbProducts.push(entry);
  dbAssignments.push(assignment);
  rebuildAssignmentIndexes();
  newProductDraft = null;
  // Save and exit: back to ready-to-scan (no landing on the product).
  exitNewProductPage();
  showTransientStatus('Saved: ' + tmp.name, 'var(--green-text)');
}
// The editor opens for ANY product now: scanned products edit their
// record; catalog products edit through the local overlay (the
// catalog data in this file is never rewritten).
function openEditSheet(itemId) {
  if (!catalogAdmin) return;
  const target = resolveEditTarget(itemId);
  if (!target) return;
  newProductDraft = null;
  editTargetId = itemId;
  editTargetUuid = target.uuid;
  stopEditorScan();
  codeConflictApproved = false;
  codeConflictOwner = null;
  document.getElementById('np-title').textContent = 'Edit product';
  const cur = target;
  editPhotoDataUrl = cur.img || null;
  editPhotoRemoved = false;
  document.getElementById('edit-name').value = cur.name;
  const knownBrands = ['foger', 'geek-bar', 'fifty-bar', 'lost-mary', 'scanned'];
  const brandSel = document.getElementById('edit-brand');
  if (cur.brandId && knownBrands.includes(cur.brandId)) {
    brandSel.value = cur.brandId;
    document.getElementById('edit-brand-custom').value = '';
  } else if (cur.brandId) {
    brandSel.value = '__custom';
    document.getElementById('edit-brand-custom').value = cur.brandName || '';
  } else {
    brandSel.value = 'scanned';
    document.getElementById('edit-brand-custom').value = '';
  }
  syncEditBrandCustom();
  document.getElementById('edit-series').value = (cur.seriesName && cur.seriesName !== 'Unassigned') ? cur.seriesName : '';
  document.getElementById('edit-price').value = (typeof cur.price === 'number' && cur.price > 0) ? cur.price : '';
  renderEditPhotoPreview();
  setVisible(document.getElementById('edit-photo-error'), false);
  showNpSaveError('');
  // Barcode section replaces the read-only line for existing
  // products: current code shown, type-or-scan to change it.
  setVisible(document.getElementById('edit-barcode-line'), false);
  setVisible(document.getElementById('edit-code-section'), true, 'block');
  editCodeAtOpen = { raw: cur.code, norm: normalizeCode(cur.code) };
  document.getElementById('edit-code-current').textContent = cur.code ? 'Code: ' + cur.code : 'No code yet';
  document.getElementById('edit-code-input').value = cur.code;
  setVisible(document.getElementById('edit-code-remove'), Boolean(cur.code), 'default');
  setEditCodeStatus('');
  hideCodeConflict();
  refreshEditSeriesSuggestions();
  showNewProductPage();
}
function openEditSheetFromTile() {
  if (state.scannedItemId) openEditSheet(state.scannedItemId);
}
function closeEditSheet() {
  exitNewProductPage();
  setScanStatus(SCAN_READY_TEXT);
}
function syncEditBrandCustom() {
  const isCustom = document.getElementById('edit-brand').value === '__custom';
  setVisible(document.getElementById('edit-brand-custom-wrap'), isCustom, 'block');
  refreshEditSeriesSuggestions();
}
function editEffectiveBrandId() {
  const v = document.getElementById('edit-brand').value;
  if (v !== '__custom') return v;
  const custom = document.getElementById('edit-brand-custom').value.trim();
  return custom ? 'scan-brand-' + slugify(custom) : 'scanned';
}
function refreshEditSeriesSuggestions() {
  const brandId = editEffectiveBrandId();
  const names = new Set();
  const brand = CATALOG.find(b => b.brandId === brandId);
  if (brand) brand.series.forEach(s => { if (s.seriesName && s.seriesName !== 'Unassigned') names.add(s.seriesName); });
  for (const r of pendingDbProducts) {
    const rid = r.brandId || 'scanned';
    if (rid === brandId && r.seriesName && r.seriesName !== 'Unassigned') names.add(r.seriesName);
  }
  const datalist = document.getElementById('edit-series-list');
  const opts = [...names].sort().map((n) => {
    const o = document.createElement('option');
    o.value = n;
    return o;
  });
  datalist.replaceChildren(...opts);
}
function renderEditPhotoPreview() {
  const el = document.getElementById('edit-photo-preview');
  el.replaceChildren(buildThumbElement(editPhotoDataUrl));
  setVisible(document.getElementById('edit-photo-remove'), Boolean(editPhotoDataUrl), 'default');
}
function removeEditPhoto() {
  editPhotoDataUrl = null;
  editPhotoRemoved = true;
  renderEditPhotoPreview();
}
function showEditPhotoError(msg) {
  const el = document.getElementById('edit-photo-error');
  el.textContent = msg;
  setVisible(el, true, 'block');
}
// Photo: downscaled to max 512px JPEG (~40-90KB) before storing, so a
// phone photo never blows the ~5MB localStorage budget. Real camera
// capture cannot be verified headless; the file input carries
// capture="environment" for the rear camera on iPhone.
function handleEditPhotoFile(file) {
  if (!file) return;
  if (/svg/i.test(file.type || '') || /\.svgz?$/i.test(file.name || '')) {
    showEditPhotoError('SVG images are not supported — choose a JPEG, PNG, or WebP photo.');
    return;
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    try {
      const MAX = 512;
      const scale = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      URL.revokeObjectURL(url);
      if (dataUrl.length > 400000) {
        showEditPhotoError('Photo is still too large after shrinking — try a closer crop.');
        return;
      }
      setVisible(document.getElementById('edit-photo-error'), false);
      editPhotoDataUrl = dataUrl;
      editPhotoRemoved = false;
      renderEditPhotoPreview();
    } catch (e) {
      URL.revokeObjectURL(url);
      showEditPhotoError('Could not read that photo.');
    }
  };
  img.onerror = () => { URL.revokeObjectURL(url); showEditPhotoError('Could not read that photo.'); };
  img.src = url;
}
// --- Barcode section (edit any product) ------------------------------
// The editor's own camera: the same machinery shape as the main
// scanner (getUserMedia + bundled ZXing, beep + green flash on
// decode) but fully separate state — the main scanner's globals are
// torn down whenever its camera stops, so the editor camera never
// touches them, and never disturbs a scan behind the editor. A
// decoded code only fills the field; the link is made on Save,
// through the learn-map.
let editScanStream = null;
let editScanTimer = null;
let editScanBusy = false;
let editScanDecoded = false;
let editScanStarting = false;
let editScanReader = null;
let editScanHints = null;
let editScanTick = 0;
let editScanCanvas = null;

function setEditCodeStatus(msg, isErr) {
  const el = document.getElementById('edit-code-status');
  if (!el) return;
  el.textContent = msg || '';
  setVisible(el, Boolean(msg), 'block');
  el.classList.toggle('err', !!isErr);
}
function hideCodeConflict() {
  codeConflictOwner = null;
  const box = document.getElementById('edit-code-conflict');
  if (box) box.classList.remove('open');
}
function clearEditorCode() {
  stopEditorScan();
  const input = document.getElementById('edit-code-input');
  input.value = '';
  setEditCodeStatus(editCodeAtOpen.norm ? 'Code cleared — Save to remove it, or type a new one.' : '');
  input.focus();
}
// Who currently owns a code (a DIFFERENT product), if anyone: a
// product carrying it as its approved barcode, a pending product
// whose code it is, or another product's live assignment.
function findCodeOwner(norm, excludeUuid) {
  if (!norm) return null;
  for (const b of CATALOG) for (const s of b.series) for (const it of s.items) {
    const uuid = productUuidByLegacy[it.id];
    if (uuid && uuid !== excludeUuid && it.barcode && normalizeCode(it.barcode) === norm) return { id: it.id, uuid, name: it.name };
  }
  for (const p of pendingDbProducts) {
    if (p.uuid !== excludeUuid && p.code && normalizeCode(p.code) === norm) return { id: p.id, uuid: p.uuid, name: p.name };
  }
  const a = dbAssignments.find(x => x.state !== 'rejected' && normalizeCode(x.barcode) === norm && x.product_id !== excludeUuid);
  if (a) return { id: null, uuid: a.product_id, name: productNameForUuid(a.product_id) };
  return null;
}
function planEditorCodeChange() {
  const raw = document.getElementById('edit-code-input').value.trim();
  const norm = normalizeCode(raw);
  if (norm === editCodeAtOpen.norm) return { action: 'none' };
  if (!norm) return { action: 'unlink', oldRaw: editCodeAtOpen.raw, oldNorm: editCodeAtOpen.norm };
  return { action: 'link', raw, norm, oldRaw: editCodeAtOpen.raw, oldNorm: editCodeAtOpen.norm };
}
function confirmCodeMove() {
  codeConflictApproved = true;
  hideCodeConflict();
  saveEditSheet();
}
function cancelCodeMove() {
  codeConflictApproved = false;
  hideCodeConflict();
  setEditCodeStatus('Save cancelled — the code stays on the other product.');
}
function toggleEditorScan() {
  if (editScanStream || editScanStarting) { stopEditorScan(); setEditCodeStatus(''); return; }
  startEditorScan();
}
async function startEditorScan() {
  const videoEl = document.getElementById('edit-scan-video');
  const wrapEl = document.getElementById('edit-scan-wrap');
  const btn = document.getElementById('edit-code-scan-btn');
  ensureScanAudio();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setEditCodeStatus('Camera unavailable in this browser — type the code instead.', true);
    return;
  }
  const useNativeDetector = ('BarcodeDetector' in window);
  const useZxingFallback = !useNativeDetector && typeof window.ZXing !== 'undefined' && typeof window.ZXing.BrowserMultiFormatReader === 'function';
  if (!useNativeDetector && !useZxingFallback) {
    setEditCodeStatus('Camera barcode scan unavailable here — type the code instead.', true);
    return;
  }
  editScanStarting = true;
  try {
    editScanStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false
    });
    videoEl.srcObject = editScanStream;
    setVisible(videoEl, true, 'block');
    wrapEl.classList.add('on');
    const playP = videoEl.play();
    if (playP && playP.catch) playP.catch(() => {});
    btn.textContent = 'Stop scan';
    editScanDecoded = false;
    setEditCodeStatus('Scanning… point the camera at the barcode');
    if (useNativeDetector) {
      const detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39'] });
      const tick = async () => {
        if (!editScanStream || editScanDecoded) return;
        try {
          const codes = await detector.detect(videoEl);
          if (codes.length > 0 && codes[0].rawValue) { onEditorCodeDecoded(codes[0].rawValue); return; }
        } catch (_) {}
        if (editScanStream && !editScanDecoded) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    } else {
      const hints = new Map();
      hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [ZXing.BarcodeFormat.UPC_A, ZXing.BarcodeFormat.UPC_E, ZXing.BarcodeFormat.EAN_8, ZXing.BarcodeFormat.EAN_13, ZXing.BarcodeFormat.CODE_128, ZXing.BarcodeFormat.CODE_39]);
      editScanReader = new ZXing.MultiFormatReader();
      editScanReader.setHints(hints);
      editScanHints = hints;
      editScanTick = 0;
      editScanBusy = false;
      const ztick = () => {
        if (!editScanStream || editScanDecoded) return;
        if (!editScanBusy) {
          editScanBusy = true;
          let hit = null;
          try { hit = tryDecodeEditorFrame(videoEl); } catch (_) { hit = null; }
          editScanBusy = false;
          if (hit) { onEditorCodeDecoded(hit); return; }
        }
        if (editScanStream && !editScanDecoded) editScanTimer = setTimeout(ztick, 150);
      };
      ztick();
    }
  } catch (err) {
    stopEditorScan();
    setEditCodeStatus(`Camera unavailable (${err.message}) — type the code instead.`, true);
  } finally {
    editScanStarting = false;
  }
}
function tryDecodeEditorFrame(videoEl) {
  const vw = videoEl.videoWidth, vh = videoEl.videoHeight;
  if (!vw || !vh || !editScanReader) return null;
  editScanTick++;
  if (!editScanCanvas) editScanCanvas = document.createElement('canvas');
  const canvas = editScanCanvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  // Center crop first (where the on-screen frame sits), full frame
  // every 3rd tick — the main scanner's shape, minus the deskew
  // grid: this is a one-product, held-close scan, and a stubborn
  // code can always be typed instead.
  const attempts = [];
  const cw = Math.round(vw * 0.84), ch = Math.round(vh * 0.44);
  attempts.push({ sx: Math.round((vw - cw) / 2), sy: Math.round(vh * 0.28), sw: cw, sh: ch });
  if (editScanTick % 3 === 0) attempts.push({ sx: 0, sy: 0, sw: vw, sh: vh });
  for (const a of attempts) {
    const w = Math.min(a.sw, 1200);
    const h = Math.max(1, Math.round(w * a.sh / a.sw));
    canvas.width = w; canvas.height = h;
    ctx.drawImage(videoEl, a.sx, a.sy, a.sw, a.sh, 0, 0, w, h);
    for (const Bin of [ZXing.HybridBinarizer, ZXing.GlobalHistogramBinarizer]) {
      try {
        const src = new ZXing.HTMLCanvasElementLuminanceSource(canvas);
        const bmp = new ZXing.BinaryBitmap(new Bin(src));
        const result = editScanReader.decode(bmp, editScanHints);
        if (result) return result.getText();
      } catch (_) {}
    }
  }
  return null;
}
function onEditorCodeDecoded(code) {
  editScanDecoded = true;
  playScanBeep();
  const videoEl = document.getElementById('edit-scan-video');
  if (videoEl) { videoEl.classList.add('scanned'); setTimeout(() => videoEl.classList.remove('scanned'), 600); }
  document.getElementById('edit-code-input').value = code;
  stopEditorScan();
  setEditCodeStatus(`Scanned: ${code} — Save to link it to this product.`);
}
function stopEditorScan() {
  if (editScanTimer) { clearTimeout(editScanTimer); editScanTimer = null; }
  editScanReader = null;
  editScanHints = null;
  editScanBusy = false;
  if (editScanStream) {
    try { editScanStream.getTracks().forEach(t => t.stop()); } catch (e) {}
    editScanStream = null;
  }
  const videoEl = document.getElementById('edit-scan-video');
  if (videoEl) {
    setVisible(videoEl, false);
    videoEl.srcObject = null;
    try { videoEl.load(); } catch (e) {}
  }
  const wrapEl = document.getElementById('edit-scan-wrap');
  if (wrapEl) wrapEl.classList.remove('on');
  const btn = document.getElementById('edit-code-scan-btn');
  if (btn) btn.textContent = 'Scan';
}

// The product's confirmed barcode (products.barcode), normalized —
// '' when the product carries none. A pending proposal does not count.
function confirmedBarcodeNorm(uuid) {
  const key = legacyByProductUuid[uuid];
  const f = key ? findCatalogItemById(key) : null;
  return (f && f.item.barcode) ? normalizeCode(f.item.barcode) : '';
}
// Detach a code from a product: clear products.barcode if the code
// was confirmed there, and reject its assignment rows so the
// proposal trail stays honest. Nothing is deleted.
async function unlinkProductCode(target, plan) {
  await sbRest('rpc/unlink_product_barcode', {
    method: 'POST', body: { p_product: target.uuid, p_code: plan.oldRaw }
  });
  const mine = dbAssignments.filter(a => a.product_id === target.uuid && normalizeCode(a.barcode) === plan.oldNorm && a.state !== 'rejected');
  for (const a of mine) a.state = 'rejected';
  const key = legacyByProductUuid[target.uuid];
  const f = key ? findCatalogItemById(key) : null;
  if (f && f.item.barcode && normalizeCode(f.item.barcode) === plan.oldNorm) {
    f.item.barcode = null;
  }
  rebuildAssignmentIndexes();
}

let savingProduct = false;
async function saveEditSheet() {
  if (savingProduct) return;
  savingProduct = true;
  try { await persistEditSheet(); } finally { savingProduct = false; }
}
async function persistEditSheet() {
  const editing = editTargetId, scope = currentOrderScope();
  if (newProductDraft) { return saveNewProductDraft(); }
  if (!catalogAdmin) return;
  const target = resolveEditTarget(editTargetId);
  if (!target) { closeEditSheet(); return; }
  const nameVal = document.getElementById('edit-name').value.trim();
  if (!nameVal) { document.getElementById('edit-name').focus(); return; }
  // Barcode plan first: a code that already belongs to another
  // product is never silently stolen — warn and let him choose.
  // The move itself completes when the assignment is approved in
  // Review (that is what takes the code off the other product).
  const plan = planEditorCodeChange();
  if (plan.action === 'link') {
    const owner = findCodeOwner(plan.norm, target.uuid);
    if (owner && !codeConflictApproved) {
      codeConflictOwner = owner;
      document.getElementById('edit-code-conflict-text').textContent = `This code is on “${owner.name}”. Move it to this product?`;
      document.getElementById('edit-code-conflict').classList.add('open');
      scrollIntoUsableView(document.getElementById('edit-code-conflict'), 'smooth');
      return;
    }
  }
  codeConflictApproved = false;
  hideCodeConflict();
  stopEditorScan();

  const tmp = { name: '', brandId: '', brandName: '', seriesName: '', price: null, img: '' };
  readEditFormInto(tmp);
  const old = { name: target.name, brandId: target.brandId, seriesName: target.seriesName, price: target.price, img: target.img };
  // Fields write to the products row. The typed price is display-only
  // (products.user_price) and never enters Wholesale math.
  // Only include photo_url when explicitly removed or changed so unrelated edits
  // never silently null or rewrite an untouched existing image URL.
  const patch = { flavour: tmp.name, brand: tmp.brandName, series: tmp.seriesName, series_slug: seriesSlugFor(tmp.brandName, tmp.seriesName) };
  if (editPhotoRemoved || tmp.img !== (old.img || '')) {
    const selected = tmp.img;
    try {
      patch.photo_url = editPhotoRemoved ? null : (tmp.img = await uploadCatalogPhoto(tmp.img));
    } catch (error) { showNpSaveError(error.message); return; }
    if (!scope || currentOrderScope() !== scope || editing !== editTargetId || !catalogAdmin) return;
    if (patch.photo_url) {
      if (editPhotoDataUrl !== selected || editPhotoRemoved) return;
      editPhotoDataUrl = patch.photo_url;
    }
  }
  if (priceColumnOk) patch.user_price = (typeof tmp.price === 'number' && tmp.price > 0) ? tmp.price : null;
  try { await sbUpdateProduct(target.uuid, patch); }
  catch (e) { showNpSaveError('Couldn’t save — ' + e.message); return; } // keep the page open so nothing is lost
  if (!priceColumnOk && tmp.price !== target.price) {
    showNpSaveError('Saved the details, but the price has nowhere to land yet — the database has no price column.');
    return;
  }
  // Code plan: a link is a proposal (a pending assignment) until it
  // is approved in Review; an unlink detaches immediately.
  try {
    if (plan.action === 'link') {
      if (confirmedBarcodeNorm(target.uuid) !== plan.norm && !pendingAssignmentForCode(plan.norm, target.uuid)) {
        const row = await sbInsertAssignment({ barcode: plan.raw, product_id: target.uuid, state: 'pending', source: 'edit' });
        dbAssignments.push(row);
        rebuildAssignmentIndexes();
      }
      // One proposed code per product: proposing a different code
      // in the editor retires the product's earlier proposals (the
      // old app had exactly one code field per product).
      rebuildAssignmentIndexes();
      scannedCodeByItem[target.itemKey || target.uuid] = plan.raw;

    } else if (plan.action === 'unlink') {
      await unlinkProductCode(target, plan);
    }
  } catch (e) { showNpSaveError('Saved the details, but the code change failed — ' + e.message); return; }
  // Reflect the database truth locally (brand/series moves re-file
  // the product; a pending product's Review row updates in place).
  if (target.itemKey) { try { await loadAppData(); } catch (e) {} }
  else {
    const entry = pendingDbProducts.find(r => r.uuid === target.uuid);
    if (entry) { entry.name = tmp.name; entry.brandId = tmp.brandId; entry.brandName = tmp.brandName; entry.seriesName = tmp.seriesName; entry.price = tmp.price; entry.img = tmp.img || ''; }
  }
  // Save and exit: back to ready-to-scan (no landing on the product).
  closeEditSheet();
  showTransientStatus('Saved: ' + tmp.name, 'var(--green-text)');
}

function cancelLearn() {
  hideLearnPicker();
  resetScanField();
}

function renderLearnResults(q) {
  const box = document.getElementById('learn-results');
  const hits = searchCatalogItems(q, 8);
  if (!hits.length) {
    const empty = document.createElement('div');
    empty.className = 'learn-none';
    empty.textContent = 'No flavours match that search.';
    box.replaceChildren(empty);
    return;
  }
  const nodes = hits.map((x) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'learn-result';
    btn.dataset.action = 'learn-code';
    btn.dataset.itemId = x.item.id;
    btn.append(document.createTextNode(`${x.item.name} `));
    const sp = document.createElement('span');
    sp.textContent = `${x.brand.brandName} · ${x.series.seriesName}`;
    btn.appendChild(sp);
    return btn;
  });
  box.replaceChildren(...nodes);
}

async function learnCodeForItem(itemId) {
  if (!pendingLearnCode) return;
  const code = pendingLearnCode;
  const found = findCatalogItemById(itemId);
  if (!found) return;
  const uuid = productUuidByLegacy[itemId];
  // Already this product's confirmed code: just land on it.
  if (found.item.barcode && normalizeCode(found.item.barcode) === normalizeCode(code)) {
    hideLearnPicker();
    handleBarcodeScan(code);
    resetScanField();
    return;
  }
  // Assign = propose: a pending assignment row. The code becomes
  // the product's barcode only when he approves it in Review —
  // until then a rescan lands on that Review row, not the tile.
  let asg = pendingAssignmentForCode(normalizeCode(code), uuid);
  try {
    if (!asg) {
      asg = await sbInsertAssignment({ barcode: code, product_id: uuid, state: 'pending', source: 'scan' });
      dbAssignments.push(asg);
      rebuildAssignmentIndexes();
    }

  } catch (e) {
    setScanStatus('Could not save that assignment — check the connection and try again.', 'var(--red-text)');
    return;
  }
  hideLearnPicker();
  const inputEl = document.getElementById('barcode-input');
  if (inputEl) inputEl.value = '';
  setScanStatus(`Scanned: ${code} — awaiting catalog approval`, 'var(--green-text)');
  openPendingReview('asg-' + asg.id);
}

function dismissScanCard() {
  state.scannedItemId = null;
  saveState();
  resetScanField();
  renderCountScreen();
}

function renderScanResultCard() {
  const wrap = document.getElementById('scan-result-wrap');
  if (!state.scannedItemId) {
    wrap.classList.remove('visible');
    return;
  }

  const found = findCatalogItemById(state.scannedItemId);
  if (!found) {
    wrap.classList.remove('visible');
    return;
  }

  const { brand, series, item } = found;
  const c = state.counts[item.id] || { hand: 0, order: 0, checked: false };
  const handQty = typeof c.hand === 'number' ? c.hand : 0;
  const orderQty = typeof c.order === 'number' ? c.order : 0;

  // Count-style tile: same 56x56 photo (contain, "No photo" when none),
  // full name, Brand . Series sublabel as the Count tiles.
  document.getElementById('scan-res-thumb').replaceChildren(buildThumbElement(item.img));
  const nameEl = document.getElementById('scan-res-name');
  nameEl.textContent = item.name;
  // Every product is editable from the tile now (catalog products
  // edit through the local overlay — see openEditSheet).
  nameEl.classList.toggle('scan-name-editable', catalogAdmin);
  nameEl.onclick = catalogAdmin ? () => openEditSheet(item.id) : null;
  setVisible(document.getElementById('scan-res-edit'), catalogAdmin, 'default');
  // Code belongs to THIS item (its own barcode, else a code learned to
  // it) — never a stale "last scanned" global, which once showed
  // another product's code on this tile.
  // The code scanned to open this tile wins for THIS item (a
  // product can carry several approved codes; the one in his hand
  // is the one he expects to see). scannedCodeByItem is keyed by
  // item and set only on a match for that item — never a stale
  // global. After a reload it is empty and codeForItem answers.
  const code = scannedCodeByItem[item.id] || codeForItem(item);
  const metaParts = [brand.brandName, series.seriesName];
  if (code) metaParts.push('Code ' + code);
  document.getElementById('scan-res-meta').textContent = metaParts.join(' · ');
  // Fix #8: with no price anywhere, the tile's price line is the
  // tappable jump to the product's Wholesale row; otherwise it is
  // the plain price text (unit included, fix #6).
  const priceEl = document.getElementById('scan-res-price');
  if (hasAnyPrice(item)) {
    priceEl.textContent = displayPrice(item);
  } else {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'no-price-link';
    btn.dataset.action = 'jump-wholesale';
    btn.dataset.itemId = item.id;
    btn.textContent = 'No price yet ›';
    priceEl.replaceChildren(btn);
  }
  // This release never requests external stock or infers a zero balance.
  document.getElementById('scan-res-pos-line').textContent = 'POS disabled · Variance unavailable';

  const handInput = document.getElementById('scan-hand-input');
  const orderInput = document.getElementById('scan-order-input');
  handInput.value = handQty;
  orderInput.value = orderQty;

  document.getElementById('scan-hand-minus').onclick = () => setItemField(item.id, 'hand', Math.max(0, handQty - 1));
  document.getElementById('scan-hand-plus').onclick = () => setItemField(item.id, 'hand', handQty + 1);
  handInput.onchange = () => setItemField(item.id, 'hand', Math.max(0, parseInt(handInput.value, 10) || 0));

  document.getElementById('scan-order-minus').onclick = () => setItemField(item.id, 'order', Math.max(0, orderQty - 1));
  document.getElementById('scan-order-plus').onclick = () => setItemField(item.id, 'order', orderQty + 1);
  orderInput.onchange = () => setItemField(item.id, 'order', Math.max(0, parseInt(orderInput.value, 10) || 0));

  // Big +1 in hand: the count action for a scanned product. Goes through
  // the same setItemField store as the Count tiles, so it shows in Count,
  // the summary bar, and totals.
  document.getElementById('scan-plus-one').onclick = () => setItemField(item.id, 'hand', handQty + 1);

  wrap.classList.add('visible');
}

// Scan next: dismiss the found tile and reopen the camera right away.
// startCameraScan re-arms through the restart-robust path (clears stale
// state, retries a dead start once).
function scanNextFromTile() {
  dismissScanCard();
  startCameraScan();
}

// Fresh scan: clear the previous scan's leftovers so the screen shows
// only the live camera — no stale code, status, sheet, or result card.
function clearScanResults() {
  const inputEl = document.getElementById('barcode-input');
  if (inputEl) inputEl.value = '';
  hideLearnPicker();
  if (state.scannedItemId) { state.scannedItemId = null; saveState(); }
  const wrap = document.getElementById('scan-result-wrap');
  if (wrap) wrap.classList.remove('visible');
  setScanStatus('');
}

// --- Cropped-frame decode -------------------------------------------
// The on-screen scan frame is mapped to video pixels so the decode runs
// on the region Reddy is actually pointing at. The video uses
// object-fit: cover, so the mapping honours the computed fit instead of
// assuming the whole frame is visible.
function getScanCropRect(vw, vh) {
  const videoEl = document.getElementById('scan-video');
  const frameEl = document.getElementById('scan-frame');
  if (!videoEl || !frameEl || !vw || !vh) return null;
  const el = videoEl.getBoundingClientRect();
  const fr = frameEl.getBoundingClientRect();
  if (!el.width || !el.height || !fr.width || !fr.height) return null;
  const fit = (window.getComputedStyle(videoEl).objectFit || 'cover').toLowerCase();
  let sx, sy, sw, sh;
  if (fit === 'contain') {
    const scale = Math.min(el.width / vw, el.height / vh);
    const offX = (el.width - vw * scale) / 2, offY = (el.height - vh * scale) / 2;
    sx = (fr.left - el.left - offX) / scale; sy = (fr.top - el.top - offY) / scale;
    sw = fr.width / scale; sh = fr.height / scale;
  } else if (fit === 'fill') {
    sx = (fr.left - el.left) / (el.width / vw); sy = (fr.top - el.top) / (el.height / vh);
    sw = fr.width / (el.width / vw); sh = fr.height / (el.height / vh);
  } else { // cover (and anything else): scale to fill, centre-cropped
    const scale = Math.max(el.width / vw, el.height / vh);
    const offX = (el.width - vw * scale) / 2, offY = (el.height - vh * scale) / 2;
    sx = (fr.left - el.left - offX) / scale; sy = (fr.top - el.top - offY) / scale;
    sw = fr.width / scale; sh = fr.height / scale;
  }
  const x = Math.max(0, Math.min(vw - 1, sx)), y = Math.max(0, Math.min(vh - 1, sy));
  const w = Math.max(1, Math.min(vw - x, sw)), h = Math.max(1, Math.min(vh - y, sh));
  return { sx: x, sy: y, sw: w, sh: h };
}
// One decode attempt on a canvas: Hybrid binarizer first, then
// GlobalHistogram on NotFound — the same two-binarizer sequence
// BrowserCodeReader.decode uses on the full frame.
// One decode attempt on a canvas, via one-shot decode() on the shared
// reader. NOTE: do NOT use decodeWithState() here. It is the continuous-
// decoding entry point; on a reused reader it is meant for successive
// frames of one stream, not for one-shot attempts on different canvases
// (crop / full frame / deskew). One-shot decode() re-sets the hints per
// call and starts clean — verified headless: the shared reader via
// decode() decoded a deskewed canvas that tryDecodeCanvas (broken
// `reader` reference) returned null for.
function tryDecodeCanvas(canvas) {
  for (const Bin of [ZXing.HybridBinarizer, ZXing.GlobalHistogramBinarizer]) {
    try {
      const src = new ZXing.HTMLCanvasElementLuminanceSource(canvas);
      const bmp = new ZXing.BinaryBitmap(new Bin(src));
      const result = zxingMultiReader.decode(bmp, zxingHints);
      if (result) return result.getText();
    } catch (_) { /* try the next binarizer */ }
  }
  return null;
}
// Crop first (matches the on-screen frame), full-frame fallback every
// 3rd attempt for codes held outside the frame.
function tryDecodeScanFrame() {
  const videoEl = document.getElementById('scan-video');
  const vw = videoEl.videoWidth, vh = videoEl.videoHeight;
  if (!vw || !vh) return null;
  zxingTickCount++;
  window.__scanAttempts = (window.__scanAttempts || 0) + 1;
  let cropW = 0, cropH = 0;
  const crop = getScanCropRect(vw, vh);
  if (crop) {
    if (!scanCropCanvas) scanCropCanvas = document.createElement('canvas');
    cropW = Math.min(Math.round(crop.sw), 1200);
    cropH = Math.max(1, Math.round(cropW * crop.sh / crop.sw));
    scanCropCanvas.width = cropW; scanCropCanvas.height = cropH;
    const ctx = scanCropCanvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(videoEl, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, cropW, cropH);
    const hit = tryDecodeCanvas(scanCropCanvas);
    if (hit) { window.__scanCropHits = (window.__scanCropHits || 0) + 1; return hit; }
  }
  if (zxingTickCount % 3 === 0) {
    if (!scanFullCanvas) scanFullCanvas = document.createElement('canvas');
    const fw = Math.min(vw, 1280);
    const fh = Math.max(1, Math.round(fw * vh / vw));
    scanFullCanvas.width = fw; scanFullCanvas.height = fh;
    const fctx = scanFullCanvas.getContext('2d', { willReadFrequently: true });
    fctx.drawImage(videoEl, 0, 0, fw, fh);
    const hit = tryDecodeCanvas(scanFullCanvas);
    if (hit) { window.__scanFullHits = (window.__scanFullHits || 0) + 1; return hit; }
  }
  // Deskew attempt, one angle per tick, cycling through the list:
  // a barcode tilted ~30 degrees (like the one in Reddy's screenshot)
  // does not decode straight — verified statically, the tilted test
  // image only decodes when the canvas is rotated. One angle per tick
  // keeps every tick fast (~60 ms) so the loop and the 5 s hint never
  // stall; a full cycle is 8 ticks (~2 s), so a tilted code lands in
  // ~2 s worst case.
  if (cropW > 0) {
    const deg = scanDeskewAngles[scanDeskewIndex % scanDeskewAngles.length];
    scanDeskewIndex++;
    if (!scanDeskewCanvas) scanDeskewCanvas = document.createElement('canvas');
    const rad = deg * Math.PI / 180;
    const cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
    const dw = Math.ceil(cropW * cos + cropH * sin);
    const dh = Math.ceil(cropW * sin + cropH * cos);
    scanDeskewCanvas.width = dw; scanDeskewCanvas.height = dh;
    const dctx = scanDeskewCanvas.getContext('2d', { willReadFrequently: true });
    dctx.fillStyle = '#fff'; dctx.fillRect(0, 0, dw, dh);
    dctx.translate(dw / 2, dh / 2); dctx.rotate(rad);
    dctx.drawImage(scanCropCanvas, -cropW / 2, -cropH / 2);
    const hit = tryDecodeCanvas(scanDeskewCanvas);
    if (hit) { window.__scanDeskewHits = (window.__scanDeskewHits || 0) + 1; return hit; }
  }
  return null;
}

// The camera button is icon-only now: its state label lives in
// a visually hidden span inside it. Everywhere the scanner used
// to set the button's text, it sets the label (and aria-label)
// through here instead — the visible control never changes.
function setCamBtnLabel(text) {
  const b = document.getElementById('btn-camera-scan');
  if (!b) return;
  const lbl = b.querySelector('.scan-btn-label');
  if (lbl) lbl.textContent = text;
  b.setAttribute('aria-label', text);
}

function stopCameraScan() {
  const videoEl = document.getElementById('scan-video');
  const camBtn = document.getElementById('btn-camera-scan');
  const wrapEl = document.getElementById('scan-video-wrap');
  clearScanHint();
  scanDecoded = false;
  scanLoopRunning = false;
  if (scanHealthTimer) { clearTimeout(scanHealthTimer); scanHealthTimer = null; }
  if (scanRafId) cancelAnimationFrame(scanRafId);
  scanRafId = null;
  if (zxingTimer) { clearTimeout(zxingTimer); zxingTimer = null; }
  zxingMultiReader = null;
  zxingHints = null;
  zxingBusy = false;
  zxingTickCount = 0;
  if (cameraStream) {
    cameraStream.getTracks().forEach(t => t.stop());
    cameraStream = null;
  }
  if (videoEl) {
    setVisible(videoEl, false);
    videoEl.srcObject = null;
    try { videoEl.load(); } catch (e) {} // reset the element for reuse on iOS
  }
  if (wrapEl) wrapEl.classList.remove('on');
  if (camBtn) {
    setCamBtnLabel('Camera Scan');
    camBtn.classList.remove('active');
  }
}

function initScannerListeners() {
  const inputEl = document.getElementById('barcode-input');
  const camBtn = document.getElementById('btn-camera-scan');
  const videoEl = document.getElementById('scan-video');
  const statusEl = document.getElementById('scan-status');

  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleBarcodeScan(inputEl.value);
      inputEl.select();
    }
  });

  document.getElementById('learn-search').addEventListener('input', (e) => renderLearnResults(e.target.value));

  // Global listener for rapid USB / Bluetooth HID scanner keystrokes
  window.addEventListener('keydown', (e) => {
    if (state.activeTab !== 'count') return;
    // While the full-page editor is open, a HID blast belongs to the
    // editor's own code field, not the scanner behind it.
    if (document.body.classList.contains('np-open')) return;
    ensureScanAudio(); // best effort: unlocks the beep for HID scans
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    const now = Date.now();
    if (now - lastKeyTime > 120) scanBuffer = '';
    lastKeyTime = now;

    if (e.key === 'Enter') {
      if (scanBuffer.length >= 4) {
        const code = scanBuffer;
        scanBuffer = '';
        inputEl.value = code;
        handleBarcodeScan(code);
      }
      return;
    }
    if (e.key.length === 1) scanBuffer += e.key;
  });

  camBtn.addEventListener('click', async () => {
    ensureScanAudio(); // user gesture: unlocks the beep on iOS
    // Stop only when a decode loop is actually running. If a stream is
    // left over from a failed start, this tap starts fresh instead.
    if (cameraStream && scanLoopRunning) {
      stopCameraScan();
      return;
    }
    startCameraScan();
  });
}

// Camera start is a top-level function so "Cancel · scan again" can
// restart scanning after an unknown-code sheet.
async function startCameraScan(retryCount) {
  const inputEl = document.getElementById('barcode-input');
  const camBtn = document.getElementById('btn-camera-scan');
  const videoEl = document.getElementById('scan-video');
  const wrapEl = document.getElementById('scan-video-wrap');
  const statusEl = document.getElementById('scan-status');
  retryCount = retryCount || 0;
  // A stream left over from a failed start is dead: drop it so this tap
  // starts fresh instead of acting as Stop.
  if (cameraStream && !scanLoopRunning) stopCameraScan();
  if (cameraStream) return;
  ensureScanAudio();
  clearScanResults(); // fresh scan: no stale code, status, sheet, or card
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setScanStatus('Camera unavailable in this browser — tap input to scan or type code.');
    inputEl.focus();
    return;
  }
  const useNativeDetector = ('BarcodeDetector' in window);
  const useZxingFallback = !useNativeDetector && typeof window.ZXing !== 'undefined' && typeof window.ZXing.BrowserMultiFormatReader === 'function';
  if (!useNativeDetector && !useZxingFallback) {
    setScanStatus('Camera barcode scan unavailable here — tap input to scan or type code.');
    inputEl.focus();
    return;
  }
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false
    });
    // Stream acquired. Show the video, then arm WITHOUT waiting on
    // play(): on iOS play() can hang after a re-acquire, and gating the
    // loop on it left the button saying "Camera Scan" with a dead
    // stream behind it. The health check below reports a dead video.
    videoEl.srcObject = cameraStream;
    setVisible(videoEl, true, 'block');
    if (wrapEl) wrapEl.classList.add('on');
    const playP = videoEl.play();
    if (playP && playP.catch) playP.catch(() => {});
    setCamBtnLabel('Stop Camera');
    camBtn.classList.add('active');
    scanDecoded = false;
    scanLoopRunning = true;
    setScanStatus(useNativeDetector ? 'Scanning… point the camera at a barcode' : 'Scanning… (on-device decoder) point the camera at a barcode');
    // Still-trying hint: if nothing decodes in ~5 s, say so.
    clearScanHint();
    scanHintTimer = setTimeout(() => {
      if (cameraStream && !scanDecoded) {
        setVisible(document.getElementById('scan-hint'), true, 'block');
      }
    }, 5000);

    if (useNativeDetector) {
      const detector = new BarcodeDetector({
        formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39']
      });

      const tick = async () => {
        if (!cameraStream || !scanLoopRunning || scanDecoded) return;
        try {
          const codes = await detector.detect(videoEl);
          if (codes.length > 0 && codes[0].rawValue) {
            const detected = codes[0].rawValue;
            inputEl.value = detected;
            scanFeedback(detected);
            setTimeout(() => { stopCameraScan(); handleBarcodeScan(detected, true); }, 400);
            return;
          }
        } catch (_) {}
        scanRafId = requestAnimationFrame(tick);
      };
      scanRafId = requestAnimationFrame(tick);
    } else {
      // ZXing fallback (iOS Safari/Chrome have no BarcodeDetector).
      // NOTE: do NOT use decodeFromVideoElementContinuously here. It waits
      // for a 'playing' event that never fires again because the page
      // already played the video above, so its loop silently never starts
      // (verified in headless: video playing, status set, zero decodes).
      // Instead drive decode attempts ourselves, ~150 ms apart with a
      // busy flag so attempts never overlap. The crop attempt matches
      // the on-screen frame.
      //
      // NO TRY_HARDER, anywhere: measured headless, a failed attempt on
      // a blank frame costs ~652 ms with TRY_HARDER vs ~61 ms without
      // (it scans every row + retries rotated). With TRY_HARDER the loop
      // starved to <1 attempt/s, delayed the 5 s hint to ~8 s, and a
      // 4-angle deskew phase blocked the thread for ~6 s. Tilt is
      // handled by the deskew angles instead (see tryDecodeScanFrame):
      // verified statically, a 30-degree tilt decodes at deskew 20-40
      // degrees with plain hints, so a 15-degree angle grid covers
      // tilts to ~55 degrees plus vertical (90).
      const hints = new Map();
      hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [
        ZXing.BarcodeFormat.UPC_A, ZXing.BarcodeFormat.UPC_E,
        ZXing.BarcodeFormat.EAN_8, ZXing.BarcodeFormat.EAN_13,
        ZXing.BarcodeFormat.CODE_128, ZXing.BarcodeFormat.CODE_39
      ]);
      // Low-level reader for the cropped-frame attempts. (ZXing's
      // decode() already tries Hybrid then GlobalHistogram binarizers —
      // tryDecodeCanvas mirrors that sequence for the crop.)
      zxingMultiReader = new ZXing.MultiFormatReader();
      zxingMultiReader.setHints(hints);
      zxingHints = hints;
      zxingTickCount = 0;
      zxingBusy = false;
      const zxingTick = () => {
        if (!cameraStream || !scanLoopRunning || scanDecoded) return;
        if (zxingBusy) { zxingTimer = setTimeout(zxingTick, 150); return; }
        zxingBusy = true;
        let detected = null;
        try { detected = tryDecodeScanFrame(); } catch (_) { detected = null; }
        zxingBusy = false;
        if (detected) {
          inputEl.value = detected;
          scanFeedback(detected);
          setTimeout(() => { stopCameraScan(); handleBarcodeScan(detected, true); }, 400);
          return;
        }
        if (!cameraStream || !scanLoopRunning || scanDecoded) return;
        zxingTimer = setTimeout(zxingTick, 150);
      };
      zxingTick();
    }

    // Health check ~1 s after arming: if the track is dead or no frames
    // flow, retry acquisition once; otherwise tell him to tap again.
    if (scanHealthTimer) clearTimeout(scanHealthTimer);
    scanHealthTimer = setTimeout(() => {
      scanHealthTimer = null;
      if (!cameraStream || !scanLoopRunning || scanDecoded) return;
      const track = cameraStream.getVideoTracks()[0];
      const live = !!(track && track.readyState === 'live');
      const flowing = videoEl.videoWidth > 0 && videoEl.videoHeight > 0;
      if (live && flowing) return; // healthy
      stopCameraScan();
      if (retryCount < 1) { startCameraScan(retryCount + 1); return; }
      setScanStatus("Camera didn't start — tap the camera icon again.");
    }, 1000);
  } catch (err) {
    // A failed start must not leave a leaked stream behind: the next tap
    // would otherwise act as Stop instead of starting the camera.
    if (cameraStream) {
      try { cameraStream.getTracks().forEach(t => t.stop()); } catch (_) {}
      cameraStream = null;
    }
    scanLoopRunning = false;
    if (scanHealthTimer) { clearTimeout(scanHealthTimer); scanHealthTimer = null; }
    setCamBtnLabel('Camera Scan');
    camBtn.classList.remove('active');
    setScanStatus(`Camera unavailable (${err.message}).`);
  }
}

// =========================================================
// 5. NAVIGATION
// =========================================================
function switchTab(tab) {
  if (!appReady) return; // nothing renders before sign-in + data load
  if (tab !== 'count') stopCameraScan();
  state.activeTab = tab;
  document.getElementById('view-count').classList.toggle('active', tab === 'count');
  document.getElementById('view-wholesale').classList.toggle('active', tab === 'wholesale');
  document.getElementById('view-settings').classList.toggle('active', tab === 'settings');
  document.querySelectorAll('.bottom-nav [data-tab]').forEach(button => {
    if (button.dataset.tab === tab) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  document.getElementById('nav-count').classList.toggle('active', tab === 'count');
  document.getElementById('nav-wholesale').classList.toggle('active', tab === 'wholesale');
  document.getElementById('nav-settings').classList.toggle('active', tab === 'settings');
  saveState();
  if (tab === 'count') renderCountScreen();
  if (tab === 'wholesale') renderWholesaleTable();
  if (tab === 'settings') renderSettings();
}

// =========================================================
// 6. COUNT (HOME) SCREEN RENDERING
// =========================================================
function selectCountBrand(brandId) {
  // Programmatic brand jump: straight to that brand's lines.
  // The pill row that used to call this is gone (owner, Dec 10 —
  // the drill-down tiles are the only brand navigation now),
  // but the helper stays: edit flows navigate through it.
  drillIntoBrand(brandId);
}

function toggleLowStock() {
  state.lowStockOnly = !state.lowStockOnly;
  saveState();
  renderCountScreen();
}

function expandCountCard(itemId) {
  const restoreFocus = document.activeElement?.matches('.flavor-name, [data-action="expand-card"]');
  drillPathToItem(itemId);
  state.expandedItemId = state.expandedItemId === itemId ? null : itemId;
  saveState();
  renderCountScreen();
  if (restoreFocus) Array.from(document.querySelectorAll('.flavor-name')).find(el => el.dataset.itemId === String(itemId))?.focus();
}

function setItemField(itemId, field, value) {
  saveCountDraft(itemId, field === 'hand' ? 'in_hand' : 'order_qty', Math.max(0, value));
}

function updateItemCount(itemId, field, delta) {
  const entry = state.counts[itemId] || { hand: 0, order: 0, checked: false };
  setItemField(itemId, field, (entry[field] || 0) + delta);
  state.expandedItemId = itemId;
}

function toggleItemChecked(itemId) {
  saveCountDraft(itemId, 'checked', !state.counts[itemId]?.checked);
}

function getBestPrice(prices) {
  const vals = Object.values(prices).filter(v => Number.isFinite(v) && v > 0);
  return vals.length ? Math.min(...vals) : 0;
}

// Price shown on a tile: a supplier best price when one exists, else
// the price Reddy typed in for a scanned product, else "No price yet".
// The typed price never enters Wholesale math (no supplier behind it).
function displayPrice(item) {
  const best = getBestPrice(item.prices || {});
  if (best > 0) return `Best: $${best.toFixed(2)} / box`;
  if (typeof item.userPrice === 'number' && item.userPrice > 0) return `Price: $${item.userPrice.toFixed(2)} / box`;
  return 'No price yet';
}

// True when the product has any price at all: a supplier price from
// the snapshot, or the price Reddy typed in (display-only).
function hasAnyPrice(item) {
  return getBestPrice(item.prices || {}) > 0
    || (typeof item.userPrice === 'number' && item.userPrice > 0);
}

// Count-row price slot: the price with its unit (fix #6), or —
// when the product has no price anywhere — a tappable "No price
// yet" that jumps to the product's Wholesale row (fix #8). Prices
// come from the supplier snapshot and are never typed into the
// matrix; the jump just shows the product's supplier state.
function buildPriceMetaElement(item) {
  if (hasAnyPrice(item)) {
    const sp = document.createElement('span');
    sp.textContent = displayPrice(item);
    return sp;
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'no-price-link';
  btn.dataset.action = 'jump-wholesale';
  btn.dataset.itemId = item.id;
  btn.textContent = 'No price yet ›';
  return btn;
}

// Fix #8: land on this product in the Wholesale matrix — the
// view's own search filters to it, its series is expanded if it
// was collapsed, and its row is highlighted and scrolled to.
function jumpToWholesale(itemId) {
  const found = findCatalogItemById(itemId);
  if (!found) return;
  if (found.series && state.collapsedSeries[found.series.seriesId]) {
    delete state.collapsedSeries[found.series.seriesId];
    saveState();
  }
  document.getElementById('wholesale-search').value = found.item.name;
  switchTab('wholesale');
  requestAnimationFrame(() => {
    const tbody = document.getElementById('supplier-tbody');
    const row = tbody ? [...tbody.rows].find((tr) => tr.dataset.itemId === found.item.id) : null;
    if (row) {
      row.classList.add('row-flash');
      row.scrollIntoView({ block: 'center' });
    }
  });
}

// The barcode that belongs to THIS item: its own approved barcode
// first, else the raw code as scanned for it this session, else a
// code proposed or approved for it in barcode_assignments.
function codeForItem(item) {
  if (item.barcode) return item.barcode;
  if (scannedCodeByItem[item.id]) return scannedCodeByItem[item.id];
  const uuid = productUuidByLegacy[item.id];
  if (uuid && assignmentCodeByProduct[uuid]) return assignmentCodeByProduct[uuid];
  return null;
}

// =========================================================
// COUNT DRILL-DOWN (parked item #1)
// =========================================================
// The path is the single source of truth for which level the
// Count list shows: category -> brand -> series -> flavour rows.
// It persists with the rest of the UI state (saveState), and
// renderCountScreen validates it against the live catalog on
// every render, so a stale segment falls back a level instead
// of rendering a dead end. Navigation never scrolls the page:
// the header above is untouched, only the list and the
// breadcrumb swap — no screen jump.
function categoryOfItem(item) {
  return item.category || 'Disposable Vapes';
}

function currentCountPath() {
  if (!state.countPath) state.countPath = { category: null, brandId: null, seriesId: null };
  return state.countPath;
}

// Categories present in the data, in catalog order, with the
// first product photo in each as the tile cover.
function catalogCategories() {
  const out = [];
  const seen = {};
  CATALOG.forEach(b => b.series.forEach(s => s.items.forEach(it => {
    const name = categoryOfItem(it);
    if (!seen[name]) { seen[name] = { name, itemCount: 0, coverImg: '' }; out.push(seen[name]); }
    seen[name].itemCount++;
    if (!seen[name].coverImg && it.img) seen[name].coverImg = it.img;
  })));
  return out;
}

function brandsInCategory(catName) {
  const out = [];
  CATALOG.forEach(b => {
    let n = 0, img = '';
    b.series.forEach(s => s.items.forEach(it => {
      if (categoryOfItem(it) === catName) { n++; if (!img && it.img) img = it.img; }
    }));
    if (n) out.push({ brand: b, itemCount: n, coverImg: img });
  });
  return out;
}

function seriesInBrandCategory(brand, catName) {
  const out = [];
  brand.series.forEach(s => {
    let n = 0, img = '';
    s.items.forEach(it => {
      if (categoryOfItem(it) === catName) { n++; if (!img && it.img) img = it.img; }
    });
    if (n) out.push({ series: s, itemCount: n, coverImg: img });
  });
  return out;
}

function buildCountTile(name, count, imgUrl, action, key) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'count-tile';
  btn.dataset.action = action;
  btn.dataset.key = key;

  const cover = document.createElement('span');
  cover.className = 'count-tile-cover';
  const noPhoto = document.createElement('span');
  noPhoto.className = 'no-photo';
  noPhoto.textContent = 'No photo';
  cover.appendChild(noPhoto);
  const safeUrl = safeImageUrl(imgUrl);
  if (safeUrl) {
    const img = document.createElement('img');
    img.src = safeUrl;
    img.alt = '';
    img.loading = 'lazy';
    img.addEventListener('error', () => img.remove());
    cover.appendChild(img);
  }

  const nameEl = document.createElement('span');
  nameEl.className = 'count-tile-name';
  nameEl.textContent = name;

  const cntEl = document.createElement('span');
  cntEl.className = 'count-tile-count';
  cntEl.textContent = `${count} items`;

  btn.append(cover, nameEl, cntEl);
  return btn;
}

function drillIntoCategory(name) {
  state.countPath = { category: name, brandId: null, seriesId: null };
  saveState();
  renderCountScreen();
}

function drillIntoBrand(brandId) {
  const path = currentCountPath();
  const b = CATALOG.find(x => x.brandId === brandId);
  if (!b) return;
  let cat = path.category;
  if (!cat || !brandsInCategory(cat).some(x => x.brand.brandId === brandId)) {
    const first = b.series.flatMap(s => s.items)[0];
    cat = first ? categoryOfItem(first) : null;
  }
  state.countPath = { category: cat, brandId, seriesId: null };
  state.selectedBrandId = brandId;
  saveState();
  renderCountScreen();
}

function drillIntoSeries(seriesId) {
  const path = currentCountPath();
  path.seriesId = seriesId;
  saveState();
  renderCountScreen();
}

function drillBack() {
  const path = currentCountPath();
  if (path.seriesId) path.seriesId = null;
  else if (path.brandId) path.brandId = null;
  else if (path.category) path.category = null;
  saveState();
  renderCountScreen();
}

// Breadcrumb tap: 0 = Count root, 1 = category, 2 = brand.
function drillToLevel(level) {
  const path = currentCountPath();
  if (level <= 0) { path.category = null; path.brandId = null; path.seriesId = null; }
  else if (level === 1) { path.brandId = null; path.seriesId = null; }
  else if (level === 2) { path.seriesId = null; }
  saveState();
  renderCountScreen();
}

// Point the path at one item's own series — used by every
// landing that focuses a product (scan match, post-save landing,
// card expand), so the row being focused is the one on screen.
function drillPathToItem(itemId) {
  const f = findCatalogItemById(itemId);
  if (!f) return;
  state.countPath = { category: categoryOfItem(f.item), brandId: f.brand.brandId, seriesId: f.series.seriesId };
  state.selectedBrandId = f.brand.brandId;
}

function renderCountScreen() {
  renderScanResultCard();
  renderPendingReview();
  renderActivityLog();

  // Validate the drill path against the live catalog before
  // anything renders from it.
  const path = currentCountPath();
  const cats = catalogCategories();
  if (path.category && !cats.some(c => c.name === path.category)) {
    path.category = null; path.brandId = null; path.seriesId = null;
  }
  let pathBrand = null, pathSeries = null, pathBrandCount = 0;
  if (path.category && path.brandId) {
    const hit = brandsInCategory(path.category).find(x => x.brand.brandId === path.brandId);
    if (hit) { pathBrand = hit.brand; pathBrandCount = hit.itemCount; }
    else { path.brandId = null; path.seriesId = null; }
  }
  if (pathBrand && path.seriesId) {
    const hitS = seriesInBrandCategory(pathBrand, path.category).find(x => x.series.seriesId === path.seriesId);
    if (hitS) pathSeries = hitS.series;
    else path.seriesId = null;
  }
  if (pathBrand) state.selectedBrandId = pathBrand.brandId;

  document.querySelector('[data-action="toggle-low-stock"]').setAttribute('aria-pressed', String(Boolean(state.lowStockOnly)));
  document.getElementById('low-stock-switch').classList.toggle('on', state.lowStockOnly);

  // Breadcrumb: tappable segments back up the path, plus the
  // current level's product count. The back button mirrors the
  // last segment. Neither moves the page — the header is steady.
  const totalItems = cats.reduce((n, c) => n + c.itemCount, 0);
  const crumbNodes = [];
  const makeCrumbBtn = (level, label) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'crumb-btn';
    b.dataset.action = 'drill-level';
    b.dataset.level = String(level);
    b.textContent = label;
    return b;
  };
  crumbNodes.push(makeCrumbBtn(0, 'Count'));
  let crumbCount = totalItems;
  if (path.category) {
    crumbNodes.push(document.createTextNode(' › '), makeCrumbBtn(1, path.category));
    crumbCount = (cats.find(c => c.name === path.category) || { itemCount: 0 }).itemCount;
  }
  if (pathBrand) {
    crumbNodes.push(document.createTextNode(' › '), makeCrumbBtn(2, pathBrand.brandName));
    crumbCount = pathBrandCount;
  }
  if (pathSeries) {
    const cur = document.createElement('span');
    cur.className = 'crumb-current';
    cur.textContent = pathSeries.seriesName;
    crumbNodes.push(document.createTextNode(' › '), cur);
    crumbCount = pathSeries.items.filter(it => categoryOfItem(it) === path.category).length;
  }
  const cntSpan = document.createElement('span');
  cntSpan.className = 'crumb-count';
  cntSpan.textContent = `· ${crumbCount} items`;
  crumbNodes.push(document.createTextNode(' '), cntSpan);
  document.getElementById('count-breadcrumb').replaceChildren(...crumbNodes);

  const backBtn = document.getElementById('count-back-btn');
  setVisible(backBtn, Boolean(path.category || pathBrand || pathSeries), 'default');

  const container = document.getElementById('count-list-container');
  if (!path.category) {
    const grid = document.createElement('div');
    grid.className = 'count-tile-grid';
    grid.append(...cats.map(c => buildCountTile(c.name, c.itemCount, c.coverImg, 'drill-category', c.name)));
    container.replaceChildren(grid);
  } else if (!pathBrand) {
    const grid = document.createElement('div');
    grid.className = 'count-tile-grid';
    grid.append(...brandsInCategory(path.category).map(x => buildCountTile(x.brand.brandName, x.itemCount, x.coverImg, 'drill-brand', x.brand.brandId)));
    container.replaceChildren(grid);
  } else if (!pathSeries) {
    const grid = document.createElement('div');
    grid.className = 'count-tile-grid';
    grid.append(...seriesInBrandCategory(pathBrand, path.category).map(x => buildCountTile(x.series.seriesName, x.itemCount, x.coverImg, 'drill-series', x.series.seriesId)));
    container.replaceChildren(grid);
  } else {
    const s = pathSeries;
    const filteredItems = s.items.filter((it) => {
      if (categoryOfItem(it) !== path.category) return false;
      const c = state.counts[it.id] || { hand: 0, order: 0 };
      return !state.lowStockOnly || c.hand <= 1;
    });
    if (!filteredItems.length) {
      container.replaceChildren();
    } else {
      const group = document.createElement('div');
      group.className = 'series-group';

      const heading = document.createElement('div');
      heading.className = 'series-heading';
      const headInner = document.createElement('div');
      headInner.textContent = s.seriesName;
      const tag = document.createElement('span');
      tag.className = 'series-count-tag';
      tag.textContent = `${filteredItems.length} items`;
      headInner.appendChild(tag);
      heading.appendChild(headInner);
      group.appendChild(heading);

      filteredItems.forEach((it) => {
        const c = state.counts[it.id] || { hand: 0, order: 0, checked: false };
        const isExpanded = state.expandedItemId === it.id;

        const card = document.createElement('div');
        card.className = `flavor-card${isExpanded ? ' selected' : ''}`;

        const top = document.createElement('div');
        top.className = 'flavor-card-top';
        top.dataset.action = 'expand-card';
        top.dataset.itemId = it.id;
        top.appendChild(buildThumbElement(it.img));

        const info = document.createElement('div');
        info.className = 'flavor-info';
        const nameEl = document.createElement('button');
        nameEl.className = 'flavor-name';
        nameEl.setAttribute('aria-expanded', String(isExpanded));
        nameEl.dataset.itemId = it.id;
        nameEl.type = 'button';
        nameEl.textContent = it.name;
        const meta = document.createElement('div');
        meta.className = 'flavor-meta';
        meta.appendChild(buildPriceMetaElement(it));
        if (it.barcode) {
          const bc = document.createElement('span');
          bc.textContent = `Code ${it.barcode}`;
          meta.appendChild(bc);
        }
        if (c.hand > 0 || c.order > 0) {
          const badge = document.createElement('span');
          badge.className = 'badge-counted';
          badge.textContent = `Hand ${c.hand} · Order ${c.order}`;
          meta.appendChild(badge);
        }
        info.append(nameEl, meta);

        const actionsRight = document.createElement('div');
        actionsRight.className = 'card-actions-right';
        // Clicking the gap inside actionsRight matches 'noop' rather than bubbling to 'expand-card'
        actionsRight.dataset.action = 'noop';
        if (!isExpanded) {
          const addBtn = document.createElement('button');
          addBtn.type = 'button';
          addBtn.className = 'btn-add-pill';
          addBtn.dataset.action = 'update-count';
          addBtn.dataset.itemId = it.id;
          addBtn.dataset.field = 'order';
          addBtn.dataset.delta = '1';
          addBtn.textContent = 'ADD +';
          actionsRight.appendChild(addBtn);
        }
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn-mini-outline';
        editBtn.dataset.action = 'open-edit';
        editBtn.dataset.itemId = it.id;
        editBtn.textContent = 'Edit';
        const chkBtn = document.createElement('button');
        chkBtn.type = 'button';
        chkBtn.className = `btn-check-square${c.checked ? ' done' : ''}`;
        chkBtn.dataset.action = 'toggle-checked';
        chkBtn.dataset.itemId = it.id;
        chkBtn.setAttribute('aria-pressed', String(Boolean(c.checked)));
        chkBtn.setAttribute('aria-label', 'Counted ' + it.name);
        chkBtn.textContent = '✓';
        if (catalogAdmin) actionsRight.appendChild(editBtn);
        actionsRight.appendChild(chkBtn);

        top.append(info, actionsRight);
        card.appendChild(top);

        if (isExpanded) {
          const grid = document.createElement('div');
          grid.className = 'dual-stepper-grid';
          for (const [labelText, fieldName, val] of [
            ['HAND · units', 'hand', c.hand],
            ['ORDER · boxes', 'order', c.order],
          ]) {
            const box = document.createElement('div');
            box.className = 'stepper-box-wrap';
            const lbl = document.createElement('span');
            lbl.className = 'stepper-label';
            lbl.textContent = labelText;
            const pill = document.createElement('div');
            pill.className = 'pill-stepper';
            const minus = document.createElement('button');
            minus.type = 'button';
            minus.dataset.action = 'update-count';
            minus.dataset.itemId = it.id;
            minus.dataset.field = fieldName;
            minus.dataset.delta = '-1';
            minus.textContent = '−';
            const valSpan = document.createElement('span');
            valSpan.textContent = String(val);
            const plus = document.createElement('button');
            plus.type = 'button';
            plus.dataset.action = 'update-count';
            plus.dataset.itemId = it.id;
            plus.dataset.field = fieldName;
            plus.dataset.delta = '1';
            plus.textContent = '+';
            pill.append(minus, valSpan, plus);
            box.append(lbl, pill);
            grid.appendChild(box);
          }
          const doneBtn = document.createElement('button');
          doneBtn.type = 'button';
          doneBtn.className = 'btn-check-square done btn-check-square-lg';
          doneBtn.dataset.action = 'expand-card';
          doneBtn.dataset.itemId = it.id;
          doneBtn.textContent = '✓';
          grid.appendChild(doneBtn);
          card.appendChild(grid);
        }

        group.appendChild(card);
      });

      container.replaceChildren(group);
    }
  }

  // Summary Totals
  let flavoursToOrder = 0;
  let estCost = 0;
  let countedItems = 0;
  let totalInHand = 0;
  CATALOG.forEach(b => b.series.forEach(s => s.items.forEach(it => {
    const c = state.counts[it.id] || { hand: 0, order: 0, checked: false };
    if (c.order > 0) {
      flavoursToOrder++;
      estCost += c.order * getBestPrice(it.prices);
    }
    if (c.checked || c.hand > 0 || c.order > 0) countedItems++;
    totalInHand += c.hand;
  })));

  document.getElementById('count-summary-top').textContent = `${flavoursToOrder} flavours to order · Est. $${estCost.toFixed(2)}`;
  document.getElementById('count-summary-sub').textContent = `${countedItems} counted · ${totalInHand} in hand`;
}

// =========================================================
// 7. WHOLESALE MATRIX & TRI-STATE CHECKBOXES
// =========================================================
function selectSupplierColumn(supplierId) {
  state.selectedSupplierId = state.selectedSupplierId === supplierId ? null : supplierId;
  saveState();
  renderWholesaleTable();
}

function clearSelectedSupplierColumn() {
  state.selectedSupplierId = null;
  saveState();
  renderWholesaleTable();
}

function toggleCollapseSeries(seriesId, trigger) {
  const restoreFocus = trigger && document.activeElement === trigger;
  state.collapsedSeries[seriesId] = !state.collapsedSeries[seriesId];
  saveState();
  renderWholesaleTable();
  if (restoreFocus) Array.from(document.querySelectorAll(".series-toggle"))
    .find(button => button.dataset.seriesId === seriesId)?.focus();
}

function allSeriesHidden() {
  const series = CATALOG.flatMap(b => b.series);
  return series.length > 0 && series.every(s => state.collapsedSeries[s.seriesId]);
}

function toggleCollapseAll() {
  state.collapseAll = !allSeriesHidden();
  CATALOG.forEach(b => b.series.forEach(s => {
    state.collapsedSeries[s.seriesId] = state.collapseAll;
  }));
  document.getElementById('btn-toggle-collapse').textContent = state.collapseAll ? 'SHOW ALL' : 'HIDE ALL';
  saveState();
  renderWholesaleTable();
}

function wholesaleBasket() {
  const scope = currentOrderScope();
  try { return scope ? wholesaleSelections.snapshot(scope) : {}; }
  catch { return {}; }
}

function getWsQty(itemId, supplierId) {
  return wholesaleBasket()[`${itemId}__${supplierId}`]?.qty ?? 0;
}

async function changeWholesaleBasket(update) {
  const scope = currentOrderScope();
  if (!scope) return;
  try {
    await wholesaleSelections.change(scope, basket => {
      if (scope !== currentOrderScope()) return false;
      update(basket);
      return true;
    });
    if (scope === currentOrderScope()) {
      saveState();
      renderWholesaleTable();
    }
  } catch (error) {
    if (scope === currentOrderScope()) alert(error.message || 'Could not save Wholesale selection.');
  }
}

async function importLegacyWholesale() {
  const scope = currentOrderScope();
  if (!scope || !confirm('Move the selections saved before store scoping into ' + activeStore.name + '?')) return;
  try {
    await wholesaleSelections.importLegacy(scope, () => scope === currentOrderScope());
    if (scope === currentOrderScope()) renderWholesaleTable();
  } catch (error) {
    if (scope === currentOrderScope()) alert(error.message || 'Could not import Wholesale selections.');
  }
}

function tapPriceCell(itemId, supplierId) {
  return changeWholesaleBasket(basket => {
    const key = `${itemId}__${supplierId}`;
    const qty = boxQuantity((basket[key]?.qty ?? 0) + 1);
    if (qty && findCatalogItemById(itemId)?.item.prices[supplierId] > 0) {
      wholesaleSelections.set(basket, key, qty);
      state.activeCell = { itemId, supplierId };
    }
  });
}

function adjustActiveCellQty(delta) {
  if (!state.activeCell) return;
  const { itemId, supplierId } = state.activeCell;
  return changeWholesaleBasket(basket => {
    const key = `${itemId}__${supplierId}`;
    const next = Math.max(0, (basket[key]?.qty ?? 0) + delta);
    if (next === 0) {
      wholesaleSelections.set(basket, key, 0);
      state.activeCell = null;
    } else if (boxQuantity(next) && findCatalogItemById(itemId)?.item.prices[supplierId] > 0) {
      wholesaleSelections.set(basket, key, next);
    }
  });
}

function toggleProductForActiveSupplier(itemId) {
  const sid = state.selectedSupplierId;
  if (!sid) return;
  return changeWholesaleBasket(basket => {
    const key = `${itemId}__${sid}`;
    if (findCatalogItemById(itemId)?.item.prices[sid] > 0) {
      wholesaleSelections.set(basket, key, basket[key] ? 0 : 1);
    }
  });
}

function toggleGroupForActiveSupplier(items) {
  const sid = state.selectedSupplierId;
  if (!sid) return;
  const keys = items.filter(it => typeof it.prices[sid] === 'number').map(it => `${it.id}__${sid}`);
  return changeWholesaleBasket(basket => {
    const allSelected = keys.every(key => basket[key]);
    for (const key of keys) wholesaleSelections.set(basket, key, allSelected ? 0 : basket[key]?.qty ?? 1);
  });
}

function toggleSelectAllForSupplier() {
  const allItems = CATALOG.flatMap(b => b.series.flatMap(s => s.items));
  toggleGroupForActiveSupplier(allItems);
}

function renderWholesaleTable() {
  const toggle = document.getElementById('btn-toggle-collapse');
  const hidden = allSeriesHidden();
  toggle.textContent = hidden ? 'SHOW ALL' : 'HIDE ALL';
  toggle.setAttribute('aria-expanded', String(!hidden));
  const queryRaw = (document.getElementById('wholesale-search').value || '').trim();
  const query = queryRaw.toLowerCase();
  // Indexed search: one hit-set for the whole table, so brand / series /
  // flavour / SKU / code all filter the same way.
  const hitIds = query ? new Set(searchCatalogItems(queryRaw, 10000).map(h => h.item.id)) : null;
  const sid = state.selectedSupplierId;
  let hasLegacy = false;
  try { hasLegacy = wholesaleSelections.hasLegacy(); } catch { /* unavailable storage */ }
  setVisible(document.getElementById('import-legacy-wholesale'), hasLegacy);
  const tableEl = document.getElementById('supplier-table');
  tableEl.classList.toggle('show-checkboxes', Boolean(sid));

  const bannerEl = document.getElementById('active-supplier-banner');
  if (sid) {
    const supObj = SUPPLIERS.find(s => s.id === sid);
    const allInStock = CATALOG.flatMap(b => b.series.flatMap(s => s.items)).filter(it => typeof it.prices[sid] === 'number');
    const allChecked = allInStock.length > 0 && allInStock.every(it => getWsQty(it.id, sid) > 0);
    document.getElementById('active-supplier-label').textContent = `Ordering: ${supObj.name}`;
    document.getElementById('btn-select-all-supplier').textContent = allChecked ? 'CLEAR SELECTION' : 'SELECT ALL IN-STOCK';
    bannerEl.classList.add('visible');
  } else {
    bannerEl.classList.remove('visible');
  }

  const qBar = document.getElementById('quick-edit-bar');
  if (state.activeCell) {
    const { itemId, supplierId } = state.activeCell;
    const itemObj = CATALOG.flatMap(b => b.series.flatMap(s => s.items)).find(i => i.id === itemId);
    const supObj = SUPPLIERS.find(s => s.id === supplierId);
    const qty = getWsQty(itemId, supplierId);
    if (itemObj?.prices[supplierId] > 0 && supObj && qty > 0) {
      document.getElementById('quick-edit-title').textContent = `${itemObj.name} (${supObj.name})`;
      document.getElementById('quick-edit-qty').textContent = qty + (qty === 1 ? ' box' : ' boxes');
      qBar.classList.add('visible');
    } else {
      qBar.classList.remove('visible');
    }
  } else {
    qBar.classList.remove('visible');
  }

  const theadEl = document.getElementById('supplier-thead');
  const headTr = document.createElement('tr');
  const thFirst = document.createElement('th');
  thFirst.className = 'sticky-col';
  thFirst.textContent = 'Brand / Product';
  headTr.appendChild(thFirst);
  SUPPLIERS.forEach((s) => {
    const th = document.createElement('th');
    if (s.id === sid) th.className = 'col-selected';
    th.dataset.action = 'select-supplier-col';
    th.dataset.supplierId = s.id;
    th.textContent = s.id === sid ? `${s.name} ✓` : s.name;
    headTr.appendChild(th);
  });
  theadEl.replaceChildren(headTr);

  const tbodyEl = document.getElementById('supplier-tbody');
  tbodyEl.replaceChildren();

  CATALOG.forEach((brand) => {
    const brandItems = brand.series.flatMap(s => s.items).filter(it => !hitIds || hitIds.has(it.id));
    if (!brandItems.length) return;

    const bTr = document.createElement('tr');
    bTr.className = 'row-brand';
    const bTd = document.createElement('td');
    bTd.className = 'sticky-col';
    const bFlex = document.createElement('div');
    bFlex.className = 'sticky-label-flex';
    const bChk = document.createElement('input');
    bChk.type = 'checkbox';
      bChk.setAttribute('aria-label', 'Select ' + brand.brandName);
    bChk.className = 'tri-checkbox';
    const bSpan = document.createElement('span');
    bSpan.textContent = brand.brandName;
    bFlex.append(bChk, bSpan);
    bTd.appendChild(bFlex);
    bTr.appendChild(bTd);
    SUPPLIERS.forEach((s) => {
      const td = document.createElement('td');
      if (s.id === sid) td.className = 'col-selected-cell';
      bTr.appendChild(td);
    });
    tbodyEl.appendChild(bTr);

    if (sid) {
      const inStock = brandItems.filter(it => typeof it.prices[sid] === 'number');
      const selCount = inStock.filter(it => getWsQty(it.id, sid) > 0).length;
      bChk.disabled = inStock.length === 0;
      bChk.checked = inStock.length > 0 && selCount === inStock.length;
      bChk.indeterminate = selCount > 0 && selCount < inStock.length;
      bChk.addEventListener('change', () => toggleGroupForActiveSupplier(brandItems));
    }

    brand.series.forEach((series) => {
      const seriesItems = series.items.filter(it => !hitIds || hitIds.has(it.id));
      if (!seriesItems.length) return;

      const isCollapsed = Boolean(state.collapsedSeries[series.seriesId]);

      const sTr = document.createElement('tr');
      sTr.className = 'row-series';
      const sTd = document.createElement('td');
      sTd.className = 'sticky-col';
      sTd.dataset.action = 'toggle-collapse-series';
      sTd.dataset.seriesId = series.seriesId;
      const sFlex = document.createElement('div');
      sFlex.className = 'sticky-label-flex';
      const sChk = document.createElement('input');
      sChk.type = 'checkbox';
      sChk.setAttribute('aria-label', 'Select ' + series.seriesName);
      sChk.className = 'tri-checkbox';
      // Mark checkbox 'noop' for click delegation so clicking it doesn't toggle series collapse
      sChk.dataset.action = 'noop';
      const sSpan = document.createElement('button');
      sSpan.type = 'button';
      sSpan.className = 'series-toggle';
      sSpan.dataset.seriesId = series.seriesId;
      sSpan.setAttribute('aria-expanded', String(!isCollapsed));
      sSpan.textContent = `${isCollapsed ? '▸' : '▾'} ${series.seriesName}`;
      sFlex.append(sChk, sSpan);
      sTd.appendChild(sFlex);
      sTr.appendChild(sTd);

      SUPPLIERS.forEach((s) => {
        const prices = seriesItems.map(it => it.prices[s.id]).filter(p => typeof p === 'number');
        const subTotal = seriesItems.reduce((sum, it) => sum + BigInt(getWsQty(it.id, s.id)) * BigInt(priceInCents(it.prices[s.id]) ?? 0), 0n);
        const td = document.createElement('td');
        td.className = `price-cell${s.id === sid ? ' col-selected-cell' : ''}`;
        td.dataset.action = 'toggle-collapse-series';
        td.dataset.seriesId = series.seriesId;
        if (isCollapsed && prices.length) {
          const minP = Math.min(...prices);
          const maxP = Math.max(...prices);
          const rangeStr = minP === maxP ? `$${minP.toFixed(2)}` : `$${minP.toFixed(2)}–$${maxP.toFixed(2)}`;
          const pv = document.createElement('span');
          pv.className = 'price-val';
          pv.textContent = rangeStr;
          td.appendChild(pv);
          if (subTotal > 0) {
            const qb = document.createElement('span');
            qb.className = 'qty-badge';
            qb.textContent = `$${formatCents(subTotal)}`;
            td.appendChild(qb);
          }
        } else if (subTotal > 0) {
          const qb = document.createElement('span');
          qb.className = 'qty-badge';
          qb.textContent = `$${formatCents(subTotal)}`;
          td.appendChild(qb);
        } else {
          td.textContent = '—';
        }
        sTr.appendChild(td);
      });
      tbodyEl.appendChild(sTr);

      if (sid) {
        const inStock = seriesItems.filter(it => typeof it.prices[sid] === 'number');
        const selCount = inStock.filter(it => getWsQty(it.id, sid) > 0).length;
        sChk.disabled = inStock.length === 0;
        sChk.checked = inStock.length > 0 && selCount === inStock.length;
        sChk.indeterminate = selCount > 0 && selCount < inStock.length;
        sChk.addEventListener('change', () => toggleGroupForActiveSupplier(seriesItems));
      }

      if (isCollapsed) return;

      seriesItems.forEach((item) => {
        const bestP = getBestPrice(item.prices);
        const pTr = document.createElement('tr');
        pTr.dataset.itemId = item.id;
        const isCheckedForSid = sid ? getWsQty(item.id, sid) > 0 : false;
        const isOosForSid = sid ? typeof item.prices[sid] !== 'number' : false;

        const pTd = document.createElement('td');
        pTd.className = 'sticky-col';
        const pFlex = document.createElement('div');
        pFlex.className = 'sticky-label-flex';
        const pChk = document.createElement('input');
        pChk.type = 'checkbox';
      pChk.setAttribute('aria-label', 'Select ' + item.name);
        pChk.className = 'tri-checkbox';
        pChk.checked = isCheckedForSid;
        pChk.disabled = isOosForSid;
        pChk.dataset.action = 'toggle-product-supplier';
        pChk.dataset.itemId = item.id;
        const pName = document.createElement('span');
        pName.className = 'product-name-text';
        pName.textContent = item.name;
        pFlex.append(pChk, pName);
        pTd.appendChild(pFlex);
        pTr.appendChild(pTd);

        SUPPLIERS.forEach((s) => {
          const p = item.prices[s.id];
          const qty = getWsQty(item.id, s.id);
          const isActiveCell = state.activeCell && state.activeCell.itemId === item.id && state.activeCell.supplierId === s.id;
          const colClass = s.id === sid ? 'col-selected-cell' : '';
          const td = document.createElement('td');

          if (typeof p !== 'number') {
            td.className = `price-cell oos ${colClass}`.trim();
            if (item.stock && item.stock[s.id] === 'OUT') {
              td.title = item.snapshots[s.id] ? 'Out of stock on ' + item.snapshots[s.id] : 'Out of stock';
              const rp = item.ref ? item.ref[s.id] : null;
              if (rp != null) {
                const sp = document.createElement('span');
                sp.className = 'out-ref';
                sp.textContent = `OUT · $${rp.toFixed(2)}`;
                td.appendChild(sp);
              } else {
                td.textContent = 'OUT';
              }
            } else {
              td.title = item.snapshots[s.id] ? 'No valid price on ' + item.snapshots[s.id] : 'No supplier snapshot';
              td.textContent = '—';
            }
          } else {
            td.className = `price-cell ${colClass} ${isActiveCell ? 'cell-active' : ''}`.trim();
            td.dataset.action = 'tap-price-cell';
            td.tabIndex = 0;
            td.setAttribute('role', 'button');
            td.setAttribute('aria-label', 'Add box of ' + item.name + ' from ' + s.name + ', $' + p.toFixed(2) + ', ' + getWsQty(item.id, s.id) + ' selected');
            td.addEventListener('keydown', event => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              if (!event.repeat) void Promise.resolve(tapPriceCell(item.id, s.id)).then(() => {
                Array.from(document.querySelectorAll('[data-action="tap-price-cell"]')).find(cell =>
                  cell.dataset.itemId === String(item.id) && cell.dataset.supplierId === String(s.id))?.focus();
              });
            });
            td.dataset.itemId = item.id;
            td.dataset.supplierId = s.id;
            td.title = [item.snapshots[s.id], item.packSize && item.packSize + ' units per box'].filter(Boolean).join(' · ');
            const pv = document.createElement('span');
            pv.className = 'price-val';
            pv.textContent = `$${p.toFixed(2)}`;
            td.appendChild(pv);
            if (p === bestP) {
              const bt = document.createElement('span');
              bt.className = 'best-tag';
              bt.textContent = 'BEST';
              td.appendChild(bt);
            }
            if (item.stock && item.stock[s.id] === 'LOW') {
              const lt = document.createElement('span');
              lt.className = 'low-tag';
              lt.textContent = 'LOW';
              td.appendChild(lt);
            }
            if (qty > 0) {
              const qb = document.createElement('span');
              qb.className = 'qty-badge';
              qb.textContent = `×${qty}`;
              td.appendChild(qb);
            }
          }
          pTr.appendChild(td);
        });

        tbodyEl.appendChild(pTr);
      });
    });
  });

  updateWholesaleFooter();
}

function updateWholesaleSnapshotNote() {
  const suppliers = state.selectedSupplierId ? [state.selectedSupplierId] : SUPPLIERS.map(s => s.id);
  const dates = [...new Set(CATALOG.flatMap(b => b.series.flatMap(s => s.items.flatMap(
    it => suppliers.map(id => it.snapshots[id]).filter(Boolean)))))].sort();
  const range = dates.length > 1 ? dates[0] + ' to ' + dates.at(-1) : dates[0];
  document.getElementById('wholesale-snapshot-note').textContent =
    range ? 'Prices per box · snapshots ' + range + ' · stock is not live' : 'Prices per box · no stock snapshots';
}

function updateWholesaleFooter() {
  const sid = state.selectedSupplierId;
  updateWholesaleSnapshotNote();
  const { lines, grandTotal } = buildOrderSummaryData();
  const items = lines.flatMap(group => group.items);
  const totalBoxes = items.reduce((sum, item) => sum + BigInt(item.qty), 0n);
  const knownUnits = items.reduce((sum, item) => sum + (item.units ?? 0n), 0n);
  const units = items.some(item => item.units === null) ? 'unit total incomplete' : knownUnits + ' units';
  const summary = totalBoxes + ' boxes · ' + units + ' · ' + items.length + ' lines';

  if (sid) {
    const supName = SUPPLIERS.find(s => s.id === sid).name;
    document.getElementById('ws-summary-top').textContent = `${supName}: $${formatCents(grandTotal)}`;
    document.getElementById('ws-summary-sub').textContent = summary;
    document.getElementById('btn-open-dispatch').textContent = `Review ${supName} Order →`;
  } else {
    document.getElementById('ws-summary-top').textContent = `All Suppliers: $${formatCents(grandTotal)}`;
    document.getElementById('ws-summary-sub').textContent = summary;
    document.getElementById('btn-open-dispatch').textContent = `Review Order →`;
  }
}

// =========================================================
// 8. PURCHASE ORDER DISPATCH MODAL
// =========================================================
function buildOrderSummaryData(readQuantity = getWsQty) {
  const sid = state.selectedSupplierId;
  const targetSuppliers = sid ? SUPPLIERS.filter(s => s.id === sid) : SUPPLIERS;
  const lines = [];
  let grandTotal = 0n;

  targetSuppliers.forEach(sup => {
    const supItems = [];
    CATALOG.forEach(b => b.series.forEach(s => s.items.forEach(it => {
      const qty = readQuantity(it.id, sup.id);
      const cents = priceInCents(it.prices[sup.id]);
      if (qty > 0 && cents !== null) {
        const sub = BigInt(qty) * BigInt(cents);
        grandTotal += sub;
        supItems.push({
          supplier: sup.name,
          brand: b.brandName,
          series: s.seriesName,
          flavor: it.name,
          qty,
          unitPrice: cents,
          units: it.packSize ? BigInt(qty) * BigInt(it.packSize) : null,
          packSize: it.packSize,
          snapshotDate: it.snapshots[sup.id],
          productId: productUuidByLegacy[it.id],
          supplierId: it.supplierIds?.[sup.id],
          subtotal: sub
        });
      }
    })));
    if (supItems.length) lines.push({ supplier: sup.name, supplierKey: sup.id, items: supItems });
  });

  return { lines, grandTotal };
}

let purchaseOrderView = null;
let purchaseOrderBusy = false;
let purchaseOrderLoad = 0;

function openDispatchModal() {
  purchaseOrderView = null;
  const { lines, grandTotal } = buildOrderSummaryData();
  renderOrderSummary(lines, grandTotal);
  const actions = document.getElementById('po-draft-actions');
  document.getElementById('po-status').textContent = '';
  actions.replaceChildren(...lines.map(group => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'header-action-btn';
    button.textContent = 'Save ' + group.supplier + ' draft';
    button.dataset.action = 'save-purchase-order';
    button.dataset.supplierId = group.supplierKey;
    return button;
  }));
  document.getElementById('dispatch-modal').classList.add('open');
  void loadPurchaseOrders();
}

function renderOrderSummary(lines, grandTotal) {
  const titleEl = document.getElementById('dispatch-modal-title');
  const boxEl = document.getElementById('po-preview-text');

  if (!lines.length) {
    titleEl.textContent = 'Purchase Order Summary';
    boxEl.textContent = 'No items selected yet. Tap any in-stock price cell or select a supplier column to build your order.';
  } else {
    titleEl.textContent = lines.length === 1 ? `PO: ${lines[0].supplier}` : 'Multi-Supplier PO Summary';
    const formatted = lines.map(group => {
      const groupSum = group.items.some(item => item.subtotal === null) ? null : group.items.reduce((a, b) => a + b.subtotal, 0n);
      const rows = group.items.map(i => {
        const name = [i.brand, i.series, i.flavor].filter(Boolean).join(' · ');
        const cost = i.unitPrice === null ? 'price unavailable' : `$${formatCents(i.unitPrice)} per box = $${formatCents(i.subtotal)}`;
        return `• ${name}: ${i.qty} boxes · ${cost}`;
      }).join('\n');
      return `=== ${group.supplier} (${groupSum === null ? 'total unavailable' : '$' + formatCents(groupSum)}) ===\n${rows}`;
    }).join('\n\n');
    boxEl.textContent = `${formatted}\n\nTOTAL ORDER: ${grandTotal === null ? 'unavailable' : '$' + formatCents(grandTotal)}`;
  }
}

function currentOrderScope() {
  return appReady && !switchingStore && auth.current && activeStore
    ? JSON.stringify([auth.current.user.id, activeStore.id]) : null;
}

async function loadPurchaseOrders() {
  const generation = ++purchaseOrderLoad;
  const scope = currentOrderScope();
  if (!scope) return;
  const list = document.getElementById('po-saved-orders');
  list.replaceChildren();
  try {
    const rows = await sbRest('orders?select=id,store_id,status,supplier_name,supplier_id,created_at,creator_id' +
      '&store_id=eq.' + encodeURIComponent(activeStore.id) + '&order=created_at.desc,id.desc&limit=25');
    if (scope !== currentOrderScope() || generation !== purchaseOrderLoad) return;
    for (const order of rows) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'header-action-btn';
      button.textContent = (order.supplier_name || 'Order') + ' · ' + order.status + ' · ' + order.created_at.slice(0, 10);
      button.addEventListener('click', () => void viewPurchaseOrder(order, scope));
      list.append(button);
    }
  } catch {
    if (scope === currentOrderScope() && generation === purchaseOrderLoad) {
      list.textContent = 'Saved orders unavailable. Use Reload to try again.';
    }
  }
}

async function viewPurchaseOrder(order, scope) {
  if (scope !== currentOrderScope() || purchaseOrderBusy) return;
  const view = purchaseOrderLoad;
  purchaseOrderBusy = true;
  const status = document.getElementById('po-status');
  try {
    const rows = await sbSelectAll('order_lines?select=product_id,product_name,boxes,price_per_box,pack_size,snapshot_date' +
      '&order_id=eq.' + encodeURIComponent(order.id) + '&order=product_id');
    if (scope !== currentOrderScope() || view !== purchaseOrderLoad) return;
    const supplier = order.supplier_name || 'Saved order';
    const items = rows.map(row => {
      const unitPrice = priceInCents(row.price_per_box);
      const packSize = unitsPerBox(row.pack_size);
      return {
        supplier, brand: '', series: '', flavor: row.product_name || productNameForUuid(row.product_id),
        qty: row.boxes, packSize, units: packSize ? BigInt(row.boxes) * BigInt(packSize) : null,
        unitPrice, subtotal: unitPrice === null ? null : BigInt(unitPrice) * BigInt(row.boxes),
        snapshotDate: row.snapshot_date
      };
    });
    const total = items.some(item => item.subtotal === null) ? null : items.reduce((sum, item) => sum + item.subtotal, 0n);
    purchaseOrderView = { scope, lines: [{ supplier, items }], grandTotal: total };
    renderOrderSummary(purchaseOrderView.lines, total);
    status.textContent = 'Saved order · ' + order.status;
    const owner = activeStore.role === 'owner';
    const actions = [];
    if (order.status === 'draft') {
      if (owner) actions.push(['sent', 'Mark sent']);
      if (owner || order.creator_id === auth.current.user.id) actions.push(['cancelled', 'Cancel draft']);
    }
    if (order.status === 'sent' && owner) actions.push(['received', 'Mark received']);
    document.getElementById('po-draft-actions').replaceChildren(...actions.map(([next, label]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'header-action-btn';
      button.textContent = label;
      button.addEventListener('click', () => void changePurchaseOrderStatus(order, next, scope));
      return button;
    }));
  } catch {
    if (scope === currentOrderScope()) status.textContent = 'Could not load this order.';
  } finally { purchaseOrderBusy = false; }
}

async function savePurchaseOrder(supplierKey) {
  const scope = currentOrderScope();
  if (!scope || purchaseOrderBusy) return;
  const basket = wholesaleBasket();
  const group = buildOrderSummaryData((item, supplier) => basket[`${item}__${supplier}`]?.qty ?? 0)
    .lines.find(line => line.supplierKey === supplierKey);
  if (!group) return;
  const view = purchaseOrderLoad;
  const supplier = group.items[0].supplierId;
  const store = activeStore.id;
  const entries = group.items.map(item => {
    const key = legacyByProductUuid[item.productId] + '__' + supplierKey;
    return {
      line: {
        product_id: item.productId, boxes: item.qty, price_cents: item.unitPrice,
        snapshot_date: item.snapshotDate, pack_size: item.packSize
      },
      key,
      revision: basket[key]?.revision
    };
  }).sort((a, b) => String(a.line.product_id).localeCompare(String(b.line.product_id)));
  const lines = entries.map(entry => entry.line);
  const status = document.getElementById('po-status');
  if (!Number.isInteger(supplier) || lines.some(line => !line.product_id || !line.pack_size || !line.snapshot_date)) {
    status.textContent = 'This draft needs a valid supplier, pack size and pricing snapshot for every line.';
    return;
  }
  purchaseOrderBusy = true;
  try {
    const selections = entries.map(({ key, line, revision }) => [key, { qty: line.boxes, revision }]);
    const revisions = entries.map(entry => entry.revision);
    // The legacy payload kept an outstanding retry ID without revisions.
    const signature = JSON.stringify(revisions.every(value => value === null)
      ? [scope, supplier, lines] : [scope, supplier, lines, revisions]);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(signature));
    const requestKey = 'puffbuddy:po-request:' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    if (scope !== currentOrderScope()) return;
    const save = async () => {
      if (scope !== currentOrderScope()) return;
      const storedBasket = wholesaleSelections.snapshot(scope);
      if (selections.some(([key, expected]) => !wholesaleSelections.matches(storedBasket[key], expected))) {
        status.textContent = 'The saved basket changed in another tab. Reload before saving.';
        return;
      }
      const id = localStorage.getItem(requestKey) || crypto.randomUUID();
      localStorage.setItem(requestKey, id);
      const saved = await sbRest('rpc/create_purchase_order', { method: 'POST', body: {
        p_order: id, p_store: store, p_supplier: supplier, p_lines: lines
      } });
      if (saved !== id) throw new Error('No order confirmation');
      if (scope !== currentOrderScope()) return;
      // Apply confirmation to the latest stored basket under the same lock as edits.
      await wholesaleSelections.acknowledge(scope, selections);
      localStorage.removeItem(requestKey);
      if (scope !== currentOrderScope()) return;
      renderWholesaleTable();
      if (view === purchaseOrderLoad && document.getElementById('dispatch-modal').classList.contains('open')) {
        openDispatchModal();
        status.textContent = 'Draft saved. Open it under Saved orders.';
      }
    };
    if (!navigator.locks?.request) throw new Error('Order synchronization unavailable');
    await navigator.locks.request('puffbuddy:po-save:' + JSON.stringify([scope, supplier]), save);
  } catch {
    if (scope === currentOrderScope()) status.textContent = 'Draft save was not confirmed. Check Saved orders before retrying.';
  } finally { purchaseOrderBusy = false; }
}

async function changePurchaseOrderStatus(order, next, scope) {
  if (scope !== currentOrderScope() || purchaseOrderBusy) return;
  const message = next === 'sent' ? 'Mark this order sent? This records the status only. Send the order to the supplier separately.'
    : 'Mark this order ' + next + '?';
  if (!confirm(message)) return;
  purchaseOrderBusy = true;
  try {
    const result = await sbRest('rpc/transition_purchase_order', { method: 'POST', body: {
      p_store: order.store_id, p_order: order.id, p_status: next
    } });
    if (result !== next) throw new Error('No order confirmation');
    if (scope !== currentOrderScope()) return;
    purchaseOrderBusy = false;
    await viewPurchaseOrder({ ...order, status: result }, scope);
    void loadPurchaseOrders();
  } catch {
    if (scope === currentOrderScope()) document.getElementById('po-status').textContent =
      'Status change was not confirmed. Reload saved orders to check.';
  } finally { purchaseOrderBusy = false; }
}

function closeDispatchModal(e) {
  if (!e || e.target.id === 'dispatch-modal') {
    purchaseOrderView = null;
    purchaseOrderLoad++;
    document.getElementById('dispatch-modal').classList.remove('open');
  }
}

function copyOrderText() {
  if (purchaseOrderView && purchaseOrderView.scope !== currentOrderScope()) return;
  const text = document.getElementById('po-preview-text').textContent;
  Promise.resolve().then(() => navigator.clipboard.writeText(text))
    .then(() => alert('Purchase order text copied to clipboard!'))
    .catch(() => {
      if (document.getElementById('dispatch-modal').classList.contains('open') &&
          document.getElementById('po-preview-text').textContent === text) {
        window.prompt('Copy this purchase order manually', text);
      }
    });
}

function downloadOrderCSV() {
  if (purchaseOrderView && purchaseOrderView.scope !== currentOrderScope()) return;
  const { lines } = purchaseOrderView || buildOrderSummaryData();
  const csvRows = [['Supplier', 'Brand', 'Series', 'Flavor', 'Boxes', 'Units per Box', 'Units', 'Price per Box', 'Subtotal', 'Snapshot Date']];
  lines.forEach(g => g.items.forEach(i => {
    csvRows.push([g.supplier, i.brand, i.series, i.flavor, i.qty, i.packSize ?? '', i.units ?? '', i.unitPrice === null ? '' : formatCents(i.unitPrice), i.subtotal === null ? '' : formatCents(i.subtotal), i.snapshotDate ?? '']);
  }));
  const csvContent = orderCSV(csvRows);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `puffbuddy_po_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  try { a.click(); } finally {
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}

// Boot (Round 3): the scanner listeners arm immediately; everything
// else waits behind the sign-in gate — bootApp (section 0) restores
// the session, loads the catalog + counts from Supabase, and only
// then renders. No data is fetched while signed out.
// =========================================================
// 9. WP-03 CSP-SAFE STATIC & DELEGATED EVENT LISTENERS
// =========================================================
function initStaticAndDelegatedListeners() {
  // Static form/input listeners
  const authForm = document.getElementById('auth-form');
  if (authForm) authForm.addEventListener('submit', (e) => submitSignIn(e));

  const wsSearch = document.getElementById('wholesale-search');
  if (wsSearch) wsSearch.addEventListener('input', () => renderWholesaleTable());

  const editBrand = document.getElementById('edit-brand');
  if (editBrand) editBrand.addEventListener('change', () => syncEditBrandCustom());

  for (const id of ['edit-photo-camera', 'edit-photo-library']) {
    const fileInput = document.getElementById(id);
    if (fileInput) {
      fileInput.addEventListener('change', (e) => {
        const input = e.currentTarget;
        if (input.files && input.files[0]) handleEditPhotoFile(input.files[0]);
        input.value = '';
      });
    }
  }

  // Delegated change handlers (pending rename input & wholesale product checkboxes)
  document.addEventListener('change', (e) => {
    const target = e.target;
    if (!(target instanceof HTMLElement)) return;
    const action = target.dataset.action;
    if (action === 'rename-pending') {
      renamePendingItem(target.dataset.id, target.value);
    } else if (action === 'toggle-product-supplier') {
      toggleProductForActiveSupplier(target.dataset.itemId);
    }
  });

  // Delegated click handler for all static & dynamic data-action controls
  // NOTE: Never call stopPropagation() on #dispatch-modal-sheet; instead,
  // closeDispatchModal(e) checks e.target.id === 'dispatch-modal' so clicks inside
  // the sheet still bubble to document and activate buttons cleanly.
  document.addEventListener('click', (e) => {
    const rawTarget = e.target instanceof Element ? e.target : null;
    if (!rawTarget) return;
    const el = rawTarget.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;

    switch (action) {
      case 'noop': break;
      case 'retry-load-data': retryLoadData(); break;
      case 'sign-out': signOut(); break;
      case 'pick-store': pickStore(el.dataset.storeId); break;
      case 'switch-store': switchStore(el.dataset.storeId); break;
      case 'retry-sync-counts': retrySyncCounts(); break;
      case 'switch-tab': switchTab(el.dataset.tab); break;
      case 'open-new-entry': openNewEntryFromSheet(); break;
      case 'show-assign-view': showAssignView(); break;
      case 'ignore-scanned-code': ignoreScannedCode(); break;
      case 'cancel-learn': cancelLearn(); break;
      case 'learn-code': learnCodeForItem(el.dataset.itemId); break;
      case 'toggle-pending-list': togglePendingList(); break;
      case 'close-pending-list': closePendingList(); break;
      case 'toggle-set-aside': toggleSetAside(); break;
      case 'edit-pending': openEditSheet(el.dataset.id); break;
      case 'approve-pending': approvePendingItem(el.dataset.id); break;
      case 'remove-pending': removePendingItem(el.dataset.id); break;
      case 'approve-assignment': approveAssignment(el.dataset.id); break;
      case 'reject-assignment': rejectAssignment(el.dataset.id); break;
      case 'restore-set-aside': restoreSetAsideItem(el.dataset.id); break;
      case 'open-edit-from-tile': openEditSheetFromTile(); break;
      case 'dismiss-scan-card': dismissScanCard(); break;
      case 'scan-next-from-tile': scanNextFromTile(); break;
      case 'drill-back': drillBack(); break;
      case 'drill-level': drillToLevel(Number(el.dataset.level)); break;
      case 'drill-category': drillIntoCategory(el.dataset.key); break;
      case 'drill-brand': drillIntoBrand(el.dataset.key); break;
      case 'drill-series': drillIntoSeries(el.dataset.key); break;
      case 'expand-card': expandCountCard(el.dataset.itemId); break;
      case 'update-count':
        updateItemCount(el.dataset.itemId, el.dataset.field, Number(el.dataset.delta));
        break;
      case 'open-edit':
        openEditSheet(el.dataset.itemId);
        break;
      case 'toggle-checked':
        toggleItemChecked(el.dataset.itemId);
        break;
      case 'jump-wholesale':
        jumpToWholesale(el.dataset.itemId);
        break;
      case 'toggle-low-stock': toggleLowStock(); break;
      case 'toggle-activity-log': toggleActivityLog(); break;
      case 'toggle-collapse-all': toggleCollapseAll(); break;
      case 'toggle-select-all-supplier': toggleSelectAllForSupplier(); break;
      case 'clear-selected-supplier': clearSelectedSupplierColumn(); break;
      case 'adjust-active-cell': adjustActiveCellQty(Number(el.dataset.delta)); break;
      case 'select-supplier-col': selectSupplierColumn(el.dataset.supplierId); break;
      case 'toggle-collapse-series': toggleCollapseSeries(el.dataset.seriesId, rawTarget.closest(".series-toggle")); break;
      case 'tap-price-cell': tapPriceCell(el.dataset.itemId, el.dataset.supplierId); break;
      case 'open-dispatch-modal': openDispatchModal(); break;
      case 'close-dispatch-backdrop': closeDispatchModal(e); break;
      case 'close-dispatch-modal': closeDispatchModal(); break;
      case 'save-purchase-order': void savePurchaseOrder(el.dataset.supplierId); break;
      case 'import-legacy-wholesale': importLegacyWholesale(); break;
      case 'reload-saved-orders': void loadPurchaseOrders(); break;
      case 'copy-order-text': copyOrderText(); break;
      case 'download-order-csv': downloadOrderCSV(); break;
      case 'clear-local-preferences': clearLocalPreferences(); break;
      case 'cancel-new-product': cancelNewProductPage(); break;
      case 'toggle-editor-scan': toggleEditorScan(); break;
      case 'clear-editor-code': clearEditorCode(); break;
      case 'confirm-code-move': confirmCodeMove(); break;
      case 'cancel-code-move': cancelCodeMove(); break;
      case 'trigger-photo-camera': document.getElementById('edit-photo-camera')?.click(); break;
      case 'trigger-photo-library': document.getElementById('edit-photo-library')?.click(); break;
      case 'remove-edit-photo': removeEditPhoto(); break;
      case 'save-edit-sheet': saveEditSheet(); break;
      case 'close-edit-sheet': closeEditSheet(); break;
      default: break;
    }
  });
}

initStaticAndDelegatedListeners();
initScannerListeners();
bootApp();
