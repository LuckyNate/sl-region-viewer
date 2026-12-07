// ---------------------------------------------------------------------------
// The images picked on the phone.
//
// A material from a file is a texture the viewer did not ship: the pictures live
// in IndexedDB under an id, and the material document keeps only the reference
// (`asset:<id>`). That way a prim's record stays a few hundred bytes — it names
// a material, not a photograph — and the images are not written into the
// region's objects file or into local storage, where a few of them would fill
// the quota and take the rest of the world's records with them.
//
// Not every WebView has IndexedDB (a private window, an old system build), so
// there is an in-memory fallback: the material works for the session and says so
// when it cannot be kept.
// ---------------------------------------------------------------------------

const DB_NAME = 'slviewer.materials';
const STORE = 'textures';

const memory = new Map();
let opening = null;
let warned = false;

function open() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!opening) {
    opening = new Promise((resolve) => {
      let request;
      try {
        request = indexedDB.open(DB_NAME, 1);
      } catch {
        resolve(null);
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    });
  }
  return opening;
}

function warnOnce() {
  if (warned) return;
  warned = true;
  console.warn('[materials] no image store on this device; picked images last for this session only');
}

export async function put(id, value) {
  const db = await open();
  if (!db) {
    warnOnce();
    memory.set(id, value);
    return 'memory';
  }
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, id);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    return 'device';
  } catch (err) {
    warnOnce();
    console.warn('[materials] could not store the image', err?.message ?? err);
    memory.set(id, value);
    return 'memory';
  }
}

export async function get(id) {
  if (memory.has(id)) return memory.get(id);
  const db = await open();
  if (!db) return null;
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).get(id);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  } catch {
    return null;
  }
}

export async function remove(id) {
  memory.delete(id);
  const db = await open();
  if (!db) return;
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Already gone, or the store refused: nothing to do about either.
  }
}
