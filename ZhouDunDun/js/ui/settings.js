// 墩墩健康 — 设置页（药品档案 / 食水目标 / 提醒 / 数据）

import * as store from '../store.js';
import { compressImage } from '../image.js';
import { DOSE_UNITS, MED_COLORS, escapeHtml, fmtNum, uid, dateKey } from '../utils.js';
import { openSheet, closeSheet, confirmDialog, toast } from './sheet.js';
import { scheduleShortLabel } from './today.js';

const UNIT_LIST = Array.from(new Set([...DOSE_UNITS, 'g', 'ml']));

function unitOptions(current, { allowEmpty = false } = {}) {
  const list = current && !UNIT_LIST.includes(current) ? [current, ...UNIT_LIST] : UNIT_LIST;
  const empty = allowEmpty ? `<option value=""${!current ? ' selected' : ''}>—</option>` : '';
  return (
    empty +
    list
      .map((u) => `<option value="${escapeHtml(u)}"${u === current ? ' selected' : ''}>${escapeHtml(u)}</option>`)
      .join('')
  );
}

function scheduleSummary(med) {
  const list = (med.schedules || []).filter((s) => s.active !== false);
  if (!list.length) return '未设置计划';
  const parts = list.map((s) => {
    if (s.type === 'fixed') return scheduleShortLabel(s) + (s.times && s.times.length ? ` ${s.times.join('、')}` : '');
    if (s.type === 'weekly') return `${scheduleShortLabel(s)} ${s.time || ''}`;
    if (s.type === 'intervalH') return `${scheduleShortLabel(s)}（首次 ${(s.anchor || '').slice(11, 16) || '--:--'}）`;
    if (s.type === 'intervalD') return `${scheduleShortLabel(s)} ${s.time || ''}`;
    return '';
  });
  return parts.join(' · ');
}

// ---------------- 主渲染 ----------------

export function renderSettingsHTML() {
  const meds = store.state.meds;
  const s = store.state.settings;

  const medRows = meds.length
    ? meds
        .map(
          (m) => `
      <button class="med-row ${m.active === false ? 'is-off' : ''}" type="button" data-med-id="${escapeHtml(m.id)}">
        <div class="slot-photo">${m.__url ? `<img src="${m.__url}" alt="">` : '💊'}</div>
        <div class="m-body">
          <div class="m-name">${escapeHtml(m.name || '未命名药品')}</div>
          <div class="m-sub">${escapeHtml(
            [fmtNum(m.doseValue) + (m.doseUnit ? ' ' + m.doseUnit : ''), scheduleSummary(m)]
              .filter(Boolean)
              .join(' · ')
          )}</div>
        </div>
        <span class="m-arrow">›</span>
      </button>`
        )
        .join('')
    : `<div class="empty" style="border:none"><span class="empty-emoji">💊</span>还没有添加药品</div>`;

  return `
    <section class="view view-settings">
      <div class="settings-section">
        <div class="section-head" style="margin-top:8px">
          <h2 class="section-title">墩墩的药品</h2>
          <span class="section-note">${meds.length ? `${meds.length} 种` : ''}</span>
        </div>
        <div class="settings-card">${medRows}</div>
        <button class="add-btn" type="button" data-act="add-med">＋ 添加药品</button>
      </div>

      <div class="settings-section">
        <div class="section-head">
          <h2 class="section-title">饮食目标</h2>
        </div>
        <div class="settings-card">
          <div class="field-row">
            <label class="field-label" for="set-feed-goal">${escapeHtml(s.feed.name || '罐头')}每日目标</label>
            <div class="field-control">
              <input id="set-feed-goal" type="number" inputmode="decimal" min="0" step="1"
                data-path="feed.goal" value="${fmtNum(s.feed.goal)}">
              <select data-path="feed.unit">${unitOptions(s.feed.unit || 'g')}</select>
            </div>
          </div>
          <div class="field-row">
            <label class="field-label" for="set-feed-step">${escapeHtml(s.feed.name || '罐头')}每次加减</label>
            <div class="field-control">
              <input id="set-feed-step" type="number" inputmode="decimal" min="0" step="1"
                data-path="feed.step" value="${fmtNum(s.feed.step)}">
              <span class="unit-tag">${escapeHtml(s.feed.unit || 'g')}</span>
            </div>
          </div>
          <div class="field-row">
            <label class="field-label" for="set-water-goal">饮水每日目标</label>
            <div class="field-control">
              <input id="set-water-goal" type="number" inputmode="decimal" min="0" step="1"
                data-path="water.goal" value="${fmtNum(s.water.goal)}">
              <select data-path="water.unit">${unitOptions(s.water.unit || 'ml')}</select>
            </div>
          </div>
          <div class="field-row">
            <label class="field-label" for="set-water-step">饮水每次加减</label>
            <div class="field-control">
              <input id="set-water-step" type="number" inputmode="decimal" min="0" step="1"
                data-path="water.step" value="${fmtNum(s.water.step)}">
              <span class="unit-tag">${escapeHtml(s.water.unit || 'ml')}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="settings-section">
        <div class="section-head">
          <h2 class="section-title">提醒</h2>
        </div>
        <div class="settings-card">
          <div class="field-row">
            <div class="field-label">提醒红点<span class="field-hint">底部「今日」角标数字</span></div>
            <div class="switch ${s.prefs.inAppReminder !== false ? 'is-on' : ''}" data-switch="prefs.inAppReminder"></div>
          </div>
          <div class="field-row">
            <div class="field-label">逾期标红<span class="field-hint">到点未喂的卡片与状态条标红</span></div>
            <div class="switch ${s.prefs.overdueHighlight !== false ? 'is-on' : ''}" data-switch="prefs.overdueHighlight"></div>
          </div>
        </div>
      </div>

      <div class="settings-section">
        <div class="section-head">
          <h2 class="section-title">数据</h2>
        </div>
        <div class="settings-card">
          <div class="field-row" style="padding:0">
            <div style="display:flex;flex-direction:column;gap:0;width:100%">
              <button class="link-btn" style="border:none;border-radius:0" type="button" data-act="export">导出备份（JSON）</button>
              <button class="link-btn" style="border:none;border-top:1px solid var(--line);border-radius:0" type="button" data-act="import">导入备份</button>
              <button class="link-btn" style="border:none;border-top:1px solid var(--line);border-radius:0" type="button" data-act="clear-day">清空今天记录</button>
              <button class="link-btn" style="border:none;border-top:1px solid var(--line);border-radius:0;color:var(--red)" type="button" data-act="clear-all">清空全部数据</button>
            </div>
          </div>
        </div>
        <input type="file" id="import-file" accept="application/json,.json" hidden>
      </div>

      <div class="about">
        墩墩健康 v1.0 · 本地存储，离线可用<br>
        iPhone：分享 → 添加到主屏幕，即可全屏使用
      </div>
    </section>`;
}

// ---------------- 编辑药品 ----------------

// ---------- 备份预生成 ----------
// iOS 上「await 之后再触发分享/下载」会被判为非用户手势而失败，
// 所以进入设置页时先把备份生成好，点击时同步触发。 */
let backupCache = null; // { blob, fileName, version }
let backupTask = null;

async function buildBackup(version) {
  const data = await store.exportBackup();
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  backupCache = { blob, fileName: `zhoudun-backup-${dateKey()}.json`, version };
  return backupCache;
}

function ensureBackup() {
  const version = store.state.dataVersion || 0;
  if (backupCache && backupCache.version === version) return;
  if (backupTask) return;
  backupTask = buildBackup(version)
    .catch((e) => console.error('预生成备份失败', e))
    .finally(() => {
      backupTask = null;
    });
}

/** 兜底：a[download]（桌面/安卓可用；iOS 会打开预览） */
function downloadBackup(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

let draft = null;
let draftPhoto = null;
let draftPhotoUrl = null;
let pickerOpen = false;
let addingTimeFor = null;

function newMed() {
  return {
    id: uid('med'),
    name: '',
    doseValue: null,
    doseUnit: '片',
    note: '',
    color: MED_COLORS[0],
    active: true,
    schedules: [],
    createdAt: new Date().toISOString(),
  };
}

/** 新增时间的默认值（当前时间 +1 小时，抹到 5 分钟） */
function defaultNewTime() {
  const d = new Date();
  d.setHours(d.getHours() + 1, Math.floor(d.getMinutes() / 5) * 5, 0, 0);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function emptySchedule(type) {
  const start = dateKey();
  if (type === 'fixed') return { id: uid('sch'), type, times: ['08:00'], startDate: start, active: true };
  if (type === 'weekly')
    return { id: uid('sch'), type, weekdays: [3, 6], time: '09:00', startDate: start, active: true };
  if (type === 'intervalH')
    return { id: uid('sch'), type, every: 8, anchor: `${start}T08:00`, startDate: start, active: true };
  return { id: uid('sch'), type, every: 3, time: '09:00', startDate: start, active: true };
}

function renderScheduleCard(sch) {
  const del = `<button class="sched-del" type="button" data-del-sch="${sch.id}">删除</button>`;
  let inner = '';

  if (sch.type === 'fixed') {
    const chips = (sch.times || [])
      .map(
        (t, i) =>
          `<button class="time-chip" type="button" data-del-time="${i}">${escapeHtml(t)}<span class="x">✕</span></button>`
      )
      .join('');
    const adding = addingTimeFor === sch.id;
    inner = `
      <div class="time-chips">
        ${chips}
        ${
          adding
            ? ''
            : `<button class="time-chip add" type="button" data-add-time="${sch.id}">＋ 时间</button>`
        }
      </div>
      ${
        adding
          ? `<div class="new-time-row">
               <input type="time" class="new-time-input" data-new-time="${sch.id}"
                 value="${defaultNewTime()}" aria-label="选择要添加的时间">
               <button class="mini-btn" type="button" data-confirm-time="${sch.id}">添加</button>
               <button class="mini-btn ghost" type="button" data-cancel-time="${sch.id}">取消</button>
             </div>`
          : ''
      }`;
  } else if (sch.type === 'weekly') {
    const days = (sch.weekdays || []).map(Number);
    const chips = ['日', '一', '二', '三', '四', '五', '六']
      .map(
        (label, i) =>
          `<button class="wd-chip ${days.includes(i) ? 'is-on' : ''}" type="button"
             data-wd="${i}" data-wd-sch="${sch.id}">${label}</button>`
      )
      .join('');
    inner = `
      <div class="weekday-picker">${chips}</div>
      <div class="sched-row">
        <span>时间</span>
        <input type="time" data-sch-field="time" data-sch-id="${sch.id}" value="${escapeHtml(sch.time || '09:00')}">
      </div>`;
  } else if (sch.type === 'intervalH') {
    inner = `
      <div class="sched-row">
        <span>每隔</span>
        <input type="number" min="1" max="72" inputmode="numeric" data-sch-field="every" data-sch-id="${sch.id}"
          value="${Number(sch.every) || 8}">
        <span>小时</span>
      </div>
      <div class="sched-row">
        <span>首次</span>
        <input type="datetime-local" data-sch-field="anchor" data-sch-id="${sch.id}"
          value="${escapeHtml(sch.anchor || '')}">
      </div>`;
  } else {
    inner = `
      <div class="sched-row">
        <span>每隔</span>
        <input type="number" min="1" max="365" inputmode="numeric" data-sch-field="every" data-sch-id="${sch.id}"
          value="${Number(sch.every) || 3}">
        <span>天</span>
      </div>
      <div class="sched-row">
        <span>时间</span>
        <input type="time" data-sch-field="time" data-sch-id="${sch.id}" value="${escapeHtml(sch.time || '09:00')}">
      </div>`;
  }

  return `
    <div class="sched-card" data-sch-card="${sch.id}">
      <div class="sched-head">
        <span class="sched-type">${escapeHtml(scheduleShortLabel(sch) || '计划')}</span>
        ${del}
      </div>
      ${inner}
      <div class="sched-row">
        <span>开始</span>
        <input type="date" data-sch-field="startDate" data-sch-id="${sch.id}"
          value="${escapeHtml(sch.startDate || dateKey())}">
      </div>
      <div class="mini-switch-row">
        <span>启用此计划</span>
        <div class="switch ${sch.active !== false ? 'is-on' : ''}" data-sch-toggle="${sch.id}"></div>
      </div>
    </div>`;
}

function renderEditorBody() {
  const photo = draftPhotoUrl
    ? `<img src="${draftPhotoUrl}" alt="">`
    : '💊';

  return `
    <div class="photo-picker">
      <div class="photo-preview">${photo}</div>
      <div class="photo-actions">
        <button class="link-btn" type="button" data-act="pick-photo">${draftPhoto ? '更换图样' : '选择图样（拍照/相册）'}</button>
        ${draftPhoto ? '<button class="link-btn" type="button" data-act="del-photo" style="color:var(--red)">移除图样</button>' : ''}
      </div>
      <input type="file" accept="image/*" id="photo-input" hidden>
    </div>

    <div class="form-group">
      <label class="form-label" for="med-name">药品名称</label>
      <input id="med-name" type="text" placeholder="例如：泼尼松龙" value="${escapeHtml(draft.name || '')}" autocomplete="off">
    </div>

    <div class="form-group">
      <label class="form-label">每次剂量</label>
      <div class="form-row">
        <input type="number" inputmode="decimal" step="0.25" min="0" id="med-dose"
          placeholder="手填数字" value="${draft.doseValue != null ? draft.doseValue : ''}">
        <select id="med-dose-unit" class="shrink">${unitOptions(draft.doseUnit || '片')}</select>
      </div>
    </div>

    <div class="form-group">
      <label class="form-label" for="med-note">备注（可选）</label>
      <input id="med-note" type="text" placeholder="例如：饭后喂，拌在罐头里" value="${escapeHtml(draft.note || '')}">
    </div>

    <div class="form-group">
      <label class="form-label">服药计划</label>
      ${
        draft.schedules.length
          ? draft.schedules.map(renderScheduleCard).join('')
          : '<div class="empty" style="padding:14px"><span class="empty-emoji">⏰</span>还没设置时间</div>'
      }
      ${
        pickerOpen
          ? `<div class="sched-type-picker">
               <button class="link-btn" type="button" data-pick-type="fixed">每天固定时刻<span class="field-hint">如 08:00、20:00 各一次</span></button>
               <button class="link-btn" type="button" data-pick-type="weekly">每周固定几日<span class="field-hint">如每周三、周六各一次</span></button>
               <button class="link-btn" type="button" data-pick-type="intervalH">每隔 N 小时<span class="field-hint">如每隔 8 小时，从首次服药开始算</span></button>
               <button class="link-btn" type="button" data-pick-type="intervalD">每隔 N 天<span class="field-hint">如驱虫药每 3 天一次</span></button>
               <button class="link-btn" type="button" data-pick-cancel style="color:var(--muted)">取消</button>
             </div>`
          : '<button class="add-btn" type="button" data-act="add-sch">＋ 添加计划</button>'
      }
    </div>

    <div class="mini-switch-row" style="border-top:1px solid var(--line);margin-top:16px;padding-top:12px">
      <span>启用此药品</span>
      <div class="switch ${draft.active !== false ? 'is-on' : ''}" data-toggle="active"></div>
    </div>
  `;
}

function syncDraftFromDom(body) {
  const name = body.querySelector('#med-name');
  const dose = body.querySelector('#med-dose');
  const unit = body.querySelector('#med-dose-unit');
  const note = body.querySelector('#med-note');
  if (name) draft.name = name.value.trim();
  if (dose) draft.doseValue = dose.value === '' ? null : Number(dose.value);
  if (unit) draft.doseUnit = unit.value;
  if (note) draft.note = note.value.trim();
}

let editorModal = null;

export function openMedEditor(medId) {
  const existing = medId ? store.medById(medId) : null;
  draft = existing
    ? JSON.parse(
        JSON.stringify({
          ...existing,
          photoBlob: undefined,
          __url: undefined,
          createdAt: existing.createdAt,
        })
      )
    : newMed();
  draftPhoto = existing ? existing.photoBlob || null : null;
  draftPhotoUrl = existing ? existing.__url || null : null;

  const isNew = !existing;
  pickerOpen = false;
  addingTimeFor = null;

  editorModal = openSheet({
    title: isNew ? '添加药品' : '编辑药品',
    body: renderEditorBody(),
    foot: isNew
      ? `<button class="btn-ghost" data-act="cancel">取消</button>
         <button class="btn-primary" data-act="save">保存</button>`
      : `<button class="btn-ghost" data-act="delete" style="color:var(--red)">删除</button>
         <button class="btn-primary" data-act="save">保存</button>`,
    onMount(api) {
      bindEditorFoot(api);
      mountEditor(api);
    },
    onClose() {
      // 取消编辑时回收未保存的图片 URL（已保存的由 store 持有）
      if (draftPhotoUrl && (!draft || draftPhotoUrl !== draft.__url)) {
        try {
          URL.revokeObjectURL(draftPhotoUrl);
        } catch (e) {
          /* ignore */
        }
        draftPhotoUrl = null;
      }
    },
  });
  return editorModal;
}

function remountEditor(api) {
  syncDraftFromDom(api.body);
  const scrollTop = api.body.scrollTop;
  api.body.innerHTML = renderEditorBody();
  mountEditor(api);
  api.body.scrollTop = scrollTop;
}

function mountEditor(api) {
  const body = api.body;

  // 输入 → draft
  body.querySelectorAll('#med-name, #med-dose, #med-dose-unit, #med-note').forEach((input) => {
    input.addEventListener('change', () => syncDraftFromDom(body));
    input.addEventListener('input', () => syncDraftFromDom(body));
  });

  // 图样
  const photoInput = body.querySelector('#photo-input');
  body.querySelector('[data-act="pick-photo"]').addEventListener('click', () => photoInput.click());
  photoInput.addEventListener('change', async () => {
    const file = photoInput.files && photoInput.files[0];
    if (!file) return;
    try {
      const blob = await compressImage(file, 512, 0.82);
      if (draftPhotoUrl) URL.revokeObjectURL(draftPhotoUrl);
      draftPhoto = blob;
      draftPhotoUrl = URL.createObjectURL(blob);
      remountEditor(api);
      toast('图样已更新');
    } catch (e) {
      toast('图片处理失败，换一张试试');
    }
  });
  const delPhoto = body.querySelector('[data-act="del-photo"]');
  if (delPhoto) {
    delPhoto.addEventListener('click', () => {
      if (draftPhotoUrl) URL.revokeObjectURL(draftPhotoUrl);
      draftPhoto = null;
      draftPhotoUrl = null;
      remountEditor(api);
    });
  }

  // 药品启用开关
  const activeSwitch = body.querySelector('[data-toggle="active"]');
  if (activeSwitch) {
    activeSwitch.addEventListener('click', () => {
      const on = activeSwitch.classList.toggle('is-on');
      draft.active = on;
    });
  }

  // 添加计划（内联展开类型选择，不关闭编辑器）
  body.querySelector('[data-act="add-sch"]')?.addEventListener('click', () => {
    syncDraftFromDom(body);
    pickerOpen = true;
    remountEditor(api);
  });

  body.querySelectorAll('[data-pick-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      syncDraftFromDom(body);
      draft.schedules.push(emptySchedule(btn.dataset.pickType));
      pickerOpen = false;
      remountEditor(api);
    });
  });

  body.querySelector('[data-pick-cancel]')?.addEventListener('click', () => {
    pickerOpen = false;
    remountEditor(api);
  });

  // 删除计划
  body.querySelectorAll('[data-del-sch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      syncDraftFromDom(body);
      draft.schedules = draft.schedules.filter((s) => s.id !== btn.dataset.delSch);
      remountEditor(api);
    });
  });

  // 计划字段
  body.querySelectorAll('[data-sch-field]').forEach((input) => {
    input.addEventListener('change', () => {
      const sch = draft.schedules.find((s) => s.id === input.dataset.schId);
      if (!sch) return;
      const field = input.dataset.schField;
      if (field === 'every') sch[field] = Math.max(1, Number(input.value) || 1);
      else sch[field] = input.value;
      // 类型标签可能变化（如 every 值），刷新该卡片标题
      const card = body.querySelector(`[data-sch-card="${sch.id}"] .sched-type`);
      if (card) card.textContent = scheduleShortLabel(sch);
    });
  });

  // 计划启用开关
  body.querySelectorAll('[data-sch-toggle]').forEach((sw) => {
    sw.addEventListener('click', () => {
      const sch = draft.schedules.find((s) => s.id === sw.dataset.schToggle);
      if (!sch) return;
      const on = sw.classList.toggle('is-on');
      sch.active = on;
    });
  });

  // 每周固定几日：星期切换
  body.querySelectorAll('[data-wd]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sch = draft.schedules.find((s) => s.id === btn.dataset.wdSch);
      if (!sch) return;
      const day = Number(btn.dataset.wd);
      sch.weekdays = (sch.weekdays || []).map(Number);
      const idx = sch.weekdays.indexOf(day);
      if (idx >= 0) sch.weekdays.splice(idx, 1);
      else sch.weekdays.push(day);
      sch.weekdays.sort();
      btn.classList.toggle('is-on');
      const label = body.querySelector(`[data-sch-card="${sch.id}"] .sched-type`);
      if (label) label.textContent = scheduleShortLabel(sch);
    });
  });

  // 固定时刻：删除时间
  body.querySelectorAll('[data-del-time]').forEach((chip) => {
    chip.addEventListener('click', (ev) => {
      ev.stopPropagation();
      syncDraftFromDom(body);
      const card = chip.closest('[data-sch-card]');
      const sch = draft.schedules.find((s) => s.id === card.dataset.schCard);
      if (!sch) return;
      sch.times.splice(Number(chip.dataset.delTime), 1);
      remountEditor(api);
    });
  });

  // 固定时刻：＋ 时间 → 展开一个常驻可见的时间选择行（不要用透明覆盖的 input，
  // 那样 iOS 上滚轮一弹出就会失焦关闭）
  body.querySelectorAll('[data-add-time]').forEach((btn) => {
    btn.addEventListener('click', () => {
      syncDraftFromDom(body);
      addingTimeFor = btn.dataset.addTime;
      remountEditor(api);
      const input = body.querySelector('.new-time-input');
      if (input) {
        // 展开后自动聚焦，iOS 会直接弹滚轮
        input.focus({ preventScroll: false });
      }
    });
  });

  body.querySelectorAll('[data-confirm-time]').forEach((btn) => {
    btn.addEventListener('click', () => {
      syncDraftFromDom(body);
      const input = body.querySelector('.new-time-input');
      const sch = draft.schedules.find((s) => s.id === btn.dataset.confirmTime);
      if (!sch) return;
      const value = input && input.value;
      if (!value) {
        toast('先选一个时间');
        return;
      }
      if (!sch.times.includes(value)) {
        sch.times.push(value);
        sch.times.sort();
      }
      addingTimeFor = null;
      remountEditor(api);
    });
  });

  body.querySelectorAll('[data-cancel-time]').forEach((btn) => {
    btn.addEventListener('click', () => {
      addingTimeFor = null;
      remountEditor(api);
    });
  });

}


/** 底部按钮只绑定一次（remountEditor 只重建 body，不能重复绑定 foot） */
function bindEditorFoot(api) {
  const body = api.body;
  api.foot.querySelector('[data-act="cancel"]')?.addEventListener('click', () => {
    api.close();
  });

  api.foot.querySelector('[data-act="delete"]')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: '删除药品',
      message: `确定删除「${escapeHtml(draft.name || '未命名药品')}」？已有的打卡记录会保留。`,
      confirmText: '删除',
      danger: true,
    });
    if (!ok) return;
    await store.removeMed(draft.id);
    closeSheet();
    toast('已删除药品');
  });

  api.foot.querySelector('[data-act="save"]')?.addEventListener('click', async () => {
    syncDraftFromDom(body);
    if (!draft.name) {
      toast('先给药品起个名字');
      body.querySelector('#med-name')?.focus();
      return;
    }
    if (!draft.schedules.length) {
      toast('至少加一个服药计划');
      return;
    }
    for (const sch of draft.schedules) {
      if (sch.type === 'fixed' && !sch.times.length) {
        toast('有一个计划还没填时间');
        return;
      }
    }
    const record = { ...draft, photoBlob: draftPhoto || null };
    record.schedules = draft.schedules.map((s) => ({ ...s }));
    await store.saveMed(record);
    closeSheet();
    toast('已保存');
  });
}



// ---------------- 设置项绑定 ----------------

function setByPath(obj, path, value) {
  const parts = path.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
  return obj;
}

export function bindSettings(root) {
  // 进设置页就把备份准备好（点击时才能同步触发分享/下载）
  ensureBackup();

  // 药品行
  root.querySelectorAll('[data-med-id]').forEach((row) => {
    row.addEventListener('click', () => openMedEditor(row.dataset.medId));
  });

  root.querySelector('[data-act="add-med"]')?.addEventListener('click', () => openMedEditor(null));

  // 数字/单位设置
  root.querySelectorAll('[data-path]').forEach((input) => {
    input.addEventListener('change', async () => {
      const path = input.dataset.path;
      const isNumeric = input.type === 'number';
      const raw = input.value;
      const value = isNumeric ? Math.max(0, Number(raw) || 0) : raw;
      const patch = {};
      setByPath(patch, path, value);
      await store.saveSettings(patch);
      if (isNumeric) input.value = String(value);
    });
  });

  // 开关
  root.querySelectorAll('[data-switch]').forEach((sw) => {
    sw.addEventListener('click', async () => {
      const on = sw.classList.toggle('is-on');
      const patch = {};
      setByPath(patch, sw.dataset.switch, on);
      await store.saveSettings(patch);
    });
  });

  // 导出：iOS 优先走系统分享（可「存储到文件」或 AirDrop 到电脑），其余走下载
  root.querySelector('[data-act="export"]')?.addEventListener('click', () => {
    const version = store.state.dataVersion || 0;
    if (!backupCache || backupCache.version !== version) {
      ensureBackup();
      toast('备份正在生成，请稍后再点一次');
      return;
    }

    const { blob, fileName } = backupCache;
    let file = null;
    try {
      file = new File([blob], fileName, { type: 'application/json' });
    } catch (e) {
      file = null;
    }

    if (file && navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
      navigator
        .share({ files: [file], title: '墩墩健康备份' })
        .then(() => toast('已打开分享，选「存储到文件」保存即可'))
        .catch((err) => {
          if (err && err.name === 'AbortError') return; // 用户取消，不算失败
          console.warn('分享失败，回退下载', err);
          try {
            downloadBackup(blob, fileName);
            toast('已通过下载导出');
          } catch (e2) {
            console.error(e2);
            toast(`导出失败：${(e2 && (e2.message || e2.name)) || '未知错误'}`, { duration: 5000 });
          }
        });
      return;
    }

    try {
      downloadBackup(blob, fileName);
      toast('备份已导出');
    } catch (e) {
      console.error(e);
      toast(`导出失败：${(e && (e.message || e.name)) || '未知错误'}`, { duration: 5000 });
    }
  });

  // 导入
  const fileInput = root.querySelector('#import-file');
  root.querySelector('[data-act="import"]')?.addEventListener('click', () => fileInput.click());
  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const ok = await confirmDialog({
        title: '导入备份',
        message: '导入会把备份里的药品和记录合并进来（同 ID 覆盖）。继续吗？',
        confirmText: '导入',
      });
      if (!ok) {
        fileInput.value = '';
        return;
      }
      const result = await store.importBackup(data);
      const skipNote = result.skipped ? `（跳过 ${result.skipped} 条无效记录）` : '';
      toast(`已导入 ${result.meds} 种药品 / ${result.logs} 条记录${skipNote}`);
    } catch (e) {
      console.error(e);
      toast('导入失败：文件格式不对');
    } finally {
      fileInput.value = '';
    }
  });

  // 清空今天
  root.querySelector('[data-act="clear-day"]')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: '清空今天记录',
      message: '会删掉今天所有的打卡和食水记录，确定吗？',
      confirmText: '清空',
      danger: true,
    });
    if (!ok) return;
    const n = await store.clearDay(dateKey());
    toast(`已清空今天 ${n} 条记录`);
  });

  // 清空全部
  root.querySelector('[data-act="clear-all"]')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: '清空全部数据',
      message: '药品档案和所有记录都会被删除，且无法恢复。建议先导出备份。',
      confirmText: '全部清空',
      danger: true,
    });
    if (!ok) return;
    const db = await import('../db.js');
    await db.clearAllData();
    store.state.meds.forEach((m) => {
      if (m.__url) URL.revokeObjectURL(m.__url);
    });
    await store.load();
    toast('已清空全部数据');
  });
}
