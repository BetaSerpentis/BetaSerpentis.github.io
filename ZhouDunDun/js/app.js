// 墩墩健康 — 启动与视图编排

import * as store from './store.js';
import { bindToday, computeToday, renderTodayHTML } from './ui/today.js';
import { bindHistory, renderHistoryHTML } from './ui/history.js';
import { bindSettings, renderSettingsHTML } from './ui/settings.js';
import { closeSheet, isSheetOpen } from './ui/sheet.js';
import { dateKey, fullDateLabel, weekdayLabel } from './utils.js';

const VIEWS = ['today', 'history', 'settings'];

const dom = {
  main: null,
  badge: null,
  sub: null,
  tabbar: null,
};

function updateChrome() {
  const summary = todaySummaryForBadge();

  // 顶部副标题
  if (dom.sub) {
    const d = store.state.dateKey;
    dom.sub.textContent =
      store.state.view === 'today' && d === dateKey()
        ? `今天 · ${fullDateLabel(d)}`
        : fullDateLabel(d);
  }

  // 徽标：常驻显示今日待喂（不受当前页签影响）
  if (dom.badge) {
    const prefs = store.state.settings.prefs || {};
    dom.badge.classList.remove('is-clear', 'is-overdue');

    if (!store.state.meds.length) {
      dom.badge.textContent = '未设置药品';
      dom.badge.classList.add('is-clear');
    } else if (!summary.total) {
      dom.badge.textContent = '今天没安排';
      dom.badge.classList.add('is-clear');
    } else if (prefs.inAppReminder === false) {
      dom.badge.textContent = `${summary.doneCount}/${summary.total} 已完成`;
    } else if (summary.overdue.length) {
      dom.badge.textContent = `逾期 ${summary.overdue.length}`;
      dom.badge.classList.add('is-overdue');
    } else if (!summary.pendingCount) {
      dom.badge.textContent = '全部完成';
      dom.badge.classList.add('is-clear');
    } else {
      dom.badge.textContent = `待喂 ${summary.pendingCount}`;
    }
  }

  // Tab
  if (dom.tabbar) {
    dom.tabbar.querySelectorAll('.tab').forEach((tab) => {
      const active = tab.dataset.view === store.state.view;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    const badge = dom.tabbar.querySelector('.tab[data-view="today"] .tab-badge');
    if (badge) {
      const overdue = summary.overdue.length;
      badge.textContent = String(overdue);
      badge.classList.toggle('hide', !overdue);
    }
  }
}

/** 今日摘要（用于徽标）——不受 dateKey 影响，始终看今天 */
function todaySummaryForBadge() {
  const key = dateKey();
  const saved = store.state.dateKey;
  store.state.dateKey = key;
  const res = computeToday();
  store.state.dateKey = saved;
  return res.summary;
}

function renderCurrentView() {
  const main = dom.main;
  if (!main) return;
  const scrollTop = main.scrollTop;

  if (store.state.view === 'today') {
    main.innerHTML = renderTodayHTML();
    bindToday(main, {
      goToSettings: () => switchView('settings'),
    });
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
  renderCurrentView();
  if (dom.sub) {
    dom.sub.textContent = `${fullDateLabel(store.state.dateKey)}`;
  }
  updateChrome();
}

function refreshTick() {
  // 定时刷新「逾期」状态：不打断开弹层，也不打断正在按住的加减
  if (isSheetOpen()) return;
  if (document.querySelector('.step-btn:active')) return;
  if (store.state.view !== 'today') {
    updateChrome();
    return;
  }
  const main = dom.main;
  const scrollTop = main.scrollTop;
  main.innerHTML = renderTodayHTML();
  bindToday(main, { goToSettings: () => switchView('settings') });
  main.scrollTop = scrollTop;
  updateChrome();
}

/** 回到前台时若已跨天，自动切到今天 */
function handleResume() {
  const nowKey = dateKey();
  if (store.state.dateKey !== nowKey && store.state.view === 'today') {
    const isOldToday = store.state.dateKey < nowKey;
    if (isOldToday) store.state.dateKey = nowKey;
  }
  refreshTick();
}

async function boot() {
  dom.main = document.getElementById('main');
  dom.badge = document.getElementById('top-badge');
  dom.sub = document.getElementById('brand-sub');
  dom.tabbar = document.getElementById('tabbar');

  // Tab 事件
  dom.tabbar.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      closeSheet();
      switchView(tab.dataset.view);
    });
  });

  await store.load();
  renderCurrentView();

  // 任何数据变化都重渲染当前视图（滚动位置由 renderCurrentView 保留）
  store.subscribe(() => renderCurrentView());

  // 定时检查（每 30 秒），用于更新逾期与徽标
  setInterval(() => {
    if (document.hidden) return;
    refreshTick();
  }, 30000);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) handleResume();
  });

  // 注册 Service Worker（离线可用）
  if ('serviceWorker' in navigator) {
    const registerSw = () => {
      navigator.serviceWorker.register('./sw.js').catch((e) => {
        console.warn('SW 注册失败（离线功能不可用）', e);
      });
    };
    // boot 是异步的，load 可能已经触发，两者都要兼顾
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
