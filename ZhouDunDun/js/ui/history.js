// 墩墩健康 — 记录页

import * as store from '../store.js';
import { expandDay, summarizeDay } from '../schedule.js';
import { addDays, dateKey, dayLabel, doseText, escapeHtml, fmtNum, fullDateLabel, humanDelta } from '../utils.js';
import { toast } from './sheet.js';

let filter = 'all'; // all | med | intake

export function setFilter(next) {
  filter = next;
}

function recordDates() {
  const today = dateKey();
  const set = new Set(store.loggedDates());
  for (let i = 0; i < 7; i++) set.add(addDays(today, -i));
  return Array.from(set).sort((a, b) => b.localeCompare(a)).slice(0, 30);
}

function timeOf(log) {
  if (log.type === 'med') return log.actualTime || log.slot || '--:--';
  const d = new Date(log.doneAt || Date.now());
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function renderRecord(log, { deletable = true } = {}) {
  const isMed = log.type === 'med';
  const typeCls = isMed ? 'is-med' : log.type === 'water' ? 'is-water' : 'is-feed';

  if (isMed) {
    const dose = doseText(log.doseValue, log.doseUnit);
    return `
      <div class="record ${typeCls}" data-log-id="${escapeHtml(log.id)}">
        <div class="r-icon">💊</div>
        <div class="r-time">${escapeHtml(timeOf(log))}</div>
        <div class="r-body">
          <div class="r-title">${escapeHtml(log.medName || '用药')}</div>
          <div class="r-sub">${escapeHtml(dose || '未记录剂量')}${
      log.slot && log.actualTime && log.actualTime !== log.slot ? ` · 计划 ${escapeHtml(log.slot)}` : ''
    }</div>
        </div>
        ${deletable ? '<button class="r-del" type="button" aria-label="删除">✕</button>' : ''}
      </div>`;
  }

  if (log.type === 'poop') {
    const cond = store.POOP_CONDITIONS.find((c) => c.id === log.condition);
    return `
      <div class="record is-poop" data-log-id="${escapeHtml(log.id)}">
        <div class="r-icon">💩</div>
        <div class="r-time">${escapeHtml(timeOf(log))}</div>
        <div class="r-body">
          <div class="r-title">排便 · ${escapeHtml(cond ? cond.label : '未记录')}</div>
          <div class="r-sub">${log.note ? escapeHtml(log.note) : '已记录'}</div>
        </div>
        ${deletable ? '<button class="r-del" type="button" aria-label="删除">✕</button>' : ''}
      </div>`;
  }

  if (log.type === 'pee') {
    return `
      <div class="record is-pee" data-log-id="${escapeHtml(log.id)}">
        <div class="r-icon">💧</div>
        <div class="r-time">${escapeHtml(timeOf(log))}</div>
        <div class="r-body">
          <div class="r-title">排尿</div>
          <div class="r-sub">${log.note ? escapeHtml(log.note) : '已记录'}</div>
        </div>
        ${deletable ? '<button class="r-del" type="button" aria-label="删除">✕</button>' : ''}
      </div>`;
  }

  const unit = log.unit || '';
  const delta = Number(log.delta) || 0;
  const sign = delta > 0 ? '+' : '';
  const label =
    (store.state.settings[log.type] && store.state.settings[log.type].name) ||
    (log.type === 'water' ? '饮水' : '罐头');
  return `
    <div class="record ${typeCls}" data-log-id="${escapeHtml(log.id)}">
      <div class="r-icon">${log.type === 'water' ? '💧' : '🍚'}</div>
      <div class="r-time">${escapeHtml(timeOf(log))}</div>
      <div class="r-body">
        <div class="r-title">${label} ${sign}${fmtNum(delta)} ${escapeHtml(unit)}</div>
        <div class="r-sub">${
          delta < 0 ? '手动减少' : `记一笔 · ${humanDelta(Date.now() - (log.doneAt || Date.now()))}前`
        }</div>
      </div>
      ${deletable ? '<button class="r-del" type="button" aria-label="删除">✕</button>' : ''}
    </div>`;
}

export function renderHistoryHTML() {
  const dates = recordDates();
  const groups = [];

  for (const key of dates) {
    const logs = store.logsOnDate(key);
    if (!logs.length && filter !== 'all') continue;

    const slots = expandDay(store.state.meds, key);
    const doneSet = new Set(logs.filter((l) => l.type === 'med').map((l) => l.id));
    const summary = summarizeDay(slots, doneSet, new Date());
    const missed = key === dateKey() ? 0 : summary.overdue.length;

    let visible = logs;
    if (filter === 'med') visible = logs.filter((l) => l.type === 'med');
    if (filter === 'intake') visible = logs.filter((l) => l.type !== 'med');

    if (!visible.length && !missed) continue;

    const feedTotal = store.intakeTotal(key, 'feed');
    const waterTotal = store.intakeTotal(key, 'water');
    const poopCount = store.poopLogsOnDate(key).length;
    const peeCount = store.peeLogsOnDate(key).length;
    const sumParts = [];
    if (feedTotal) sumParts.push(`粮 ${fmtNum(feedTotal)}${store.state.settings.feed.unit || 'g'}`);
    if (waterTotal) sumParts.push(`水 ${fmtNum(waterTotal)}${store.state.settings.water.unit || 'ml'}`);
    if (poopCount) sumParts.push(`便 ${poopCount} 次`);
    if (peeCount) sumParts.push(`尿 ${peeCount} 次`);

    groups.push(`
      <div class="record-group">
        <div class="record-group-head">
          <span>${fullDateLabel(key)}</span>
          <span>${escapeHtml(dayLabel(key))}</span>
          ${missed ? `<span class="missed">漏喂 ${missed} 项</span>` : `<span class="sum">${sumParts.join(' · ')}</span>`}
        </div>
        <div class="record-list">
          ${
            visible.length
              ? visible
                  .slice()
                  .sort((a, b) => {
                    const ta = a.type === 'med' ? a.slot || '' : timeOf(a);
                    const tb = b.type === 'med' ? b.slot || '' : timeOf(b);
                    return ta.localeCompare(tb);
                  })
                  .map((log) => renderRecord(log))
                  .join('')
              : '<div class="empty" style="padding:14px"><span class="empty-emoji">📝</span>这天没有记录</div>'
          }
        </div>
      </div>`);
  }

  const tabs = [
    ['all', '全部'],
    ['med', '用药'],
    ['intake', '饮食'],
  ];

  return `
    <section class="view view-history">
      <div class="record-tabs">
        ${tabs
          .map(
            ([id, label]) =>
              `<button class="chip ${filter === id ? 'is-active' : ''}" type="button" data-filter="${id}">${label}</button>`
          )
          .join('')}
      </div>
      ${
        groups.length
          ? groups.join('')
          : `<div class="empty" style="margin-top:16px"><span class="empty-emoji">🗒️</span>还没有任何记录<br>去「今日」打卡吧</div>`
      }
    </section>`;
}

export function bindHistory(root) {
  root.querySelectorAll('[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      filter = btn.dataset.filter;
      store.emit('filter');
    });
  });

  root.querySelectorAll('.record').forEach((row) => {
    row.addEventListener('click', async (ev) => {
      const delBtn = ev.target.closest('.r-del');
      if (!delBtn) return;
      ev.stopPropagation();
      const id = row.dataset.logId;
      const log = store.state.logMap.get(id);
      if (!log) return;
      await store.removeLog(id);
      toast('已删除这条记录', {
        actionText: '撤销',
        onAction: async () => {
          await store.restoreLastDeleted();
        },
        duration: 3200,
      });
    });
  });
}
