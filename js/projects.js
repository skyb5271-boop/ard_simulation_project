/* CircuitLab — multi-project library backed by IndexedDB (T6.2a)
   Settings stay in localStorage; projects live here. If IndexedDB is not
   available (some file:// contexts), the layer degrades to a no-op inbox so
   the rest of the app keeps working. */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const DB_NAME = 'circuitlab';
  const DB_VERSION = 1;
  const STORE = 'projects';

  function hasIDB() {
    try {
      return typeof global.indexedDB !== 'undefined' && global.indexedDB !== null;
    } catch (e) {
      return false;
    }
  }

  let _dbPromise = null;

  function openDb() {
    if (!hasIDB()) return Promise.reject(new Error('no-idb'));
    if (_dbPromise) return _dbPromise;
    _dbPromise = new Promise((resolve, reject) => {
      let req;
      let settled = false;
      let timer;
      /* Some browser contexts (notably certain file:// and private-window
         setups) leave an IDB open request pending without ever firing success,
         error or blocked. Left alone that promise never settles, so the
         Projects dialog opened but its grid stayed blank and the app looked
         frozen. A bounded timeout guarantees the layer always degrades to the
         "storage unavailable" path instead. */
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        fn(value);
      };
      try {
        req = global.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (e) {
        reject(e);
        return;
      }
      timer = setTimeout(() => finish(reject, new Error('idb-timeout')), 4000);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
      };
      req.onsuccess = () => finish(resolve, req.result);
      req.onerror = () => finish(reject, req.error || new Error('idb-open-failed'));
      req.onblocked = () => finish(reject, new Error('idb-blocked'));
    });
    return _dbPromise;
  }

  /* Strip transient/derived fields before persisting so storage stays small. */
  function slim(record) {
    if (!record || typeof record !== 'object') return null;
    const out = {
      id: String(record.id || ''),
      name: String(record.name || 'Untitled circuit').slice(0, 60),
      description: typeof record.description === 'string' ? record.description.slice(0, 500) : '',
      board: record.board === 'arduino-uno' ? 'arduino-uno' : 'arduino-uno',
      baud: Number(record.baud) || 9600,
      tags: Array.isArray(record.tags) ? record.tags.slice(0, 12) : [],
      createdAt: Number(record.createdAt) || Date.now(),
      updatedAt: Number(record.updatedAt) || Date.now(),
      thumbnail: typeof record.thumbnail === 'string' ? record.thumbnail.slice(0, 40000) : '',
      code: typeof record.code === 'string' ? record.code : '',
      lang: record.lang === 'scratch' ? 'scratch' : 'cpp',
      scratch:
        record.lang === 'scratch' && record.scratch && typeof record.scratch === 'object'
          ? record.scratch
          : null,
      parts: Array.isArray(record.parts) ? record.parts : [],
      wires: Array.isArray(record.wires) ? record.wires : [],
    };
    if (!out.id) out.id = 'p_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    return out;
  }

  const Projects = {
    available: hasIDB(),

    /* Create the database (idempotent). Resolves to true when usable. */
    init() {
      return openDb().then(
        () => {
          Projects.available = true;
          return true;
        },
        () => {
          Projects.available = false;
          return false;
        }
      );
    },

    /* All projects, newest first. */
    list() {
      return openDb().then(
        (db) =>
          new Promise((resolve, reject) => {
            const transaction = db.transaction(STORE, 'readonly');
            const store = transaction.objectStore(STORE);
            const req = store.getAll();
            req.onsuccess = () => {
              const all = Array.isArray(req.result) ? req.result.slice() : [];
              all.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
              resolve(all);
            };
            req.onerror = () => reject(req.error);
          })
      );
    },

    get(id) {
      return openDb().then(
        (db) =>
          new Promise((resolve, reject) => {
            const transaction = db.transaction(STORE, 'readonly');
            const req = transaction.objectStore(STORE).get(String(id));
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
          })
      );
    },

    /* Insert or replace a project. Resolves to the saved record. */
    put(record) {
      const slimmed = slim(record);
      if (!slimmed) return Promise.reject(new Error('bad-record'));
      return openDb().then(
        (db) =>
          new Promise((resolve, reject) => {
            const transaction = db.transaction(STORE, 'readwrite');
            const req = transaction.objectStore(STORE).put(slimmed);
            req.onsuccess = () => resolve(slimmed);
            req.onerror = () => reject(req.error);
            transaction.onerror = () => reject(transaction.error);
          })
      );
    },

    remove(id) {
      return openDb().then(
        (db) =>
          new Promise((resolve, reject) => {
            const transaction = db.transaction(STORE, 'readwrite');
            const req = transaction.objectStore(STORE).delete(String(id));
            req.onsuccess = () => resolve(true);
            req.onerror = () => reject(req.error);
          })
      );
    },

    /* Copy a stored project under a new id + name. */
    duplicate(id) {
      return Projects.get(id).then((record) => {
        if (!record) return null;
        const copy = slim(record);
        copy.id = 'p_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        copy.name = (copy.name || 'Untitled') + ' copy';
        copy.createdAt = Date.now();
        copy.updatedAt = Date.now();
        return Projects.put(copy);
      });
    },

    count() {
      return openDb().then(
        (db) =>
          new Promise((resolve, reject) => {
            const transaction = db.transaction(STORE, 'readonly');
            const req = transaction.objectStore(STORE).count();
            req.onsuccess = () => resolve(req.result || 0);
            req.onerror = () => reject(req.error);
          })
      );
    },

    /* Exposed for tests. */
    _slim: slim,
    _DB_NAME: DB_NAME,
    _STORE: STORE,
  };

  AC.Projects = Projects;
  if (hasIDB()) Projects.available = true;
})(typeof window !== 'undefined' ? window : globalThis);
