const DB_NAME = 'ronak-product-form-drafts';
const STORE_NAME = 'files';

export function readProductFormDraft(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const draft = JSON.parse(raw);
    return draft?.version === 1 ? draft : null;
  } catch (error) {
    console.error('Could not read the saved product draft:', error);
    return null;
  }
}

export function saveProductFormDraft(key, draft) {
  localStorage.setItem(key, JSON.stringify(draft));
}

export function clearProductFormDraft(key) {
  localStorage.removeItem(key);
}

function openDraftDatabase() {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('This browser does not support saving draft images.'));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open draft image storage.'));
  });
}

export async function readProductFormDraftFiles(key) {
  const database = await openDraftDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly');
    const request = transaction.objectStore(STORE_NAME).get(key);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error('Could not restore draft images.'));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error('Could not restore draft images.'));
    };
  });
}

export async function saveProductFormDraftFiles(key, files) {
  const database = await openDraftDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put(files, key);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error('Could not save draft images.'));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error || new Error('Could not save draft images.'));
    };
  });
}

export async function clearProductFormDraftFiles(key) {
  if (typeof indexedDB === 'undefined') return;
  const database = await openDraftDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).delete(key);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error('Could not clear draft image storage.'));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error || new Error('Could not clear draft image storage.'));
    };
  });
}
