// 墩墩健康 — 启动与视图编排

import * as store from './store.js';
import { bindToday, renderTodayHTML, refreshToday } from './ui/today.js';
import { bindHistory, renderHistoryHTML } from './ui/history.js';
import { bindSummary, renderSummaryHTML } from './ui/summary.js';
import { bindSettings, renderSettingsHTML } from './ui/settings.js';
import { closeSheet, isSheetOpen } from './ui/sheet.js';
import { dateKey, fullDateLabel } from './utils.js';
import { expandDay, summarizeDay } from './schedule.js';

const VIEWS = ['today', 'summary', 'history', 'settings'];

const dom = {
  main: null,
  tabbar: null,
};

/** 今日逾期数（用于底部 Tab 红点） */
function todayOverdueCount() {
  const key = dateKey();
  const slots = expandDay(store.state.meds, key);
  const doneSet = store.logIdSetOnDate(key);
  const summary = summarizeDay(slots, doneSet, new Date());
  return { overdue: summary.overdue.length, pending: summary.pendingCount, total: summary.total };
}

function updateChrome() {
  if (!dom.tabbar) return;

  dom.tabbar.querySelectorAll('.tab').forEach((tab) => {
    const active = tab.dataset.view === store.state.view;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  const badge = dom.tabbar.querySelector('.tab[data-view="today"] .tab-badge');
  if (badge) {
    const prefs = store.state.settings.prefs || {};
    const { overdue } = todayOverdueCount();
    const enabled = prefs.inAppReminder !== false;
    badge.textContent = String(overdue);
    badge.classList.toggle('hide', !enabled || !overdue);
  }
}

function renderCurrentView() {
  const main = dom.main;
  if (!main) return;
  const scrollTop = main.scrollTop;

  if (store.state.view === 'today') {
    main.innerHTML = renderTodayHTML();
    bindToday(main, { goToSettings: () => switchView('settings') });
  } else if (store.state.view === 'summary') {
    main.innerHTML = renderSummaryHTML();
    bindSummary(main);
  } else if (store.state.view === 'history') {
    main.innerHTML = renderHistoryHTML();
    bindHistory(main);
  } else {
    main.innerHTML = renderSettingsHTML();
    bindSettings(main);
  }

  main.scrollTop = scrollTop;
  updateChrome();
}

function switchView(view) {
  if (!VIEWS.includes(view)) return;
  if (store.state.view === view) return;
  store.state.view = view;
  dom.main.scrollTop = 0;
  // 只有切换页签时才播淡入，避免数据刷新时重播动画造成闪烁
  dom.main.classList.add('is-switching');
  renderCurrentView();
  setTimeout(() => dom.main.classList.remove('is-switching'), 220);
  updateChrome();
}

function refreshTick() {
  // 定时刷新「逾期」状态：不打断开弹层，也不打断正在按住的加减
  if (isSheetOpen()) return;
  if (document.querySelector('.step-btn:active')) return;
  if (store.state.view === 'today') refreshToday(dom.main, 'slots');
  else updateChrome();
}

/** 回到前台时若已跨天，自动切到今天 */
function handleResume() {
  const nowKey = dateKey();
  if (store.state.view === 'today' && store.state.dateKey < nowKey) {
    store.state.dateKey = nowKey;
    renderCurrentView();
    return;
  }
  refreshTick();
}

async function boot() {
  dom.main = document.getElementById('main');
  dom.tabbar = document.getElementById('tabbar');

  dom.tabbar.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      closeSheet();
      switchView(tab.dataset.view);
    });
  });

  await store.load();
  renderCurrentView();

  store.subscribe((reason) => {
    // 今日页的常见变更做局部刷新 —— 避免整页重建引起闪烁
    if (store.state.view === 'today' && !isSheetOpen()) {
      if (reason === 'slot') {
        refreshToday(dom.main, 'slots');
        updateChrome();
        return;
      }
      if (reason === 'logs') {
        refreshToday(dom.main, 'intake');
        updateChrome();
        return;
      }
    }
    renderCurrentView();
  });

  // 每 30 秒检查一次逾期与徽标
  setInterval(() => {
    if (document.hidden) return;
    refreshTick();
  }, 30000);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) handleResume();
  });

  // 尝试锁定竖屏：装在主屏且浏览器支持时会生效，其余情况静默失败
  // （manifest 里也有 "orientation": "portrait"；Safari 标签页无法强制锁定）
  try {
    if (screen.orientation && typeof screen.orientation.lock === 'function') {
      screen.orientation.lock('portrait').catch(() => {});
    }
  } catch (e) {
    /* 忽略 */
  }

  // 注册 Service Worker（离线可用）
  if ('serviceWorker' in navigator) {
    const registerSw = () => {
      navigator.serviceWorker.register('./sw.js').catch((e) => {
        console.warn('SW 注册失败（离线功能不可用）', e);
      });
    };
    if (document.readyState === 'complete') registerSw();
    else window.addEventListener('load', registerSw, { once: true });
  }
}

boot().catch((e) => {
  console.error('启动失败', e);
  const main = document.getElementById('main');
  if (main) {
    main.innerHTML = `<div class="empty" style="margin-top:24px"><span class="empty-emoji">😿</span>启动失败：${String(
      e && e.message ? e.message : e
    )}<br><br>请刷新页面重试</div>`;
  }
});
