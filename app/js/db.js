// The phone's own storage (IndexedDB). Everything is saved here first, before any
// internet is involved, so Proa works the same with no connection.
//
// Two shelves:
//   events  the permanent history log, one entry per change (p: 1 = not on GitHub yet)
//   kv      small device-only things: GitHub token, AI key, sync bookmarks

let dbp = null;

// After a pause in the background, the iPhone can cut Proa's connection to its own storage.
// Everything on that connection then fails, so Proa opens a new one and does the work again.
// Repeating is safe: a failed write saved nothing, and every write here is "put this under this name".
const RETRY_WAITS = [60, 400, 1500];
const OPEN_LIMIT = 10000;
export function isDropped(e) {
  if (/^(QuotaExceededError|DataError|DataCloneError|ConstraintError|NotFoundError)$/.test(e?.name || '')) return false;
  if (/^(InvalidStateError|UnknownError|TransactionInactiveError|AbortError|TimeoutError)$/.test(e?.name || '')) return true;
  return /connection|server lost|backing store|is closing/i.test(e?.message || '');
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const forget = (p) => { if (dbp === p) dbp = null; };

function open() {
  if (dbp) return dbp;
  const mine = new Promise((resolve, reject) => {
    // The iPhone can also leave this request unanswered for ever, so stop waiting after a while.
    let late = false;
    const timer = setTimeout(() => { late = true; reject(new DOMException('Storage did not open in time.', 'TimeoutError')); }, OPEN_LIMIT);
    const r = indexedDB.open('proa', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('events', { keyPath: 'id' });
      r.result.createObjectStore('kv');
    };
    r.onsuccess = () => {
      clearTimeout(timer);
      if (late) { r.result.close(); return; }
      r.result.onversionchange = () => { r.result.close(); forget(mine); };
      r.result.onclose = () => forget(mine);
      resolve(r.result);
    };
    r.onerror = () => { clearTimeout(timer); reject(r.error); };
    r.onblocked = () => { clearTimeout(timer); reject(new Error('Close other Proa windows and try again.')); };
  });
  dbp = mine;
  mine.catch(() => forget(mine)); // never keep a connection that failed to open
  return mine;
}

async function tx(store, mode, work) {
  for (let i = 0; ; i++) {
    const conn = open();
    try { return await once(await conn, store, mode, work); }
    catch (e) {
      if (i >= RETRY_WAITS.length || !isDropped(e)) throw e;
      forget(conn);
      conn.then((db) => db.close()).catch(() => {});
      await pause(RETRY_WAITS[i]);
    }
  }
}

function once(db, store, mode, work) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode, { durability: 'strict' }); // fully written before it counts as saved
    const req = work(t.objectStore(store));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = t.onabort = () => reject(t.error || new Error('Saving failed.'));
  });
}

export const allEvents = () => tx('events', 'readonly', (s) => s.getAll());
export const putEvents = (list) => tx('events', 'readwrite', (s) => { for (const e of list) s.put(e); });
export const kvGet = (key) => tx('kv', 'readonly', (s) => s.get(key));
export const kvSet = (key, value) => tx('kv', 'readwrite', (s) => { value === undefined ? s.delete(key) : s.put(value, key); });
