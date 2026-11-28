// 墩墩健康 — 通用工具

export const pad2 = (n) => String(n).padStart(2, '0');

/** 本地日期键 YYYY-MM-DD */
export function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 日期键 → 当天 00:00 的 Date（本地时区） */
export function parseDateKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

/** 日期键加天数 */
export function addDays(key, n) {
  const d = parseDateKey(key);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}

/** b - a 的整天数（按 UTC 归一化，避开夏令时） */
export function daysBetween(a, b) {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  const au = Date.UTC(ay, am - 1, ad);
  const bu = Date.UTC(by, bm - 1, bd);
  return Math.round((bu - au) / 86400000);
}

/** 'HH:MM' → 分钟数 */
export function slotMinutes(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** 日期键 + 'HH:MM' → Date */
export function slotDate(key, hhmm) {
  const d = parseDateKey(key);
  const [h, m] = String(hhmm).split(':').map(Number);
  d.setHours(h || 0, m || 0, 0, 0);
  return d;
}

/** 把 Date 格式化成 'HH:MM' */
export function toHHMM(d) {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 今天/昨天/明天/M月D日 周五 */
export function dayLabel(key, refKey = dateKey()) {
  const diff = daysBetween(refKey, key);
  if (diff === 0) return '今天';
  if (diff === -1) return '昨天';
  if (diff === 1) return '明天';
  const d = parseDateKey(key);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
export function weekdayLabel(key) {
  return WEEKDAYS[parseDateKey(key).getDay()];
}

/** 'YYYY-MM-DD' + weekday，例：11月28日 周五 */
export function fullDateLabel(key) {
  const d = parseDateKey(key);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${weekdayLabel(key)}`;
}

/** 相对时间描述：如「2 小时前」「逾期 15 分钟」 */
export function humanDelta(ms) {
  const abs = Math.abs(ms);
  const min = Math.round(abs / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} 小时`;
  const d = Math.floor(h / 24);
  return `${d} 天`;
}

let seq = 0;
export function uid(prefix = 'id') {
  seq = (seq + 1) % 100000;
  return `${prefix}_${Date.now().toString(36)}_${seq.toString(36)}${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function clamp(n, min, max) {
  return Math.min(Math.max(n, min), max);
}

/** 数字显示：整数不带小数，其余最多两位 */
export function fmtNum(n) {
  const v = Number(n);
  if (!isFinite(v)) return '0';
  const r = Math.round(v * 100) / 100;
  return Number.isInteger(r) ? String(r) : String(r);
}

/** 剂量文本，如「0.5 片」「1 粒」 */
export function doseText(value, unit) {
  if (value == null || value === '') return unit || '';
  return `${fmtNum(value)}${unit ? ' ' + unit : ''}`;
}

export const DOSE_UNITS = ['片', '粒', 'ml', 'g', '袋', '滴', '勺', '包', '次'];

/** 分类色板 */
export const MED_COLORS = ['#F97316', '#EF4444', '#8B5CF6', '#0EA5E9', '#10B981', '#EAB308', '#EC4899'];
