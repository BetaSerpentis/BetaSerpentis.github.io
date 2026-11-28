// 墩墩健康 — 每日总结（最近 14 天：食量 / 水量 / 排便 / 用药清单）

import * as store from '../store.js';
import { expandDay, summarizeDay } from '../schedule.js';
import { openSheet, toast } from './sheet.js';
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

/** 把某天整理成结构化数据（渲染与复制共用） */
function dayData(key) {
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

  return {
    key,
    today,
    feedCfg,
    waterCfg,
    feed,
    water,
    feedGoal,
    waterGoal,
    poop,
    peeCount,
    meds,
    summary,
    isEmpty: !feed && !water && !poop.count && !peeCount && !meds.length && !slots.length,
  };
}

/** 某天的纯文本总结（用于复制到剪贴板） */
export function summaryTextForDay(key) {
  const d = dayData(key);
  if (d.isEmpty) return '';

  const lines = [`墩墩健康 · ${fullDateLabel(key)}（${dayLabel(key)}）`];
  const feedUnit = d.feedCfg.unit || 'g';
  const waterUnit = d.waterCfg.unit || 'ml';
  lines.push(
    `食量：${fmtNum(d.feed)} / ${fmtNum(d.feedGoal)} ${feedUnit}${
      d.feed > d.feedGoal ? `（超出 ${fmtNum(d.feed - d.feedGoal)}）` : ''
    }`
  );
  lines.push(
    `饮水：${fmtNum(d.water)} / ${fmtNum(d.waterGoal)} ${waterUnit}${
      d.water > d.waterGoal ? `（超出 ${fmtNum(d.water - d.waterGoal)}）` : ''
    }`
  );
  lines.push(`排便：${d.poop.count} 次${d.poop.detail ? `（${d.poop.detail}）` : ''}`);
  lines.push(`排尿：${d.peeCount} 次`);

  if (d.meds.length) {
    const medText = d.meds.map((m) => `${m.name}${m.dose ? ' ' + m.dose : ''}×${m.count}`).join('、');
    const tails = [];
    if (d.summary.overdue.length) tails.push(`漏喂 ${d.summary.overdue.length} 项`);
    if (d.key === dateKey() && d.summary.upcoming.length) tails.push(`还有 ${d.summary.upcoming.length} 项待喂`);
    lines.push(`用药：${medText}${tails.length ? `（${tails.join('，')}）` : ''}`);
  } else {
    lines.push(`用药：无${
      d.summary.overdue.length ? `（漏喂 ${d.summary.overdue.length} 项）` : ''
    }`);
  }

  return lines.join('\n');
}

/** 整个列表的纯文本 */
export function summaryTextAll() {
  return dayRange()
    .map((key) => summaryTextForDay(key))
    .filter(Boolean)
    .join('\n\n');
}

function renderDayCard(key) {
  const d = dayData(key);
  if (d.isEmpty) return '';

  const feedOver = d.feed > d.feedGoal;
  const waterOver = d.water > d.waterGoal;

  const medPills = d.meds
    .map(
      (m) =>
        `<span class="summary-pill">${escapeHtml(m.name)}${
          m.dose ? ' ' + escapeHtml(m.dose) : ''
        }<em>×${m.count}</em></span>`
    )
    .join('');
  const missedPill = d.summary.overdue.length
    ? `<span class="summary-pill is-warn">漏喂 ${d.summary.overdue.length} 项</span>`
    : '';
  const pendingPill = key === dateKey() && d.summary.upcoming.length
    ? `<span class="summary-pill is-muted">还有 ${d.summary.upcoming.length} 项待喂</span>`
    : '';

  const noMed = !medPills && !missedPill ? '<span class="summary-pill is-muted">无用药</span>' : '';

  return `
    <div class="summary-card" data-date="${key}">
      <div class="summary-head">
        <span class="summary-date">${fullDateLabel(key)}</span>
        <span class="summary-rel">${escapeHtml(dayLabel(key))}</span>
        <button class="summary-copy" type="button" data-copy-day="${key}" aria-label="复制这一天">复制</button>
      </div>

      <div class="summary-stats">
        <div class="summary-stat">
          <span class="s-k">食量</span>
          <span class="s-v"><b>${fmtNum(d.feed)}</b><em>/${fmtNum(d.feedGoal)} ${escapeHtml(d.feedCfg.unit || 'g')}</em></span>
          ${feedOver ? `<span class="s-flag">+${fmtNum(d.feed - d.feedGoal)}</span>` : ''}
        </div>
        <div class="summary-stat">
          <span class="s-k">饮水</span>
          <span class="s-v"><b>${fmtNum(d.water)}</b><em>/${fmtNum(d.waterGoal)} ${escapeHtml(d.waterCfg.unit || 'ml')}</em></span>
          ${waterOver ? `<span class="s-flag">+${fmtNum(d.water - d.waterGoal)}</span>` : ''}
        </div>
        <div class="summary-stat">
          <span class="s-k">排便</span>
          <span class="s-v"><b>${d.poop.count}</b><em> 次</em></span>
          ${d.poop.detail ? `<span class="s-sub">${escapeHtml(d.poop.detail)}</span>` : ''}
        </div>
        <div class="summary-stat">
          <span class="s-k">排尿</span>
          <span class="s-v"><b>${d.peeCount}</b><em> 次</em></span>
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
        <button class="summary-copy-all" type="button" data-copy-all>复制全部</button>
      </div>
      ${
        cards ||
        `<div class="empty"><span class="empty-emoji">📋</span>还没有可以总结的记录<br>去「今日」记点东西吧</div>`
      }
    </section>`;
}

/** 复制文本：优先 Clipboard API，退回 execCommand，再不行就弹层让用户手动复制 */
async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {
    // 继续尝试兜底方案
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;';
    document.body.append(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) {
    return false;
  }
}

function showCopyFallback(text) {
  openSheet({
    title: '手动复制',
    body: `<p style="font-size:13px;color:var(--ink-soft);margin-bottom:9px">系统不允许自动复制，长按下面文字全选复制即可。</p>
           <textarea class="copy-area" readonly>${escapeHtml(text)}</textarea>`,
    foot: `<button class="btn-primary" data-act="ok">知道了</button>`,
    onMount(api) {
      const area = api.body.querySelector('.copy-area');
      if (area) {
        area.focus();
        area.select();
      }
      api.foot.querySelector('[data-act="ok"]').addEventListener('click', () => api.close());
    },
  });
}

async function doCopy(text, okMessage) {
  if (!text) {
    toast('没有可复制的内容');
    return;
  }
  const ok = await copyText(text);
  if (ok) toast(okMessage);
  else showCopyFallback(text);
}

export function bindSummary(root) {
  // 点卡片跳到那一天的今日页
  root.querySelectorAll('.summary-card').forEach((card) => {
    if (card.__bound) return;
    card.__bound = true;
    card.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-copy-day]')) return; // 复制按钮不触发跳转
      const date = card.dataset.date;
      if (!date) return;
      store.state.dateKey = date;
      store.state.view = 'today';
      store.emit('date');
    });
  });

  // 复制单日
  root.querySelectorAll('[data-copy-day]').forEach((btn) => {
    if (btn.__bound) return;
    btn.__bound = true;
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      doCopy(summaryTextForDay(btn.dataset.copyDay), '已复制这一天的总结');
    });
  });

  // 复制全部
  const copyAll = root.querySelector('[data-copy-all]');
  if (copyAll && !copyAll.__bound) {
    copyAll.__bound = true;
    copyAll.addEventListener('click', () => {
      doCopy(summaryTextAll(), '已复制全部总结');
    });
  }
}
