export function orderCSV(rows) {
  return rows.map(row => row.map(value => {
    let cell = String(value ?? '');
    if (/^[\s\u0000-\u001f]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(cell)) cell = "'" + cell;
    return '"' + cell.replaceAll('"', '""') + '"';
  }).join(',')).join('\r\n') + '\r\n';
}

export async function saveCatalogPhoto(raw, { validate, auth, origin, apiKey, send = fetch }) {
  if (!raw) return null;
  const safe = validate(raw);
  if (!safe) throw new Error('Choose a valid product image.');
  if (!safe.startsWith('data:')) return safe;
  const prefix = 'data:image/jpeg;base64,';
  if (!safe.startsWith(prefix)) throw new Error('Choose the photo again.');
  const bytes = Uint8Array.from(atob(safe.slice(prefix.length)), c => c.charCodeAt(0));
  if (bytes.length < 4 || bytes.length > 10485760 || bytes[0] !== 255 || bytes[1] !== 216 ||
      bytes.at(-2) !== 255 || bytes.at(-1) !== 217) throw new Error('Could not read the JPEG.');
  const key = 'puffbuddy-product-images/catalog/' + crypto.randomUUID() + '.jpg';
  const base = origin + '/storage/v1/object/';
  const url = validate(base + 'public/' + key);
  if (!url) throw new Error('Photo storage is unavailable.');
  const result = await auth.authorized(async access => {
    const response = await send(base + key, {
      method: 'POST', redirect: 'error', body: bytes,
      headers: { apikey: apiKey, Authorization: 'Bearer ' + access,
        'Content-Type': 'image/jpeg', 'x-upsert': 'false' }
    });
    return { status: response.status, ok: response.ok };
  });
  if (!result.ok) throw new Error('Photo upload failed. Your edits are still here.');
  return url;
}
