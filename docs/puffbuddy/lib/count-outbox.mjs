// One immutable entry per key avoids read/modify/write loss across tabs.
export function createCountOutbox(storage = () => localStorage, snapshot = area => Object.keys(area)) {
  const prefix = (account, store) => 'puffbuddy:count:v1:' + account + ':' + store + ':';
  const keyFor = row => prefix(row.account,row.store) + (row.slot || row.id);
  function list(account, store) {
    const area = storage();
    const scope = prefix(account, store);
    const rows = [];
    for (const key of snapshot(area)) {
      if (!key?.startsWith(scope)) continue;
      const raw = area.getItem(key);
      if (raw === null) continue;
      const row = JSON.parse(raw);
      if (row.account !== account || row.store !== store || key !== keyFor(row) ||
          !Number.isSafeInteger(row.version) || row.version < 0 ||
          !['in_hand','order_qty','checked'].includes(row.field)) throw Error('Invalid saved count draft');
      rows.push(row);
    }
    return rows.sort((a,b) => a.version - b.version || a.id.localeCompare(b.id));
  }
  function append(row) {
    storage().setItem(keyFor(row), JSON.stringify(row));
  }
  function replace(row, updates) {
    const area = storage(), key = keyFor(row), raw = area.getItem(key);
    if (!raw || JSON.parse(raw).id !== row.id) return null;
    const revised = { ...row, ...updates, slot: row.slot || row.id };
    area.setItem(key, JSON.stringify(revised));
    return revised;
  }
  function remove(row) {
    const area = storage(), key = keyFor(row), raw = area.getItem(key);
    if (raw && JSON.parse(raw).id === row.id) area.removeItem(key);
  }
  return { list, append, replace, remove };
}
