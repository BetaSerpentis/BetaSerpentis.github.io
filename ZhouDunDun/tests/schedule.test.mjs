// 墩墩健康 — 日程展开与打卡幂等 单测
// 运行：node ZhouDunDun/tests/schedule.test.mjs

import {
  SCHEDULE_TYPES,
  expandDay,
  inRange,
  intervalHTimes,
  scheduleTimesForDay,
  slotKey,
  summarizeDay,
} from '../js/schedule.js';
import { dateKey, daysBetween, slotDate, doseText } from '../js/utils.js';

let pass = 0;
let fail = 0;

function ok(name, cond, extra = '') {
  if (cond) {
    pass++;
    console.log(`✓ ${name}`);
  } else {
    fail++;
    console.log(`✗ ${name}${extra ? ' — ' + extra : ''}`);
  }
}

function eq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  ok(name, a === e, `得到 ${a}，期望 ${e}`);
}

// ---------- 基础工具 ----------

eq('daysBetween 同一格式', daysBetween('2026-11-28', '2026-12-01'), 3);
eq('daysBetween 跨月反向', daysBetween('2026-12-01', '2026-11-28'), -3);
ok('slotDate 生成本地时间', slotDate('2026-11-28', '08:30').getHours() === 8);
eq('doseText 整数', doseText(1, '片'), '1 片');
eq('doseText 半片', doseText(0.5, '片'), '0.5 片');
eq('doseText 空值', doseText(null, 'ml'), 'ml');

// ---------- fixed：每天固定时刻 ----------

const medFixed = {
  id: 'medA',
  name: '泼尼松龙',
  doseValue: 0.5,
  doseUnit: '片',
  active: true,
  schedules: [{ id: 'sch1', type: 'fixed', times: ['20:00', '08:00'], startDate: '2026-11-01', active: true }],
};

eq(
  'fixed 展开并按时间排序',
  scheduleTimesForDay(medFixed.schedules[0], '2026-11-28'),
  ['08:00', '20:00']
);
eq('fixed 开始日之前不展开', scheduleTimesForDay(medFixed.schedules[0], '2026-10-31'), []);
eq(
  'fixed 吃药停用后不展开',
  expandDay([{ ...medFixed, active: false }], '2026-11-28'),
  []
);
eq(
  'fixed 计划停用后不展开',
  expandDay([{ ...medFixed, schedules: [{ ...medFixed.schedules[0], active: false }] }], '2026-11-28'),
  []
);

// 计划内重复时间会去重
eq(
  'fixed 去重',
  scheduleTimesForDay({ type: 'fixed', times: ['08:00', '8:00'], startDate: '2026-01-01' }, '2026-11-28'),
  ['08:00']
);

// endDate
eq(
  'fixed 过了结束日不展开',
  scheduleTimesForDay(
    { type: 'fixed', times: ['08:00'], startDate: '2026-11-01', endDate: '2026-11-20' },
    '2026-11-28'
  ),
  []
);

// ---------- weekly：每周固定几日 ----------

// 2026-11-28 是周六（getDay = 6）
eq('weekly 周六命中', scheduleTimesForDay(
  { id: 'w1', type: 'weekly', weekdays: [3, 6], time: '09:00', startDate: '2026-11-01', active: true },
  '2026-11-28'
), ['09:00']);

eq('weekly 周三命中', scheduleTimesForDay(
  { id: 'w1', type: 'weekly', weekdays: [3, 6], time: '09:00', startDate: '2026-11-01', active: true },
  '2026-12-02'
), ['09:00']);

eq('weekly 不在选定日 → 空', scheduleTimesForDay(
  { id: 'w1', type: 'weekly', weekdays: [3, 6], time: '09:00', startDate: '2026-11-01', active: true },
  '2026-11-30'
), []);

eq('weekly 开始日之前不展开', scheduleTimesForDay(
  { id: 'w1', type: 'weekly', weekdays: [6], time: '09:00', startDate: '2026-11-29', active: true },
  '2026-11-28'
), []);

eq('weekly 没选星期 → 空', scheduleTimesForDay(
  { id: 'w1', type: 'weekly', weekdays: [], time: '09:00' },
  '2026-11-28'
), []);

eq('weekly 缺时间时用 09:00 兜底', scheduleTimesForDay(
  { id: 'w1', type: 'weekly', weekdays: [6] },
  '2026-11-28'
), ['09:00']);

// ---------- intervalD：每隔 N 天 ----------

const schD = { id: 'schD', type: 'intervalD', every: 3, time: '09:00', startDate: '2026-11-28', active: true };
eq('intervalD 起始日当天有', scheduleTimesForDay(schD, '2026-11-28'), ['09:00']);
eq('intervalD 第 2 天没有', scheduleTimesForDay(schD, '2026-11-29'), []);
eq('intervalD 第 3 天有', scheduleTimesForDay(schD, '2026-12-01'), ['09:00']);
eq('intervalD 跨月继续', scheduleTimesForDay(schD, '2026-12-04'), ['09:00']);

// ---------- intervalH：每隔 N 小时 ----------

const schH = {
  id: 'schH',
  type: 'intervalH',
  every: 8,
  anchor: '2026-11-28T08:00',
  startDate: '2026-11-28',
  active: true,
};
eq('intervalH 当天 8/16/24 点', intervalHTimes(schH, '2026-11-28'), ['08:00', '16:00']);
eq('intervalH 次日 00:00 与 08:00', intervalHTimes(schH, '2026-11-29'), ['00:00', '08:00', '16:00']);

const schH6 = { ...schH, every: 6 };
eq('intervalH 每 6 小时从 08:00 起', intervalHTimes(schH6, '2026-11-29'), ['02:00', '08:00', '14:00', '20:00']);

const schH24 = { ...schH, every: 24 };
eq('intervalH 每 24 小时只出一次', intervalHTimes(schH24, '2026-11-29'), ['08:00']);

// 锚点在未来
eq('intervalH 锚点未到不展开', intervalHTimes({ ...schH, anchor: '2026-12-05T08:00' }, '2026-11-28'), []);

// ---------- expandDay 综合 ----------

const meds = [
  medFixed,
  {
    id: 'medB',
    name: '甲硝唑',
    doseValue: 0.25,
    doseUnit: '片',
    active: true,
    schedules: [
      { id: 'schB1', type: 'fixed', times: ['08:00'], startDate: '2026-11-01', active: true },
      { id: 'schB2', type: 'intervalD', every: 2, time: '21:00', startDate: '2026-11-28', active: true },
    ],
  },
];

const slots = expandDay(meds, '2026-11-28');
eq('expandDay 总数', slots.length, 4);
eq(
  'expandDay 时间顺序',
  slots.map((s) => s.time),
  ['08:00', '08:00', '20:00', '21:00']
);
eq(
  'expandDay 同一时刻按药名排序',
  slots.slice(0, 2).map((s) => s.medName),
  ['泼尼松龙', '甲硝唑'].sort((a, b) => a.localeCompare(b, 'zh'))
);
eq('expandDay key 幂等（同参数两次一致）', expandDay(meds, '2026-11-28')[0].key, slots[0].key);
eq('slotKey 格式', slotKey('m1', 's1', '2026-11-28', '08:00'), 'm:m1:s1:2026-11-28:08:00');

// ---------- summarizeDay ----------

const now = new Date('2026-11-28T12:30:00');
const doneSet = new Set([slots[0].key]);
const summary = summarizeDay(slots, doneSet, now);
eq('summarize 完成数', summary.doneCount, 1);
eq('summarize 逾期（08:00 的甲硝唑）', summary.overdue.length, 1);
eq('summarize 下一次是 20:00', summary.next.time, '20:00');
eq('summarize 待喂总数', summary.pendingCount, 3);

// 全部完成
const allDone = new Set(slots.map((s) => s.key));
const s2 = summarizeDay(slots, allDone, now);
eq('summarize 全部完成后 next 为 null', s2.next, null);
eq('summarize 全部完成后无逾期', s2.overdue.length, 0);

// 今天的实际日期
ok('dateKey 可解析', /^\d{4}-\d{2}-\d{2}$/.test(dateKey()));

// 四种类型标签齐全
ok('SCHEDULE_TYPES 四种类型', Object.keys(SCHEDULE_TYPES).length === 4, Object.keys(SCHEDULE_TYPES).join(','));
ok('SCHEDULE_TYPES 含 weekly', SCHEDULE_TYPES.weekly === '每周固定几日');

// inRange
ok('inRange 上界', inRange({ startDate: '2026-11-01' }, '2026-11-28') === true);
ok('inRange 下界', inRange({ startDate: '2026-12-01' }, '2026-11-28') === false);

console.log(`\n=== 日程测试：${pass} 通过 / ${fail} 失败 ===`);
process.exit(fail ? 1 : 0);
