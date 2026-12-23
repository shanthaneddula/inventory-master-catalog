// One context owns one login. A different login requires a fresh application
// document so outstanding work can never continue with another user's token.
const changed = () => new Error('Session changed. Sign in again.');
const temporary = () => new Error('Cannot verify session. Check your connection and retry.');
const reauthenticate = () => new Error('Cannot verify the refresh outcome. Sign out and sign in again. Unsaved counts are kept.');
const token = value => typeof value === 'string' && /^\S+$/.test(value);

function normalize(data, previous, now, stored = false) {
  const refresh = data?.refresh_token;
  const expires = data?.expires_at ?? (!stored && Number.isFinite(data?.expires_in)
    ? Math.floor(now() / 1000) + data.expires_in : null);
  if (!token(data?.access_token) || !token(refresh) || !token(data?.user?.id) ||
      !Number.isSafeInteger(expires) || expires <= 0 ||
      (previous && previous.user.id !== data.user.id)) return null;
  return {
    access_token: data.access_token, refresh_token: refresh, expires_at: expires,
    user: { id: data.user.id, email: typeof data.user.email === 'string' ? data.user.email : '' },
    login: previous?.login ?? (stored && token(data.login) ? data.login : 'legacy'),
    revision: stored && token(data.revision) ? data.revision : null
  };
}

// The marker contains a revision and an in-flight flag, without tokens.
// A completed IndexedDB transaction is visible across tabs when localStorage
// can still be returning the previous snapshot.
function rotationStore(database) {
  function access(mode, action) {
    return new Promise((resolve, reject) => {
      const open = database.open('puffbuddy-auth-rotation-v1', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('rotations');
      open.onerror = open.onblocked = () => reject(temporary());
      open.onsuccess = () => {
        const db = open.result;
        try {
          const tx = db.transaction('rotations', mode);
          const request = action(tx.objectStore('rotations'));
          tx.oncomplete = () => { db.close(); resolve(request.result); };
          tx.onabort = () => { db.close(); reject(temporary()); };
        } catch {
          db.close();
          reject(temporary());
        }
      };
    });
  }
  return {
    read: key => access('readonly', store => store.get(key)),
    write: (key, value) => access('readwrite', store => store.put(value, key))
  };
}

export function createSession({ key, endpoint, apiKey, onEnd, storage = () => localStorage,
  locks = globalThis.navigator?.locks, tabStorage = () => sessionStorage,
  request = fetch, now = Date.now,
  rotations = globalThis.indexedDB ? rotationStore(globalThis.indexedDB) : null,
  online = () => globalThis.navigator?.onLine !== false }) {
  let current = null, generation = 0, flight = null, closed = false;
  // Without Web Locks do not share rotating credentials between contexts.
  let shared = Boolean(locks?.request);
  let sharedLogin = false;
  let refreshUncertain = false;
  const lock = (suffix, fn) => shared ? locks.request(key + suffix, fn) : fn();
  const invalidatedKey = key + ':invalidated';
  function suppress(value) {
    try { tabStorage().setItem(invalidatedKey, value.login); } catch { /* storage unavailable */ }
  }
  function read(ignoreInvalidation = false) {
    if (!shared) return current;
    let raw;
    try { raw = storage().getItem(key); }
    catch { shared = false; return current; }
    let saved;
    try { saved = normalize(JSON.parse(raw), null, now, true); } catch { return null; }
    try {
      if (!ignoreInvalidation && saved && tabStorage().getItem(invalidatedKey) === saved.login) return null;
    } catch { /* tab storage unavailable */ }
    return saved;
  }
  function write(value) {
    if (shared) {
      try {
        if (value) storage().setItem(key, JSON.stringify(value));
        else storage().removeItem(key);
      } catch {
        // Never leave the previous, consumed refresh credential in place.
        try { storage().removeItem(key); }
        catch { if (current) suppress(current); }
        shared = false;
      }
    }
    current = value;
  }
  function close() {
    if (closed) return;
    generation++;
    closed = true;
    current = null;
    onEnd();
  }
  function reconcile() {
    if (closed || !shared) return;
    const other = read();
    if (!other && !current) return;
    if (!other || !current || other.login !== current.login || other.user.id !== current.user.id) {
      close();
      return;
    }
    if (other.access_token !== current.access_token || other.refresh_token !== current.refresh_token ||
        other.expires_at !== current.expires_at || other.revision !== current.revision) current = other;
  }
  function check(epoch) {
    reconcile();
    if (closed || !current || generation !== epoch) throw changed();
  }
  async function exchange(grant, body) {
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 20000);
    try {
      const res = await request(endpoint + '/token?grant_type=' + grant, {
        method: 'POST', signal: ctrl.signal,
        headers: { apikey: apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      return { res, data: await res.json().catch(() => null) };
    } catch { throw temporary(); }
    finally { clearTimeout(timeout); }
  }
  async function signIn(email, password) {
    if (current || closed) throw changed();
    const epoch = ++generation;
    const { res, data } = await exchange('password', { email, password });
    const next = normalize(data, null, now);
    if (!res.ok || !next) throw new Error('Sign-in failed. Check your credentials and connection.');
    await lock(':state', () => {
      reconcile();
      if (closed || epoch !== generation) throw changed();
      write({ ...next, login: crypto.randomUUID() });
      sharedLogin = shared;
    });
  }
  async function claimRotation(snapshot, epoch) {
    check(epoch);
    if (!sharedLogin) return null;
    if (!shared || !rotations) throw temporary();
    const scope = JSON.stringify([key, snapshot.login, snapshot.user.id]);
    const previous = await rotations.read(scope);
    if (previous?.pending) throw reauthenticate();
    if (previous) {
      // The lock orders refreshes, but it does not flush the browser's
      // localStorage snapshot. Wait briefly for the committed revision.
      for (let attempt = 0; ; attempt++) {
        check(epoch);
        if (!shared) throw temporary();
        if (current.revision === previous.revision) break;
        if (attempt === 20) throw temporary();
        await new Promise(resolve => setTimeout(resolve, 25));
      }
    }
    check(epoch);
    if (!shared) throw temporary();
    if (snapshot !== current) return null;
    const record = previous ?? { revision: snapshot.revision, pending: false };
    await rotations.write(scope, { ...record, pending: true });
    return {
      release: () => rotations.write(scope, record),
      publish: revision => rotations.write(scope, { revision, pending: false })
    };
  }
  function refresh(snapshot, epoch) {
    if (flight) return flight;
    flight = Promise.resolve().then(() => lock(':refresh', async () => {
      if (refreshUncertain) throw reauthenticate();
      if (!online()) throw temporary();
      const claim = await claimRotation(snapshot, epoch);
      check(epoch);
      if (snapshot !== current || (sharedLogin && !shared)) {
        if (claim) await claim.release();
        if (sharedLogin && !shared) throw temporary();
        return;
      }
      if (!online()) {
        // No request was sent, so retrying this revision is safe.
        if (claim) await claim.release();
        throw temporary();
      }
      let res, data;
      try {
        ({ res, data } = await exchange('refresh_token', { refresh_token: snapshot.refresh_token }));
      } catch {
        // The provider may have committed rotation before the response
        // was lost. Keep the reservation across tabs and reloads.
        refreshUncertain = true;
        throw reauthenticate();
      }
      await lock(':state', async () => {
        check(epoch);
        if (snapshot !== current) return;
        if (!res.ok) {
          const invalid = ['refresh_token_not_found', 'refresh_token_already_used',
            'invalid_grant', 'session_not_found', 'session_expired', 'user_banned',
            'user_not_found'].includes(data?.error_code || data?.code || data?.error);
          if (res.status === 401 || ([400, 422].includes(res.status) && invalid)) {
            write(null);
            close();
            throw changed();
          }
          refreshUncertain = true;
          throw reauthenticate();
        }
        const next = normalize(data, snapshot, now);
        // A successful HTTP response alone cannot prove rotation.
        if (!next || next.refresh_token === snapshot.refresh_token || next.expires_at <= now() / 1000) {
          refreshUncertain = true;
          throw reauthenticate();
        }
        if (claim) {
          next.revision = crypto.randomUUID();
          // Publish before replacing the session. If the write cannot finish,
          // another tab must never refresh the old revision in its place.
          await claim.publish(next.revision);
          check(epoch);
          if (snapshot !== current) return;
        }
        write(next);
      });
    })).finally(() => { flight = null; });
    return flight;
  }
  // The callback consumes the body before returning. Both network and body
  // failures are ambiguous, so neither triggers replay.
  async function authorized(send) {
    const epoch = generation;
    check(epoch);
    if (current.expires_at <= now() / 1000 + 30) await refresh(current, epoch);
    for (let attempt = 0; attempt < 2; attempt++) {
      check(epoch);
      const sent = current;
      let result;
      try { result = await send(sent.access_token); }
      catch { throw temporary(); }
      check(epoch);
      if (result.status !== 401) return result;
      if (attempt) {
        await lock(':state', () => {
          check(epoch);
          if (current === sent) { write(null); close(); }
        });
        throw changed();
      }
      if (current === sent) await refresh(sent, epoch);
    }
  }
  async function logout() {
    const old = current;
    if (old) suppress(old);
    generation++;
    current = null;
    closed = true;
    await lock(':state', () => {
      const saved = read(true);
      if (old && saved?.login === old.login && saved.user.id === old.user.id) write(null);
    });
    if (old) {
      try {
        void request(endpoint + '/logout?scope=local', { method: 'POST', keepalive: true,
          headers: { apikey: apiKey, Authorization: 'Bearer ' + old.access_token }
        }).catch(() => {});
      } catch { /* local invalidation is independent of revocation */ }
    }
    onEnd();
  }
  current = read();
  sharedLogin = Boolean(current && shared);
  return { get current() { return current; }, authorized, signIn, logout, reconcile };
}
