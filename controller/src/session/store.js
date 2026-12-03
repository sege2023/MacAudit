// IndexedDB persistence for sessions on this device. Browser storage can be
// cleared by the OS, so exported JSON files remain the real backup.

const DB = 'macaudit';
const STORE = 'sessions';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'session_id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx(mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const result = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(result && 'result' in result ? result.result : undefined);
    t.onerror = () => reject(t.error);
  }));
}

export const listSessions = () => tx('readonly', (s) => s.getAll());
export const getSession = (id) => tx('readonly', (s) => s.get(id));
export const putSession = (session) => tx('readwrite', (s) => s.put(session));
export const deleteSession = (id) => tx('readwrite', (s) => s.delete(id));

// Asks the browser not to evict our data. Not guaranteed (Safari may say no).
export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch { /* ignore */ }
  return false;
}
