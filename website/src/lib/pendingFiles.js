// src/lib/pendingFiles.js
//
// Keeps picked files (and a little state) in IndexedDB so they survive the Google sign-in redirect,
// which reloads the page and would otherwise lose the reference images.

const DB = 'ronak-pending-files';
const STORE = 'drafts';

function open() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run(mode, work) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// value: { files: File[], state: object }
export const savePending = (key, value) => run('readwrite', (store) => store.put({ ...value, savedAt: Date.now() }, key));
export const loadPending = (key) => run('readonly', (store) => store.get(key)).then((value) => value || null);
export const clearPending = (key) => run('readwrite', (store) => store.delete(key));

// updated file pendingFIle to pendingFile
