// 墩墩健康 — 今日页（食水进度 + 用药时间线）

import * as store from '../store.js';
import { expandDay, summarizeDay, safeStep } from '../schedule.js';
import {
  addDays,
  dateKey,
  dayLabel,
  doseText,
  fullDateLabel,
  humanDelta,
  fmtNum,
  escapeHtml,
} from '../utils.js';
import { openSheet, toast, confirmDialog } from './sheet.js';

const CHECK_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>';

const INTAKE_META = {
  feed: { emoji: '🥫', fallbackName: '罐头', fallbackStep: 15 },
  water: { emoji: '💧', fallbackName: '饮水', fallbackStep: 50 },
};

export function scheduleShortLabel(sch) {
  if (!sch) return '';
  if (sch.type === 'fixed') {
    const n = (sch.times || []).length;
    return n > 1 ? `每天 ${n} 次` : '每天 1 次';
  }
  if (sch.type === 'weekly') {
    const days = (sch.weekdays || []).map(Number).sort();
    if (!days.length) return '每周';
    const names = days.map((d) => '日一二三四五六'[d]).join('、');
    return `每周${names}`;
  }
  if (sch.type === 'intervalH') return `每 ${Number(sch.every) || 1} 小时`;
  if (sch.type === 'intervalD') return `每 ${Number(sch.every) || 1} 天`;
  return '';
}

export function computeToday() {
  const key = store.state.dateKey;
  const slots = expandDay(store.state.meds, key);
  const doneSet = store.logIdSetOnDate(key);
  const summary = summarizeDay(slots, doneSet, new Date());
  return { key, slots, doneSet, summary };
}

function slotMeta(slot) {
  const sch = (slot.med.schedules || []).find((s) => s.id === slot.scheduleId);
  const parts = [];
  const dose = doseText(slot.doseValue, slot.doseUnit);
  if (dose) parts.push(`<span class="dose">${escapeHtml(dose)}</span>`);
  const s = scheduleShortLabel(sch);
  if (s) parts.push(escapeHtml(s));
  return parts.join(' · ') || '按计划服用';
}

function renderSlot(slot) {
  const log = store.state.logMap.get(slot.key);
  const now = Date.now();
  const isDone = !!log;
  const prefs = store.state.settings.prefs || {};
  const overdueVisible = prefs.inAppReminder !== false && prefs.overdueHighlight !== false;
  const isOverdue = !isDone && slot.at.getTime() <= now && overdueVisible;
  const classes = ['slot'];
  if (isDone) classes.push('is-done');
  else if (isOverdue) classes.push('is-overdue');
  else classes.push('is-future');

  const photo = slot.med.__url ? `<img src="${slot.med.__url}" alt="">` : '💊';

  let timeExtra = '';
  if (isDone && log.doneAt) {
    const d = new Date(log.doneAt);
    timeExtra = `<span class="late" style="color:var(--green)">${String(d.getHours()).padStart(2, '0')}:${String(
      d.getMinutes()
    ).padStart(2, '0')}</span>`;
  } else if (isOverdue) {
    timeExtra = `<span class="late">逾期 ${humanDelta(now - slot.at.getTime())}</span>`;
  }

  return `
    <div class="${classes.join(' ')}" data-key="${escapeHtml(slot.key)}" style="--slot-color:${
    slot.med.color || '#f97316'
  }">
      <button class="slot-check" type="button" aria-label="${isDone ? '取消完成' : '标记完成'}" aria-pressed="${
    isDone ? 'true' : 'false'
  }">
        <span class="ring">${CHECK_SVG}</span>
      </button>
      <div class="slot-photo">${photo}</div>
      <div class="slot-main">
        <div class="slot-name">${escapeHtml(slot.medName)}</div>
        <div class="slot-meta">${slotMeta(slot)}${
    log && log.actualTime && log.actualTime !== slot.time ? ` · 补记 ${escapeHtml(log.actualTime)}` : ''
  }</div>
      </div>
      <div class="slot-time">${escapeHtml(slot.time)}${timeExtra}</div>
      <button class="slot-more" type="button" aria-label="更多">⋯</button>
    </div>`;
}

function renderIntake(type) {
  const key = store.state.dateKey;
  const meta = INTAKE_META[type];
  const cfg = store.state.settings[type] || {};
  const total = store.intakeTotal(key, type);
  const goal = Math.max(1, Number(cfg.goal) || 0);
  const over = total > goal;
  const pct = Math.min(100, Math.max(0, (total / goal) * 100));
  const unit = cfg.unit || (type === 'feed' ? 'g' : 'ml');
  const name = cfg.name || meta.fallbackName;
  const step = safeStep(cfg.step, meta.fallbackStep);
  const overFlag = over ? `<span class="over-flag">+${fmtNum(total - goal)}</span>` : '';

  return `
    <div class="intake-card ${over ? 'is-over' : ''}" data-type="${type}" data-total="${total}" data-goal="${goal}">
      <div class="intake-head">
        <span class="intake-name"><span class="ico">${meta.emoji}</span>${escapeHtml(name)}</span>
        <span class="intake-value ${over ? 'is-over' : ''}">
          <b>${fmtNum(total)}</b> / ${fmtNum(goal)} ${escapeHtml(unit)}${overFlag}
        </span>
      </div>
      <div class="intake-controls">
        <button class="step-btn minus" type="button" data-sign="-1" aria-label="减 ${fmtNum(step)}">
          <span class="sign">－</span>${fmtNum(step)}
        </button>
        <div class="progress"><div class="progress-fill" style="width:${pct.toFixed(1)}%"></div></div>
        <button class="step-btn plus" type="button" data-sign="1" aria-label="加 ${fmtNum(step)}">
          <span class="sign">＋</span>${fmtNum(step)}
        </button>
      </div>
    </div>`;
}

function poopChips(poops) {
  return poops
    .map((p) => {
      const d = new Date(p.doneAt || Date.now());
      const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      const cond = store.POOP_CONDITIONS.find((c) => c.id === p.condition);
      return `<button class="poop-chip tone-${cond ? cond.tone : 'ok'}" type="button" data-poop-id="${escapeHtml(
        p.id
      )}">
        <span class="poop-time">${hhmm}</span>
        <span class="poop-cond">${escapeHtml(cond ? cond.label : '未记录')}</span>
        <span class="poop-x" aria-hidden="true">✕</span>
      </button>`;
    })
    .join('');
}

function peeChips(pees) {
  return pees
    .map((p) => {
      const d = new Date(p.doneAt || Date.now());
      const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      return `<button class="poop-chip tone-pee" type="button" data-poop-id="${escapeHtml(p.id)}">
        <span class="poop-time">${hhmm}</span>
        <span class="poop-x" aria-hidden="true">✕</span>
      </button>`;
    })
    .join('');
}

function excreteSummaryText(key) {
  const poop = store.poopLogsOnDate(key).length;
  const pee = store.peeLogsOnDate(key).length;
  const parts = [];
  if (poop) parts.push(`便 ${poop}`);
  if (pee) parts.push(`尿 ${pee}`);
  return parts.join(' · ');
}

function renderPoop(key) {
  const poops = store.poopLogsOnDate(key);
  const pees = store.peeLogsOnDate(key);

  const tones = {};
  for (const p of poops) tones[p.condition] = (tones[p.condition] || 0) + 1;
  const toneText = store.POOP_CONDITIONS.filter((c) => tones[c.id])
    .map((c) => `${c.label} ${tones[c.id]}`)
    .join(' · ');

  const lastPee = pees.length ? pees[pees.length - 1] : null;
  const lastPeeTime = lastPee
    ? (() => {
        const d = new Date(lastPee.doneAt || Date.now());
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      })()
    : '';

  return `
    <div class="excrete-card">
      <div class="excrete-row" data-kind="poop" data-count="${poops.length}">
        <div class="excrete-head">
          <span class="excrete-name"><span class="ico">💩</span>排便</span>
          <span class="excrete-count"><b>${poops.length}</b> 次</span>
          ${toneText ? `<span class="excrete-detail">${escapeHtml(toneText)}</span>` : ''}
          <button class="excrete-add" type="button" data-act="add-poop" aria-label="记一次排便">＋</button>
        </div>
        ${poops.length ? `<div class="poop-chips">${poopChips(poops)}</div>` : ''}
      </div>

      <div class="excrete-row" data-kind="pee" data-count="${pees.length}">
        <div class="excrete-head">
          <span class="excrete-name"><span class="ico">💧</span>排尿</span>
          <span class="excrete-count"><b>${pees.length}</b> 次</span>
          ${lastPeeTime ? `<span class="excrete-detail">最近 ${lastPeeTime}</span>` : ''}
          <button class="excrete-add" type="button" data-act="add-pee" aria-label="记一次排尿">＋</button>
        </div>
        ${pees.length ? `<div class="poop-chips">${peeChips(pees)}</div>` : ''}
      </div>
    </div>`;
}

function openPoopSheet() {
  let condition = 'normal';
  const chips = store.POOP_CONDITIONS.map(
    (c) =>
      `<button class="poop-cond-btn ${c.id === condition ? 'is-on' : ''}" type="button" data-cond="${c.id}">
         ${escapeHtml(c.label)}
       </button>`
  ).join('');

  openSheet({
    title: '记一次排便',
    body: `
      <div class="form-group">
        <label class="form-label">状况</label>
        <div class="poop-cond-grid">${chips}</div>
      </div>
      <div class="form-group">
        <label class="form-label" for="poop-note">备注（可选）</label>
        <input id="poop-note" type="text" maxlength="120" placeholder="例如：有点黏、量少">
      </div>
    `,
    foot: `<button class="btn-ghost" data-act="cancel">取消</button>
           <button class="btn-primary" data-act="save">保存</button>`,
    onMount(api) {
      api.body.querySelectorAll('[data-cond]').forEach((btn) => {
        btn.addEventListener('click', () => {
          condition = btn.dataset.cond;
          api.body.querySelectorAll('[data-cond]').forEach((b) => b.classList.toggle('is-on', b === btn));
        });
      });
      api.foot.querySelector('[data-act="cancel"]').addEventListener('click', () => api.close());
      api.foot.querySelector('[data-act="save"]').addEventListener('click', async () => {
        const note = api.body.querySelector('#poop-note');
        await store.addPoop({ condition, note: note ? note.value.trim() : '' }, store.state.dateKey);
        api.close();
        toast('已记录一次排便');
      });
    },
  });
}

async function addPeeQuick() {
  await store.addPee({}, store.state.dateKey);
  toast('已记录一次排尿', {
    actionText: '撤销',
    onAction: async () => {
      await store.undoLastPee();
    },
  });
}

function reopenPoopConfirm(logId) {
  const log = store.state.logMap.get(logId);
  if (!log) return;
  confirmDialog({
    title: '删除这条排便记录？',
    message: `${store.poopConditionLabel(log.condition)}${log.note ? ' · ' + escapeHtml(log.note) : ''}`,
    confirmText: '删除',
    danger: true,
  }).then(async (ok) => {
    if (!ok) return;
    await store.removeLog(logId);
    toast('已删除', { actionText: '撤销', onAction: () => store.restoreLastDeleted() });
  });
}

function renderStatusBar(key, slots, summary) {
  const prefs = store.state.settings.prefs || {};
  const remind = prefs.inAppReminder !== false;
  const overdueVisible = remind && prefs.overdueHighlight !== false;
  let cls = '';
  let html = '';
  if (!slots.length) {
    cls = 'is-clear';
    html = '<span class="dot"></span>今天没有用药安排';
  } else if (summary.overdue.length && overdueVisible) {
    cls = 'is-overdue';
    const first = summary.overdue[0];
    html = `<span class="dot"></span><span class="sb-text">逾期 <strong>${
      summary.overdue.length
    }</strong> 项 · ${first.time} ${escapeHtml(first.medName)}（${humanDelta(
      Date.now() - first.at.getTime()
    )}前）</span>`;
  } else if (summary.next) {
    html = `<span class="dot"></span><span class="sb-text">下次 <strong>${
      summary.next.time
    }</strong> ${escapeHtml(summary.next.medName)} ${escapeHtml(
      doseText(summary.next.doseValue, summary.next.doseUnit)
    )}</span>`;
  } else {
    cls = 'is-clear';
    html = '<span class="dot"></span><span class="sb-text">今天的药都喂完啦，真棒 🎉</span>';
  }
  return `<div class="statusbar ${cls}">${html}</div>`;
}

function renderSlotList(key, slots, summary) {
  const isToday = key === dateKey();
  if (!slots.length) {
    return `<div class="empty">
      <span class="empty-emoji">💊</span>
      ${isToday ? '还没有用药安排' : '这天没有用药安排'}<br>
      <span class="link" data-act="goto-settings">去设置里添加墩墩的药</span>
    </div>`;
  }

  // 未完成的排前面（各自再按时间排序），这样最上面永远是还没喂的
  const doneSet = store.logIdSetOnDate(key);
  const ordered = slots.slice().sort((a, b) => {
    const aDone = doneSet.has(a.key) ? 1 : 0;
    const bDone = doneSet.has(b.key) ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    return a.at - b.at || a.medName.localeCompare(b.medName, 'zh');
  });
  return ordered.map(renderSlot).join('');
}

function medProgressText(slots, summary) {
  return slots.length ? `${summary.doneCount}/${summary.total} 已完成` : '';
}

export function renderTodayHTML() {
  const { key, slots, summary } = computeToday();
  const isToday = key === dateKey();
  const rel = dayLabel(key);
  const relHtml = /^\d/.test(rel) ? '' : `<span class="rel">${rel}</span>`;

  return `
    <section class="view view-today" data-date="${key}">
      <div class="day-switch">
        <button class="day-switch-btn" type="button" data-day="-1" aria-label="前一天">‹</button>
        <div class="day-switch-label">
          ${fullDateLabel(key)} ${relHtml}
          ${isToday ? '' : '<button class="back" type="button" data-day="today">回到今天</button>'}
        </div>
        <button class="day-switch-btn" type="button" data-day="1" aria-label="后一天">›</button>
      </div>

      ${renderStatusBar(key, slots, summary)}

      <div class="section-head">
        <h2 class="section-title">${isToday ? '今日饮食' : '饮食记录'}</h2>
      </div>
      ${renderIntake('feed')}
      ${renderIntake('water')}

      <div class="section-head">
        <h2 class="section-title">${isToday ? '今日用药' : '用药安排'}</h2>
        <span class="section-note" data-role="med-progress">${medProgressText(slots, summary)}</span>
      </div>
      <div class="slot-list">${renderSlotList(key, slots, summary)}</div>

      <div class="section-head">
        <h2 class="section-title">${isToday ? '今日排泄' : '排泄记录'}</h2>
        <span class="section-note" data-role="excrete-progress">${excreteSummaryText(key)}</span>
      </div>
      ${renderPoop(key)}
    </section>`;
}

/**
 * 局部刷新（避免整页重建导致的闪烁）
 * @param {HTMLElement} root
 * @param {'slots'|'intake'|'all'} kind
 */
export function refreshToday(root, kind = 'all') {
  if (!root) return;
  const { key, slots, summary } = computeToday();

  if (kind === 'all' || kind === 'slots') {
    const statusEl = root.querySelector('.statusbar');
    if (statusEl) statusEl.outerHTML = renderStatusBar(key, slots, summary);
    const listEl = root.querySelector('.slot-list');
    if (listEl) listEl.innerHTML = renderSlotList(key, slots, summary);
    const note = root.querySelector('[data-role="med-progress"]');
    if (note) note.textContent = medProgressText(slots, summary);
    bindSlots(root);
  }

  if (kind === 'all' || kind === 'intake' || kind === 'poop') {
    const poopCard = root.querySelector('.excrete-card');
    if (poopCard) {
      const tmp = document.createElement('div');
      tmp.innerHTML = renderPoop(store.state.dateKey).trim();
      poopCard.outerHTML = tmp.firstElementChild.outerHTML;
    }
    const excreteNote = root.querySelector('[data-role="excrete-progress"]');
    if (excreteNote) excreteNote.textContent = excreteSummaryText(store.state.dateKey);
    bindPoop(root);
  }

  if (kind === 'all' || kind === 'intake') {
    for (const type of ['feed', 'water']) {
      const card = root.querySelector(`.intake-card[data-type="${type}"]`);
      if (!card) continue;
      const tmp = document.createElement('div');
      tmp.innerHTML = renderIntake(type).trim();
      const fresh = tmp.firstElementChild;
      card.outerHTML = fresh.outerHTML;
    }
    bindIntake(root);
  }
}

// ---------------- 交互 ----------------

function findSlot(key) {
  const { slots } = computeToday();
  return slots.find((s) => s.key === key) || null;
}

async function toggleSlotByKey(key) {
  const slot = findSlot(key);
  if (!slot) return;
  const wasDone = store.isSlotDone(slot);
  await store.toggleSlot(slot);
  if (wasDone) {
    toast(`已取消：${slot.time} ${slot.medName}`);
  } else {
    toast(`已打卡：${slot.time} ${slot.medName} ${doseText(slot.doseValue, slot.doseUnit)}`);
  }
}

function bindSlotDetail(card) {
  const key = card.dataset.key;
  const slot = findSlot(key);
  if (!slot) return;
  const log = store.state.logMap.get(key);
  const med = slot.med;
  const sch = (med.schedules || []).find((s) => s.id === slot.scheduleId);

  openSheet({
    title: `${slot.time} ${slot.medName}`,
    body: `
      <div class="settings-card" style="margin-bottom:12px">
        <div class="field-row">
          <div class="field-label">计划剂量</div>
          <div class="field-control" style="font-weight:700">${escapeHtml(
            doseText(slot.doseValue, slot.doseUnit) || '未填写'
          )}</div>
        </div>
        <div class="field-row">
          <div class="field-label">服药计划</div>
          <div class="field-control" style="color:var(--muted);font-size:13px">${escapeHtml(
            scheduleShortLabel(sch)
          )}</div>
        </div>
        ${
          med.note
            ? `<div class="field-row"><div class="field-label">备注<span class="field-hint">${escapeHtml(
                med.note
              )}</span></div></div>`
            : ''
        }
        ${
          log
            ? `<div class="field-row"><div class="field-label">已打卡</div><div class="field-control" style="color:var(--green);font-weight:700">${
                log.actualTime || slot.time
              }</div></div>`
            : ''
        }
      </div>

      ${
        log
          ? ''
          : `<div class="form-group">
              <label class="form-label">补记时间（默认按计划时间）</label>
              <input type="time" id="sheet-slot-time" value="${slot.time}">
            </div>
            <div class="form-group">
              <label class="form-label">本次实际剂量</label>
              <div class="form-row">
                <input type="number" id="sheet-dose-value" inputmode="decimal" step="0.25" min="0"
                  value="${slot.doseValue != null ? slot.doseValue : ''}" placeholder="手填数字">
                <select id="sheet-dose-unit" class="shrink">
                  ${unitOptions(med.doseUnit)}
                </select>
              </div>
            </div>`
      }
    `,
    foot: log
      ? `<button class="btn-ghost" data-act="cancel">收起</button>
         <button class="btn-danger" data-act="undo">取消这次打卡</button>`
      : `<button class="btn-ghost" data-act="cancel">取消</button>
         <button class="btn-primary" data-act="done">标记已喂</button>`,
    onMount(api) {
      const close = () => api.close();
      api.foot.querySelector('[data-act="cancel"]').addEventListener('click', close);
      const undoBtn = api.foot.querySelector('[data-act="undo"]');
      if (undoBtn) {
        undoBtn.addEventListener('click', async () => {
          await store.toggleSlot(slot);
          close();
          toast(`已取消：${slot.time} ${slot.medName}`);
        });
      }
      const doneBtn = api.foot.querySelector('[data-act="done"]');
      if (doneBtn) {
        doneBtn.addEventListener('click', async () => {
          const t = api.body.querySelector('#sheet-slot-time');
          const v = api.body.querySelector('#sheet-dose-value');
          const u = api.body.querySelector('#sheet-dose-unit');
          const extra = {};
          const timeVal = t && t.value ? t.value : slot.time;
          if (timeVal && timeVal !== slot.time) extra.actualTime = timeVal;
          const doseVal = v && v.value !== '' ? Number(v.value) : null;
          if (doseVal != null && isFinite(doseVal) && doseVal !== slot.doseValue) {
            extra.doseValue = doseVal;
            extra.doseUnit = u ? u.value : slot.doseUnit;
          }
          await store.toggleSlot(slot, extra);
          close();
          toast(`已打卡：${timeVal} ${slot.medName}`);
        });
      }
    },
  });
}

function unitOptions(current) {
  const units = ['片', '粒', 'ml', 'g', '袋', '滴', '勺', '包', '次'];
  const list = current && !units.includes(current) ? [current, ...units] : units;
  return list
    .map((u) => `<option value="${escapeHtml(u)}"${u === current ? ' selected' : ''}>${escapeHtml(u)}</option>`)
    .join('');
}

function bindSlots(root) {
  root.querySelectorAll('.slot').forEach((card) => {
    if (card.__bound) return;
    card.__bound = true;
    const check = card.querySelector('.slot-check');
    const more = card.querySelector('.slot-more');
    const main = card.querySelector('.slot-main');

    check.addEventListener('click', async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      await toggleSlotByKey(card.dataset.key);
    });
    more.addEventListener('click', (ev) => {
      ev.stopPropagation();
      bindSlotDetail(card);
    });
    main.addEventListener('click', () => bindSlotDetail(card));
  });
}

/** 食水加减（单击一步，长按连加；松手时合并成一条记录） */
function bindIntakeCard(card) {
  if (card.__bound) return;
  card.__bound = true;

  const type = card.dataset.type;
  const meta = INTAKE_META[type];
  const cfg = store.state.settings[type] || {};
  const step = safeStep(cfg.step, meta.fallbackStep);
  const valueEl = card.querySelector('.intake-value b');
  const fillEl = card.querySelector('.progress-fill');
  const goal = Number(card.dataset.goal) || 1;
  const baseTotal = Number(card.dataset.total) || 0;

  let acc = 0;
  let holdTimer = null;
  let repeatTimer = null;
  let pressing = false;

  const preview = (total) => {
    const over = total > goal;
    const pct = Math.min(100, Math.max(0, (total / goal) * 100));
    valueEl.textContent = fmtNum(total);
    fillEl.style.width = `${pct.toFixed(1)}%`;
    card.classList.toggle('is-over', over);
    const valueBox = card.querySelector('.intake-value');
    valueBox.classList.toggle('is-over', over);
    const flag = valueBox.querySelector('.over-flag');
    if (over) {
      if (flag) flag.textContent = `+${fmtNum(total - goal)}`;
      else {
        const span = document.createElement('span');
        span.className = 'over-flag';
        span.textContent = `+${fmtNum(total - goal)}`;
        valueBox.append(span);
      }
    } else if (flag) {
      flag.remove();
    }
  };

  const commit = async () => {
    const delta = acc;
    acc = 0;
    if (!delta) return;
    await store.addIntake(type, delta);
  };

  const bump = (sign) => {
    const next = baseTotal + acc + sign * step;
    if (next < 0) return; // 不允许负摄入
    acc += sign * step;
    preview(baseTotal + acc);
    if (navigator.vibrate && !pressing) navigator.vibrate(4);
  };

  card.querySelectorAll('.step-btn').forEach((btn) => {
    const sign = Number(btn.dataset.sign);

    btn.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      pressing = true;
      bump(sign);
      holdTimer = setTimeout(() => {
        repeatTimer = setInterval(() => {
          if (!pressing) return;
          bump(sign);
        }, 110);
      }, 380);
    });

    const stop = () => {
      if (!pressing) return;
      pressing = false;
      clearTimeout(holdTimer);
      clearInterval(repeatTimer);
      holdTimer = null;
      repeatTimer = null;
      commit();
    };

    btn.addEventListener('pointerup', stop);
    btn.addEventListener('pointercancel', stop);
    btn.addEventListener('pointerleave', stop);
    btn.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        bump(sign);
        commit();
      }
    });
  });
}

function bindIntake(root) {
  root.querySelectorAll('.intake-card').forEach(bindIntakeCard);
}

function bindPoop(root) {
  const addPoop = root.querySelector('[data-act="add-poop"]');
  if (addPoop && !addPoop.__bound) {
    addPoop.__bound = true;
    addPoop.addEventListener('click', () => openPoopSheet());
  }
  const addPee = root.querySelector('[data-act="add-pee"]');
  if (addPee && !addPee.__bound) {
    addPee.__bound = true;
    addPee.addEventListener('click', () => addPeeQuick());
  }
  root.querySelectorAll('[data-poop-id]').forEach((chip) => {
    if (chip.__bound) return;
    chip.__bound = true;
    chip.addEventListener('click', (ev) => {
      ev.stopPropagation();
      reopenPoopConfirm(chip.dataset.poopId);
    });
  });
}

export function bindToday(root, { goToSettings } = {}) {
  bindSlots(root);
  bindIntake(root);
  bindPoop(root);

  root.querySelectorAll('[data-day]').forEach((btn) => {
    if (btn.__bound) return;
    btn.__bound = true;
    btn.addEventListener('click', () => {
      const v = btn.dataset.day;
      if (v === 'today') store.state.dateKey = dateKey();
      else store.state.dateKey = addDays(store.state.dateKey, Number(v));
      store.emit('date');
    });
  });

  const gotoLink = root.querySelector('[data-act="goto-settings"]');
  if (gotoLink && goToSettings) gotoLink.addEventListener('click', goToSettings);
}
