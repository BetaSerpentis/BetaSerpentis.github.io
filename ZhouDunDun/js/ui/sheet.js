// 墩墩健康 — 底部弹层 / 确认框 / Toast

let activeSheet = null;
// 世代号：用于让「延迟清理」的定时器失效，避免它把刚打开的新弹层清掉
let layerGen = 0;

function el(tag, cls, html) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (html != null) node.innerHTML = html;
  return node;
}

export function layer() {
  return document.getElementById('sheet-layer');
}

export function isSheetOpen() {
  return !!activeSheet;
}

/**
 * 打开底部弹层
 * @param {{title?:string, body?:string, foot?:string, onMount?:(root:HTMLElement, api:{close:Function,foot:HTMLElement})=>void, onClose?:Function}} opts
 */
export function openSheet(opts = {}) {
  const layerEl = layer();
  if (!layerEl) return null;

  closeSheet({ immediate: true });

  layerEl.innerHTML = '';
  layerEl.classList.add('is-open');
  layerGen++; // 作废所有挂起的清理定时器

  const backdrop = el('div', 'sheet-backdrop');
  const sheet = el('div', 'sheet');
  const grip = el('div', 'sheet-grip', '<span></span>');
  const head = el('div', 'sheet-head');
  const title = el('div', 'sheet-title', opts.title || '');
  const closeBtn = el('button', 'sheet-close', '✕');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', '关闭');
  head.append(title, closeBtn);

  const body = el('div', 'sheet-body');
  if (opts.body != null) body.innerHTML = opts.body;

  const foot = el('div', 'sheet-foot');
  if (opts.foot != null) foot.innerHTML = opts.foot;
  if (opts.foot == null) foot.style.display = 'none';

  sheet.append(grip, head, body, foot);
  layerEl.append(backdrop, sheet);

  const api = {
    close: () => closeSheet(),
    body,
    foot,
    layer: layerEl,
    sheet,
  };

  closeBtn.addEventListener('click', () => closeSheet());
  backdrop.addEventListener('click', () => closeSheet());

  // 入场动画
  requestAnimationFrame(() => layerEl.classList.add('is-visible'));

  activeSheet = { opts, layerEl };

  if (opts.onMount) opts.onMount(api, api.close);

  // 键盘弹出时把弹层顶起来（iOS 需要）
  if (window.visualViewport) {
    const vv = window.visualViewport;
    const onResize = () => {
      const diff = window.innerHeight - vv.height - vv.offsetTop;
      sheet.style.paddingBottom = diff > 0 ? `${Math.max(0, diff)}px` : '';
    };
    vv.addEventListener('resize', onResize);
    activeSheet.detachVv = () => vv.removeEventListener('resize', onResize);
  }

  return api;
}

export function closeSheet({ immediate = false, silent = false } = {}) {
  const current = activeSheet;
  const layerEl = layer();
  if (!layerEl) return;

  if (current && current.detachVv) current.detachVv();

  const gen = ++layerGen;
  layerEl.classList.remove('is-visible');
  const cleanup = () => {
    // 期间又打开了新弹层（或又关闭了一次）就放弃这次清理
    if (gen !== layerGen) return;
    layerEl.classList.remove('is-open');
    layerEl.innerHTML = '';
    if (current && current.opts.onClose && !silent) current.opts.onClose();
    activeSheet = null;
  };
  if (immediate) cleanup();
  else setTimeout(cleanup, 240);
}

/** 确认对话框（Promise<boolean>） */
export function confirmDialog({ title = '确认', message = '', confirmText = '确定', cancelText = '取消', danger = false } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v) => {
      if (settled) return;
      settled = true;
      closeSheet();
      resolve(v);
    };
    openSheet({
      title,
      body: `<p style="font-size:14.5px;color:var(--ink-soft);line-height:1.7;padding:2px 2px 8px">${message}</p>`,
      foot: `<button class="btn-ghost" data-act="cancel">${cancelText}</button>
             <button class="${danger ? 'btn-danger' : 'btn-primary'}" data-act="ok">${confirmText}</button>`,
      onMount(api) {
        api.foot.querySelector('[data-act="cancel"]').addEventListener('click', () => finish(false));
        api.foot.querySelector('[data-act="ok"]').addEventListener('click', () => finish(true));
      },
      onClose() {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      },
    });
  });
}

let toastSeq = 0;

/** 轻提示，可带一个撤销动作 */
export function toast(message, { actionText, onAction, duration = 2600 } = {}) {
  const layerEl = document.getElementById('toast-layer');
  if (!layerEl) return;
  // 只保留 1 条：新提示直接顶掉旧的，避免堆叠遮挡内容
  layerEl.innerHTML = '';
  const id = ++toastSeq;
  const node = el('div', 'toast');
  node.dataset.toastId = String(id);
  node.append(document.createTextNode(message));
  if (actionText) {
    const btn = el('button', 'toast-action', actionText);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      if (onAction) onAction();
      dismiss();
    });
    node.append(btn);
  }
  layerEl.append(node);

  let timer = setTimeout(dismiss, duration);

  function dismiss() {
    clearTimeout(timer);
    node.classList.add('is-leaving');
    setTimeout(() => node.remove(), 200);
  }
  node.addEventListener('pointerdown', () => {
    clearTimeout(timer);
    timer = setTimeout(dismiss, 900);
  });
  return dismiss;
}

export function clearToasts() {
  const layerEl = document.getElementById('toast-layer');
  if (layerEl) layerEl.innerHTML = '';
}
