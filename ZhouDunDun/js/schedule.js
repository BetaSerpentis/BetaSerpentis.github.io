// 墩墩健康 — 用药日程展开（纯函数，方便单测）
//
// 一个「药品」可挂多个「计划」；计划有三种：
//   fixed      每天固定时刻：times: ['08:00', '20:00']
//   weekly     每周固定几日：weekdays: [3, 6]（0=周日）, time: '09:00'
//   intervalH  每隔 N 小时：every: 8, anchor: 'YYYY-MM-DDTHH:MM'
//   intervalD  每隔 N 天： every: 3, time: '09:00'
// 每个计划还有 startDate / endDate / active。

import { daysBetween, parseDateKey, slotDate, toHHMM } from './utils.js';

export const SCHEDULE_TYPES = {
  fixed: '每天固定时刻',
  weekly: '每周固定几日',
  intervalH: '每隔 N 小时',
  intervalD: '每隔 N 天',
};

export const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六'];

/** 打卡记录的 id 直接由「计划时点」派生，天然幂等（同一时点只有一条） */
export function slotKey(medId, scheduleId, key, time) {
  return `m:${medId}:${scheduleId}:${key}:${time}`;
}

function isValidTime(t) {
  return typeof t === 'string' && /^\d{1,2}:\d{2}$/.test(t);
}

function normalizeTime(t) {
  const [h, m] = String(t).split(':').map(Number);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function parseLocalDateTime(str) {
  if (!str) return null;
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function inRange(sch, key) {
  if (sch.startDate && key < sch.startDate) return false;
  if (sch.endDate && key > sch.endDate) return false;
  return true;
}

/** 「每隔 N 小时」在指定日期内展开出的时刻（跨天时天然分摊到各天） */
export function intervalHTimes(sch, key) {
  const every = Math.max(1, Number(sch.every) || 1);
  const anchorStr = sch.anchor || (sch.startDate ? `${sch.startDate}T${sch.time || '08:00'}` : '');
  const anchor = parseLocalDateTime(anchorStr);
  if (!anchor) return [];

  const stepMs = every * 3600000;
  const dayStart = parseDateKey(key).getTime();
  const dayEnd = dayStart + 86400000;
  const anchorMs = anchor.getTime();

  const times = [];
  let k;
  if (anchorMs >= dayStart) {
    k = 0; // 锚点落在当天或之后，从锚点本身开始
  } else {
    k = Math.ceil((dayStart - anchorMs) / stepMs);
  }
  // 安全上限，避免异常配置死循环
  for (let i = 0, t = anchorMs + k * stepMs; t < dayEnd && i < 200; i++, t += stepMs) {
    if (t >= dayStart) times.push(toHHMM(new Date(t)));
  }
  return times;
}

/** 某计划在指定日期应执行的时刻数组（已去重并排序） */
export function scheduleTimesForDay(sch, key) {
  if (!sch || !inRange(sch, key)) return [];
  let times = [];

  if (sch.type === 'fixed') {
    times = (sch.times || []).filter(isValidTime).map(normalizeTime);
  } else if (sch.type === 'weekly') {
    const days = (sch.weekdays || []).map(Number).filter((n) => n >= 0 && n <= 6);
    if (days.includes(parseDateKey(key).getDay())) {
      times = [normalizeTime(isValidTime(sch.time) ? sch.time : '09:00')];
    }
  } else if (sch.type === 'intervalD') {
    const every = Math.max(1, Number(sch.every) || 1);
    const start = sch.startDate || key;
    const diff = daysBetween(start, key);
    if (diff >= 0 && diff % every === 0) {
      times = [normalizeTime(isValidTime(sch.time) ? sch.time : '09:00')];
    }
  } else if (sch.type === 'intervalH') {
    times = intervalHTimes(sch, key);
  }

  return Array.from(new Set(times)).sort();
}

/** 展开某一天的全部用药时点 */
export function expandDay(meds, key) {
  const slots = [];
  for (const med of meds || []) {
    if (!med || med.active === false) continue;
    for (const sch of med.schedules || []) {
      if (!sch || sch.active === false) continue;
      for (const time of scheduleTimesForDay(sch, key)) {
        slots.push({
          key: slotKey(med.id, sch.id, key, time),
          medId: med.id,
          scheduleId: sch.id,
          med,
          medName: med.name || '未命名药品',
          doseValue: med.doseValue,
          doseUnit: med.doseUnit,
          time,
          date: key,
          at: slotDate(key, time),
        });
      }
    }
  }
  slots.sort((a, b) => a.at - b.at || a.medName.localeCompare(b.medName, 'zh'));
  return slots;
}

/** 今日概况：完成/待喂/逾期/下一次 */
export function summarizeDay(slots, logIdSet, now = new Date()) {
  const done = [];
  const overdue = [];
  const upcoming = [];
  for (const s of slots) {
    if (logIdSet && logIdSet.has(s.key)) done.push(s);
    else if (s.at.getTime() <= now.getTime()) overdue.push(s);
    else upcoming.push(s);
  }
  return {
    total: slots.length,
    done,
    overdue,
    upcoming,
    next: upcoming[0] || null,
    doneCount: done.length,
    pendingCount: overdue.length + upcoming.length,
  };
}

/** 一次「加减」的默认步长（食/水共用） */
export function safeStep(v, fallback) {
  const n = Number(v);
  return isFinite(n) && n > 0 ? n : fallback;
}
