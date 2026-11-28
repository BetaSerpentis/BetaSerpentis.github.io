// 墩墩健康 — 每日总结（最近 14 天：食量 / 水量 / 排便 / 用药清单）

import * as store from '../store.js';
import { expandDay, summarizeDay } from '../schedule.js';
import {
  addDays,
  dateKey,
  dayLabel,
  doseText,
  escapeHtml,
  fmtNum,
  fullDateLabel,
  parseDateKey,
} from '../utils.js';

const DAYS = 14;

/** 某天的用药清单（按药品聚合，显示「药名 剂量 ×次数」） */
function medsOfDay(key) {
  const logs = store.logsOnDate(key).filter((l) => l.type === 'med');
  const map = new Map();
  for (const log of logs) {
    const name = log.medName || '用药';
    const dose = doseText(log.doseValue, log.doseUnit);
    const k = `${name}|${dose}`;
    if (!map.has(k)) map.set(k, { name, dose, count: 0 });
    map.get(k).count += 1;
  }
  return Array.from(map.values());
}

function dayRange() {
  const today = dateKey();
  const list = [];
  for (let i = 0; i < DAYS; i++) list.push(addDays(today, -i));
  // 把有记录但超出 14 天的日期也带上（最多再多 30 天）
  const extra = Array.from(new Set(store.state.logs.map((l) => l.date)))
    .filter((d) => !list.includes(d))
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 30);
  return [...list, ...extra].sort((a, b) => b.localeCompare(a));
}

function endOfDay(key) {
  return new Date(parseDateKey(key).getTime() + 86399999);
}

function poopSummary(key) {
  const poops = store.poopLogsOnDate(key);
  const tones = {};
  for (const p of poops) tones[p.condition] = (tones[p.condition] || 0) + 1;
  const detail = store.POOP_CONDITIONS.filter((c) => tones[c.id])
    .map((c) => `${c.label} ${tones[c.id]}`)
    .join(' · ');
  return { count: poops.length, detail };
}

function renderDayCard(key) {
  const today = dateKey();
  const feedCfg = store.state.settings.feed || {};
  const waterCfg = store.state.settings.water || {};
  const feed = store.intakeTotal(key, 'feed');
  const water = store.intakeTotal(key, 'water');
  const feedGoal = Math.max(1, Number(feedCfg.goal) || 0);
  const waterGoal = Math.max(1, Number(waterCfg.goal) || 0);
  const poop = poopSummary(key);
  const peeCount = store.peeLogsOnDate(key).length;
  const meds = medsOfDay(key);

  const slots = expandDay(store.state.meds, key);
  const doneSet = new Set(store.logsOnDate(key).filter((l) => l.type === 'med').map((l) => l.id));
  const ref = key === today ? new Date() : endOfDay(key);
  const summary = summarizeDay(slots, doneSet, ref);

  const isEmpty = !feed && !water && !poop.count && !peeCount && !meds.length && !slots.length;
  if (isEmpty) return '';

  const feedOver = feed > feedGoal;
  const waterOver = water > waterGoal;

  const medPills = meds
    .map(
      (m) =>
        `<span class="summary-pill">${escapeHtml(m.name)}${
          m.dose ? ' ' + escapeHtml(m.dose) : ''
        }<em>×${m.count}</em></span>`
    )
    .join('');
  const missedPill = summary.overdue.length
    ? `<span class="summary-pill is-warn">漏喂 ${summary.overdue.length} 项</span>`
    : '';
  const pendingPill = key === today && summary.upcoming.length
    ? `<span class="summary-pill is-muted">还有 ${summary.upcoming.length} 项待喂</span>`
    : '';

  const noMed =
    !medPills && !missedPill ? '<span class="summary-pill is-muted">无用药</span>' : '';

  return `
    <div class="summary-card" data-date="${key}">
      <div class="summary-head">
        <span class="summary-date">${fullDateLabel(key)}</span>
        <span class="summary-rel">${escapeHtml(dayLabel(key))}</span>
      </div>

      <div class="summary-stats">
        <div class="summary-stat">
          <span class="s-k">食量</span>
          <span class="s-v"><b>${fmtNum(feed)}</b><em>/${fmtNum(feedGoal)} ${escapeHtml(feedCfg.unit || 'g')}</em></span>
          ${feedOver ? `<span class="s-flag">+${fmtNum(feed - feedGoal)}</span>` : ''}
        </div>
        <div class="summary-stat">
          <span class="s-k">饮水</span>
          <span class="s-v"><b>${fmtNum(water)}</b><em>/${fmtNum(waterGoal)} ${escapeHtml(waterCfg.unit || 'ml')}</em></span>
          ${waterOver ? `<span class="s-flag">+${fmtNum(water - waterGoal)}</span>` : ''}
        </div>
        <div class="summary-stat">
          <span class="s-k">排便</span>
          <span class="s-v"><b>${poop.count}</b><em> 次</em></span>
          ${poop.detail ? `<span class="s-sub">${escapeHtml(poop.detail)}</span>` : ''}
        </div>
        <div class="summary-stat">
          <span class="s-k">排尿</span>
          <span class="s-v"><b>${peeCount}</b><em> 次</em></span>
        </div>
      </div>

      <div class="summary-meds">
        ${medPills}${missedPill}${pendingPill}${noMed}
      </div>
    </div>`;
}

export function renderSummaryHTML() {
  const cards = dayRange()
    .map((key) => renderDayCard(key))
    .filter(Boolean)
    .join('');

  return `
    <section class="view view-summary">
      <div class="section-head" style="margin-top:8px">
        <h2 class="section-title">每日总结</h2>
        <span class="section-note">最近 ${DAYS} 天</span>
      </div>
      ${
        cards ||
        `<div class="empty"><span class="empty-emoji">📋</span>还没有可以总结的记录<br>去「今日」记点东西吧</div>`
      }
    </section>`;
}

export function bindSummary(root) {
  // 点击某天 → 跳到今日页看那天的详情
  root.querySelectorAll('.summary-card').forEach((card) => {
    if (card.__bound) return;
    card.__bound = true;
    card.addEventListener('click', () => {
      const date = card.dataset.date;
      if (!date) return;
      store.state.dateKey = date;
      store.state.view = 'today';
      store.emit('date');
    });
  });
}
