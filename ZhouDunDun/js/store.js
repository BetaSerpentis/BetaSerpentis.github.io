// 墩墩健康 — 状态容器与数据操作

import * as db from './db.js';
import { dateKey, slotDate, uid } from './utils.js';

export const DEFAULT_SETTINGS = {
  feed: { goal: 85, unit: 'g', step: 15, name: '罐头' },
  water: { goal: 200, unit: 'ml', step: 50, name: '饮水' },
  prefs: { inAppReminder: true, overdueHighlight: true },
};

export const state = {
  ready: false,
  meds: [],
  logs: [],
  logMap: new Map(),
  settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
  view: 'today',
  dateKey: dateKey(),
  dataVersion: 0,
  editingMedId: null,
};

const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const DATA_REASONS = new Set(['load', 'slot', 'logs', 'meds', 'settings']);

export function emit(reason = 'update') {
  if (DATA_REASONS.has(reason)) state.dataVersion = (state.dataVersion || 0) + 1;
  for (const fn of Array.from(listeners)) {
    try {
      fn(reason);
    } catch (e) {
      console.error('渲染出错', e);
    }
  }
}

// ---------- 加载 ----------

function attachPhotoUrl(med) {
  if (med.photoBlob && !med.__url) {
    try {
      med.__url = URL.createObjectURL(med.photoBlob);
    } catch (e) {
      med.__url = null;
    }
  }
  return med;
}

function releasePhotoUrl(med) {
  if (med && med.__url) {
    try {
      URL.revokeObjectURL(med.__url);
    } catch (e) {
      /* ignore */
    }
    med.__url = null;
  }
}

export async function load() {
  const [meds, logs, settingsRaw] = await Promise.all([
    db.getAllMeds(),
    db.getAllLogs(),
    db.getAllSettings(),
  ]);

  state.meds = (meds || [])
    .map((m) => attachPhotoUrl(m))
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));

  state.logs = (logs || []).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  state.logMap = new Map(state.logs.map((l) => [l.id, l]));

  const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (settingsRaw && settingsRaw[key]) {
      settings[key] = Object.assign({}, DEFAULT_SETTINGS[key], settingsRaw[key]);
    }
  }
  state.settings = migrateSettings(settings);
  state.ready = true;
  emit('load');
}

/** 设置迁移：旧版本默认名「猫粮」→「罐头」（只改默认值） */
function migrateSettings(settings) {
  const next = JSON.parse(JSON.stringify(settings));
  if (next.feed && next.feed.name === '猫粮') next.feed.name = '罐头';
  if (next.water && next.water.name === '猫粮') next.water.name = '饮水';
  return next;
}

// ---------- 查询 ----------

export function medById(id) {
  return state.meds.find((m) => m.id === id) || null;
}

export function logsOnDate(key) {
  return state.logs.filter((l) => l.date === key);
}

export function logIdSetOnDate(key) {
  return new Set(logsOnDate(key).map((l) => l.id));
}

/** 当日某类摄入总量（feed / water） */
export function intakeTotal(key, type) {
  return logsOnDate(key)
    .filter((l) => l.type === type)
    .reduce((sum, l) => sum + (Number(l.delta) || 0), 0);
}

/** 所有有记录的日期（降序） */
export function loggedDates() {
  const set = new Set(state.logs.map((l) => l.date));
  set.add(state.dateKey);
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

// ---------- 用药打卡 ----------

export function isSlotDone(slot) {
  return state.logMap.has(slot.key);
}

export async function toggleSlot(slot, extra = {}) {
  const existing = state.logMap.get(slot.key);
  if (existing) {
    state.logMap.delete(slot.key);
    state.logs = state.logs.filter((l) => l.id !== slot.key);
    emit('slot');
    await db.deleteLog(slot.key);
    return { done: false };
  }

  const log = {
    id: slot.key,
    type: 'med',
    medId: slot.medId,
    scheduleId: slot.scheduleId,
    medName: slot.medName,
    date: slot.date,
    slot: slot.time,
    doseValue: slot.doseValue != null ? slot.doseValue : null,
    doseUnit: slot.doseUnit || '',
    doneAt: Date.now(),
    ...extra,
  };
  state.logMap.set(log.id, log);
  state.logs.unshift(log);
  emit('slot');
  await db.putLog(log);
  return { done: true, log };
}

/** 补记到任意时刻（同一个 slot 只允许一条） */
export async function checkSlotAt(slot, hhmm) {
  const time = hhmm && /^\d{1,2}:\d{2}$/.test(hhmm) ? hhmm : slot.time;
  return toggleSlot({ ...slot, time }, { actualTime: time });
}

/** 排便状况选项（顺序＝从好到差，便于统计） */
export const POOP_CONDITIONS = [
  { id: 'normal', label: '成形', tone: 'ok' },
  { id: 'soft', label: '偏软', tone: 'warn' },
  { id: 'loose', label: '稀', tone: 'bad' },
  { id: 'hard', label: '干硬', tone: 'warn' },
];

export function poopConditionLabel(id) {
  const hit = POOP_CONDITIONS.find((c) => c.id === id);
  return hit ? hit.label : '未记录';
}

/** 某天的排便记录（按时间升序） */
export function poopLogsOnDate(key = state.dateKey) {
  return logsOnDate(key)
    .filter((l) => l.type === 'poop')
    .sort((a, b) => (a.doneAt || 0) - (b.doneAt || 0));
}

/** 某天的排尿记录（按时间升序） */
export function peeLogsOnDate(key = state.dateKey) {
  return logsOnDate(key)
    .filter((l) => l.type === 'pee')
    .sort((a, b) => (a.doneAt || 0) - (b.doneAt || 0));
}

/** 记一次排尿 */
export async function addPee({ note = '', at = Date.now() } = {}, key = state.dateKey) {
  const log = {
    id: uid('u'),
    type: 'pee',
    date: key,
    note: String(note || '').slice(0, 120),
    doneAt: Number(at) || Date.now(),
  };
  state.logMap.set(log.id, log);
  state.logs.unshift(log);
  emit('logs');
  await db.putLog(log);
  return log;
}

/** 记一次排便 */
export async function addPoop({ condition = 'normal', note = '', at = Date.now() } = {}, key = state.dateKey) {
  const log = {
    id: uid('p'),
    type: 'poop',
    date: key,
    condition: POOP_CONDITIONS.some((c) => c.id === condition) ? condition : 'normal',
    note: String(note || '').slice(0, 120),
    doneAt: Number(at) || Date.now(),
  };
  state.logMap.set(log.id, log);
  state.logs.unshift(log);
  emit('logs');
  await db.putLog(log);
  return log;
}

// ---------- 食水摄入 ----------

/** 增加一条食水记录（delta 可正可负，负数为撤销多喂）
 *  连续快速加减（2.5 秒内）会合并到同一条记录，避免记录页被刷屏
 */
export async function addIntake(type, delta, key = state.dateKey) {
  const d = Number(delta);
  if (!isFinite(d) || d === 0) return null;
  const unit = type === 'feed' ? state.settings.feed.unit : state.settings.water.unit;

  const recent = state.logs.find(
    (l) => l.type === type && l.date === key && Date.now() - (l.doneAt || 0) < 2500
  );
  if (recent) {
    const next = (Number(recent.delta) || 0) + d;
    recent.doneAt = Date.now();
    recent.unit = unit;
    if (next === 0) {
      // 加减抵消：直接删掉这条记录
      state.logMap.delete(recent.id);
      state.logs = state.logs.filter((l) => l.id !== recent.id);
      emit('logs');
      await db.deleteLog(recent.id);
      return null;
    }
    recent.delta = next;
    emit('logs');
    await db.putLog(recent);
    return recent;
  }

  const log = {
    id: uid(type === 'feed' ? 'f' : 'w'),
    type,
    date: key,
    delta: d,
    unit,
    doneAt: Date.now(),
  };
  state.logMap.set(log.id, log);
  state.logs.unshift(log);
  emit('logs');
  await db.putLog(log);
  return log;
}

/** 把当日某类摄入的总量设为 target（内部生成一条修正记录） */
export async function setIntakeTotal(type, target, key = state.dateKey) {
  const current = intakeTotal(key, type);
  const diff = Number(target) - current;
  if (!isFinite(diff) || diff === 0) return null;
  return addIntake(type, diff, key);
}

/** 撤销最近一条排尿记录 */
export async function undoLastPee(key = state.dateKey) {
  const list = peeLogsOnDate(key);
  if (!list.length) return null;
  const last = list[list.length - 1];
  await removeLog(last.id);
  return last;
}

/** 撤销上一次同类记录 */
export async function undoLastIntake(type, key = state.dateKey) {
  const logs = logsOnDate(key).filter((l) => l.type === type);
  if (!logs.length) return null;
  const last = logs.reduce((a, b) => ((a.doneAt || 0) > (b.doneAt || 0) ? a : b));
  await removeLog(last.id);
  return last;
}

// ---------- 日志删除（通用，含撤销） ----------

let lastDeleted = null;

export async function removeLog(id) {
  const log = state.logMap.get(id);
  if (!log) return null;
  state.logMap.delete(id);
  state.logs = state.logs.filter((l) => l.id !== id);
  emit('logs');
  await db.deleteLog(id);
  lastDeleted = log;
  return log;
}

export async function restoreLastDeleted() {
  if (!lastDeleted) return false;
  const log = lastDeleted;
  lastDeleted = null;
  state.logMap.set(log.id, log);
  state.logs.unshift(log);
  state.logs.sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  emit('logs');
  await db.putLog(log);
  return true;
}

export function hasDeletable() {
  return !!lastDeleted;
}

export async function clearDay(key) {
  const rows = logsOnDate(key);
  for (const log of rows) {
    state.logMap.delete(log.id);
    await db.deleteLog(log.id);
  }
  state.logs = state.logs.filter((l) => l.date !== key);
  emit('logs');
  return rows.length;
}

// ---------- 药品 ----------

export async function saveMed(med) {
  const now = new Date().toISOString();
  const existing = medById(med.id);
  const record = {
    ...med,
    createdAt: existing ? existing.createdAt : med.createdAt || now,
    updatedAt: now,
  };
  delete record.__url;
  if (existing) releasePhotoUrl(existing);
  record.__url = null;
  if (record.photoBlob) attachPhotoUrl(record);

  const idx = state.meds.findIndex((m) => m.id === record.id);
  if (idx >= 0) state.meds[idx] = record;
  else state.meds.push(record);

  emit('meds');
  await db.putMed(stripInternal(record));
  return record;
}

export async function removeMed(id) {
  const existing = medById(id);
  if (existing) releasePhotoUrl(existing);
  state.meds = state.meds.filter((m) => m.id !== id);
  emit('meds');
  await db.deleteMed(id);
}

function stripInternal(med) {
  const copy = {};
  for (const k of Object.keys(med)) {
    if (k.startsWith('__')) continue;
    copy[k] = med[k];
  }
  return copy;
}

// ---------- 设置 ----------

export async function saveSettings(patch) {
  state.settings = {
    ...state.settings,
    ...patch,
    feed: { ...state.settings.feed, ...(patch.feed || {}) },
    water: { ...state.settings.water, ...(patch.water || {}) },
    prefs: { ...state.settings.prefs, ...(patch.prefs || {}) },
  };
  emit('settings');
  await Promise.all(
    ['feed', 'water', 'prefs'].map((k) => db.setSetting(k, state.settings[k]))
  );
  return state.settings;
}

// ---------- 备份 ----------

export async function exportBackup() {
  const meds = [];
  for (const m of state.meds) {
    const record = stripInternal(m);
    if (m.photoBlob) {
      record.photoDataUrl = await blobToDataUrl(m.photoBlob);
    }
    delete record.photoBlob;
    meds.push(record);
  }
  return {
    app: 'zhoudun',
    version: 1,
    exportedAt: new Date().toISOString(),
    meds,
    logs: state.logs.filter((l) => !l.__internal),
    settings: state.settings,
  };
}

const LOG_TYPES = new Set(['med', 'feed', 'water', 'poop', 'pee']);

/** 备份文件里的记录做最小校验，避免脏数据进库 */
function sanitizeLog(log) {
  if (!log || typeof log !== 'object') return null;
  if (!log.id || typeof log.id !== 'string') return null;
  if (!LOG_TYPES.has(log.type)) return null;
  if (typeof log.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(log.date)) return null;
  const clean = { ...log };
  if (clean.type === 'med') {
    clean.doseValue = clean.doseValue == null ? null : Number(clean.doseValue);
    clean.doseUnit = clean.doseUnit || '';
  } else if (clean.type === 'poop') {
    clean.condition = POOP_CONDITIONS.some((c) => c.id === clean.condition) ? clean.condition : 'normal';
    clean.note = String(clean.note || '').slice(0, 120);
  } else if (clean.type === 'pee') {
    clean.note = String(clean.note || '').slice(0, 120);
  } else {
    clean.delta = Number(clean.delta) || 0;
    if (!clean.delta) return null;
  }
  clean.doneAt = Number(clean.doneAt) || Date.now();
  return clean;
}

export async function importBackup(data) {
  if (!data || data.app !== 'zhoudun' || !Array.isArray(data.meds)) {
    throw new Error('不是有效的墩墩健康备份文件');
  }
  if (data.version && Number(data.version) > 1) {
    console.warn('备份来自更新版本，可能有不支持的字段', data.version);
  }
  for (const med of data.meds) {
    if (!med || !med.id || !med.name) continue;
    const record = { ...med };
    if (record.photoDataUrl) {
      record.photoBlob = await dataUrlToBlob(record.photoDataUrl);
      delete record.photoDataUrl;
    }
    record.__url = null;
    if (record.photoBlob) attachPhotoUrl(record);
    const idx = state.meds.findIndex((m) => m.id === record.id);
    if (idx >= 0) {
      releasePhotoUrl(state.meds[idx]);
      state.meds[idx] = record;
    } else {
      state.meds.push(record);
    }
    await db.putMed(stripInternal(record));
  }
  let skipped = 0;
  for (const raw of data.logs || []) {
    const log = sanitizeLog(raw);
    if (!log) {
      skipped++;
      continue;
    }
    if (!state.logMap.has(log.id)) {
      state.logMap.set(log.id, log);
      state.logs.push(log);
    }
    await db.putLog(log);
  }
  state.logs.sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  if (data.settings) await saveSettings(migrateSettings(data.settings));
  emit('load');
  return { meds: (data.meds || []).length, logs: (data.logs || []).length, skipped };
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl) {
  const [head, body] = String(dataUrl).split(',');
  const mime = (head.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
  const bin = atob(body || '');
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

/** 供 UI 使用的「现在」时间（可被测试替换） */
export function now() {
  return new Date();
}

export { slotDate };
