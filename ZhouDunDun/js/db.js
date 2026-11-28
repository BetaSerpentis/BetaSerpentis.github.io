// 墩墩健康 — IndexedDB 持久层
// 库：zhoudun v1；store：meds / logs / settings

const DB_NAME = 'zhoudun';
const DB_VERSION = 1;
const STORE_MEDS = 'meds';
const STORE_LOGS = 'logs';
const STORE_SETTINGS = 'settings';

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_MEDS)) {
        const s = db.createObjectStore(STORE_MEDS, { keyPath: 'id' });
        s.createIndex('active', 'active');
      }
      if (!db.objectStoreNames.contains(STORE_LOGS)) {
        const s = db.createObjectStore(STORE_LOGS, { keyPath: 'id' });
        s.createIndex('date', 'date');
        s.createIndex('type', 'type');
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        let result;
        try {
          result = fn(s);
        } catch (e) {
          reject(e);
          return;
        }
        t.oncomplete = () => resolve(result && result.__req ? result.__req.result : result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      })
  );
}

const wrap = (req) => ({ __req: req });

// ---------- meds ----------

export async function getAllMeds() {
  try {
    return await tx(STORE_MEDS, 'readonly', (s) => wrap(s.getAll()));
  } catch (e) {
    console.error('读取药品失败', e);
    return [];
  }
}

export async function putMed(med) {
  return tx(STORE_MEDS, 'readwrite', (s) => wrap(s.put(med)));
}

export async function deleteMed(id) {
  return tx(STORE_MEDS, 'readwrite', (s) => wrap(s.delete(id)));
}

// ---------- logs ----------

export async function getAllLogs() {
  try {
    return await tx(STORE_LOGS, 'readonly', (s) => wrap(s.getAll()));
  } catch (e) {
    console.error('读取记录失败', e);
    return [];
  }
}

export async function putLog(log) {
  return tx(STORE_LOGS, 'readwrite', (s) => wrap(s.put(log)));
}

export async function deleteLog(id) {
  return tx(STORE_LOGS, 'readwrite', (s) => wrap(s.delete(id)));
}

export async function getLogsByDate(key) {
  try {
    return await tx(STORE_LOGS, 'readonly', (s) => wrap(s.index('date').getAll(key)));
  } catch (e) {
    console.error('按日期读取记录失败', e);
    return [];
  }
}

export async function clearLogsByDate(key) {
  const logs = await getLogsByDate(key);
  for (const log of logs) await deleteLog(log.id);
  return logs.length;
}

export async function clearAllData() {
  await tx(STORE_LOGS, 'readwrite', (s) => wrap(s.clear()));
  await tx(STORE_MEDS, 'readwrite', (s) => wrap(s.clear()));
  await tx(STORE_SETTINGS, 'readwrite', (s) => wrap(s.clear()));
}

// ---------- settings ----------

export async function getSetting(key, fallback = null) {
  try {
    const row = await tx(STORE_SETTINGS, 'readonly', (s) => wrap(s.get(key)));
    return row && row.value !== undefined ? row.value : fallback;
  } catch (e) {
    console.error('读取设置失败', e);
    return fallback;
  }
}

export async function setSetting(key, value) {
  return tx(STORE_SETTINGS, 'readwrite', (s) => wrap(s.put({ key, value })));
}

export async function getAllSettings() {
  try {
    const rows = await tx(STORE_SETTINGS, 'readonly', (s) => wrap(s.getAll()));
    const map = {};
    for (const r of rows || []) map[r.key] = r.value;
    return map;
  } catch (e) {
    console.error('读取设置失败', e);
    return {};
  }
}
