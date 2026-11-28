// 墩墩健康 — 文字/背景对比度检查（亮色 + 暗色）
// 运行：node ZhouDunDun/tests/contrast.test.mjs
// 目的：防止出现「浅色字 + 亮色底」这类看不清的情况（尤其是系统深色模式）

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = join(ROOT, 'tests', 'shots');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
};

function serve() {
  const server = createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p === '/' || p.endsWith('/')) p += 'index.html';
      const file = join(ROOT, p);
      if (!file.startsWith(ROOT)) return res.writeHead(403).end('forbidden');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404).end('not found');
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

// 在页面里算 WCAG 对比度（文字色 vs 最近的实心背景）
const CONTRAST_FN = `(sel) => {
  const el = document.querySelector(sel);
  if (!el) return null;
  const parse = (c) => {
    const m = String(c).match(/rgba?\\(([^)]+)\\)/);
    if (!m) return null;
    const p = m[1].split(',').map((v) => parseFloat(v));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const lum = ({ r, g, b }) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const bgOf = (node) => {
    let n = node;
    while (n) {
      const c = parse(getComputedStyle(n).backgroundColor);
      if (c && c.a > 0.5) return c;
      n = n.parentElement;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  };
  const fg = parse(getComputedStyle(el).color);
  const bg = bgOf(el);
  const l1 = lum(fg), l2 = lum(bg);
  const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  return {
    ratio: Math.round(ratio * 100) / 100,
    fg: getComputedStyle(el).color,
    bg: 'rgb(' + bg.r + ', ' + bg.g + ', ' + bg.b + ')',
  };
}`;

let pass = 0;
let fail = 0;
const failures = [];
function ok(name, cond, extra = '') {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    failures.push(`${name}${extra ? ' — ' + extra : ''}`);
    console.log(`  ✗ ${name}${extra ? ' — ' + extra : ''}`);
  }
}

async function checkContrast(page, sel, label, min = 4.5) {
  const res = await page.evaluate(`(${CONTRAST_FN})(${JSON.stringify(sel)})`);
  if (!res) {
    ok(`${label} 存在`, false, `找不到 ${sel}`);
    return;
  }
  ok(`${label} 对比度 ${res.ratio}≥${min}`, res.ratio >= min, `字 ${res.fg} / 底 ${res.bg}`);
}

await mkdir(SHOTS, { recursive: true });
const { server, port } = await serve();
const baseURL = `http://127.0.0.1:${port}/index.html`;
const browser = await chromium.launch();

try {
  for (const scheme of ['light', 'dark']) {
    console.log(`\n=== ${scheme} 模式 ===`);
    const ctx = await browser.newContext({
      viewport: { width: 440, height: 956 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      colorScheme: scheme,
    });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });

    await page.goto(baseURL, { waitUntil: 'networkidle' });
    await page.waitForSelector('.view-today');

    // 造一个「逾期」用药时点（00:01 一定已过）
    await page.click('[data-view="settings"]');
    await page.waitForSelector('.view-settings');
    await page.click('[data-act="add-med"]');
    await page.waitForSelector('#med-name');
    await page.fill('#med-name', '泼尼松龙');
    await page.fill('#med-dose', '0.5');
    await page.click('[data-act="add-sch"]');
    await page.waitForSelector('[data-pick-type="fixed"]');
    await page.click('[data-pick-type="fixed"]');
    await page.waitForSelector('[data-add-time]');
    await page.evaluate(() => {
      const del = document.querySelector('[data-del-time]');
      if (del) del.click();
    });
    await page.waitForSelector('[data-add-time]');
    await page.click('[data-add-time]');
    await page.waitForSelector('.new-time-input');
    await page.fill('.new-time-input', '00:01');
    await page.click('[data-confirm-time]');
    await page.waitForTimeout(150);
    await page.click('[data-act="save"]');
    await page.waitForTimeout(400);

    // --- 设置页元素 ---
    await checkContrast(page, '.field-label', '设置项标签');
    await checkContrast(page, '.unit-tag', '单位标签');
    await checkContrast(page, '.med-row .m-name', '药品列表名');

    // --- 今日页 ---
    await page.click('[data-view="today"]');
    await page.waitForSelector('.slot');
    ok('存在逾期卡片', await page.locator('.slot.is-overdue').count() >= 1);
    await checkContrast(page, '.statusbar', '状态条（逾期）');
    await checkContrast(page, '.slot.is-overdue .slot-name', '逾期卡片药名');
    await checkContrast(page, '.slot.is-overdue .slot-time', '逾期卡片时间');
    await checkContrast(page, '.intake-card .intake-name', '食水名称');
    await checkContrast(page, '.intake-card .intake-value b', '食水数值');
    await checkContrast(page, '.step-btn.plus', '加号按钮');
    await checkContrast(page, '.step-btn.minus', '减号按钮');
    await checkContrast(page, '.excrete-row[data-kind="poop"] .excrete-name', '排便行标题');
    await checkContrast(page, '.excrete-row[data-kind="poop"] .excrete-add', '记一次排便按钮');
    await checkContrast(page, '.excrete-row[data-kind="pee"] .excrete-name', '排尿行标题');
    await checkContrast(page, '.excrete-row[data-kind="pee"] .excrete-add', '记一次排尿按钮');

    // 记一次排便，检查状况 chip
    await page.locator('[data-act="add-poop"]').click();
    await page.waitForSelector('.poop-cond-grid');
    await checkContrast(page, '.poop-cond-btn.is-on', '状况选中按钮');
    await checkContrast(page, '.poop-cond-btn:not(.is-on)', '状况未选中按钮');
    await page.locator('.poop-cond-btn[data-cond="loose"]').click();
    await page.click('[data-act="save"]');
    await page.waitForTimeout(400);
    await checkContrast(page, '.poop-chip.tone-bad', '排便 chip（稀）');

    // 排尿 chip
    await page.locator('[data-act="add-pee"]').click();
    await page.waitForTimeout(400);
    await checkContrast(page, '.poop-chip.tone-pee', '排尿 chip');
    await page.screenshot({ path: join(SHOTS, `contrast-${scheme}-today.png`) });

    // --- 弹层底部按钮（取消是幽灵按钮） ---
    await page.locator('.slot.is-overdue').first().locator('.slot-more').click();
    await page.waitForSelector('.sheet-foot .btn-ghost');
    await checkContrast(page, '.sheet-foot .btn-ghost', '取消按钮');
    await checkContrast(page, '.sheet-foot .btn-primary', '主按钮');
    await checkContrast(page, '.sheet-close', '关闭按钮');
    await page.screenshot({ path: join(SHOTS, `contrast-${scheme}-sheet.png`) });
    await page.click('.sheet-close');
    await page.waitForTimeout(350);

    // --- 总结页 ---
    await page.click('[data-view="summary"]');
    await page.waitForSelector('.view-summary');
    await checkContrast(page, '.summary-table th[scope="row"]', '总结表格行标签');
    await checkContrast(page, '.summary-table td', '总结表格数值');
    await checkContrast(page, '.summary-table .t-note', '总结表格备注');
    await checkContrast(page, '.summary-med-table .t-time', '用药表时间列');
    await checkContrast(page, '.summary-med-table .t-dose', '用药表用量列');
    await checkContrast(page, '.summary-pill', '总结用药 pill');
    await checkContrast(page, '.summary-pill.is-warn', '总结漏喂 pill');
    await checkContrast(page, '.summary-copy-all', '复制全部按钮');
    await checkContrast(page, '.summary-copy', '复制单日按钮');
    await page.screenshot({ path: join(SHOTS, `contrast-${scheme}-summary.png`) });

    // --- 记录页 ---
    await page.click('[data-view="history"]');
    await page.waitForSelector('.view-history');
    await checkContrast(page, '.chip.is-active', '记录页选中页签');
    await checkContrast(page, '.chip:not(.is-active)', '记录页未选中页签');
    await page.screenshot({ path: join(SHOTS, `contrast-${scheme}-history.png`) });

    // --- 编辑器里的时间输入行 ---
    await page.click('[data-view="settings"]');
    await page.waitForSelector('.view-settings');
    await page.locator('[data-med-id]').first().click();
    await page.waitForSelector('[data-act="add-sch"]');
    await page.click('[data-act="add-sch"]');
    await page.waitForSelector('[data-pick-type="fixed"]');
    await page.click('[data-pick-type="fixed"]');
    await page.waitForSelector('[data-add-time]');
    await page.click('[data-add-time]');
    await page.waitForSelector('.new-time-input');
    ok('时间输入框可见', await page.locator('.new-time-input').isVisible());
    await page.screenshot({ path: join(SHOTS, `contrast-${scheme}-timepicker.png`) });
    await checkContrast(page, '.new-time-row .mini-btn', '添加时间按钮');

    ok('无 JS 错误', errs.length === 0, errs.slice(0, 3).join(' | '));
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}

console.log(`\n=== 对比度检查：${pass} 通过 / ${fail} 失败 ===`);
if (failures.length) failures.forEach((f) => console.log(' - ' + f));
process.exit(fail ? 1 : 0);
