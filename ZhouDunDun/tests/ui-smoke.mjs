// 墩墩健康 — 浏览器冒烟测试（Playwright）
// 运行：node ZhouDunDun/tests/ui-smoke.mjs
// 覆盖：iPhone 16 Pro Max 440×956 与 iPhone 17e 390×844 两档视口
//      空状态 → 添加药品 → 今日时间线 → 打卡 → 食水加减/超额 → 记录页 → 无 JS 错误/无横向滚动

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
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

function serve(port = 0) {
  const server = createServer(async (req, res) => {
    try {
      let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (path === '/' || path.endsWith('/')) path += 'index.html';
      const file = join(ROOT, path);
      if (!file.startsWith(ROOT)) {
        res.writeHead(403).end('forbidden');
        return;
      }
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
      res.end(body);
    } catch (e) {
      res.writeHead(404).end('not found');
    }
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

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

const DEVICES = [
  { label: 'iPhone16ProMax', width: 440, height: 956 },
  { label: 'iPhone17e', width: 390, height: 844 },
];

async function runFlow(browser, baseURL, device) {
  console.log(`\n=== ${device.label} ${device.width}×${device.height} ===`);
  const context = await browser.newContext({
    viewport: { width: device.width, height: device.height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  });
  const page = await context.newPage();

  const jsErrors = [];
  const httpErrors = [];
  page.on('response', (res) => {
    if (res.status() >= 400) httpErrors.push(`${res.status()} ${res.url()}`);
  });
  page.on('pageerror', (e) => jsErrors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') jsErrors.push(`console: ${msg.text()}`);
  });

  await page.goto(baseURL, { waitUntil: 'networkidle' });
  await page.waitForSelector('.view-today', { timeout: 8000 });

  // 1) 空状态
  ok('今日页渲染', await page.locator('.view-today').count() === 1);
  ok('空状态提示存在', await page.locator('.slot-list .empty').count() === 1);
  ok('食水卡渲染两张', await page.locator('.intake-card').count() === 2);
  await page.screenshot({ path: join(SHOTS, `${device.label}-1-empty.png`) });

  // 2) 添加药品
  await page.click('[data-view="settings"]');
  await page.waitForSelector('.view-settings');
  await page.screenshot({ path: join(SHOTS, `${device.label}-2-settings.png`) });

  await page.click('[data-act="add-med"]');
  await page.waitForSelector('#med-name');
  await page.fill('#med-name', '泼尼松龙');
  await page.fill('#med-dose', '0.5');
  await page.selectOption('#med-dose-unit', '片');
  await page.fill('#med-note', '拌在罐头里');

  await page.click('[data-act="add-sch"]');
  await page.waitForSelector('[data-pick-type="fixed"]');
  await page.click('[data-pick-type="fixed"]');
  await page.waitForSelector('[data-new-time]');

  // 先把默认 08:00 改成 00:01（确保当天一定是「逾期未喂」状态）
  await page.evaluate(() => {
    const del = document.querySelector('[data-del-time]');
    if (del) del.click();
  });
  await page.waitForSelector('[data-new-time]');
  await page.evaluate(() => {
    const input = document.querySelector('[data-new-time]');
    input.value = '00:01';
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(120);

  // 再加一个 23:58（当天一定还没到）
  await page.evaluate(() => {
    const input = document.querySelector('[data-new-time]');
    input.value = '23:58';
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(120);

  ok('计划卡片出现 2 个时间 chip', await page.locator('.time-chip:not(.add)').count() === 2);
  await page.screenshot({ path: join(SHOTS, `${device.label}-3-med-editor.png`) });

  // 再加一个「每个 8 小时」的计划，验证三种类型都渲染
  await page.click('[data-act="add-sch"]');
  await page.waitForSelector('[data-pick-type="intervalH"]');
  await page.click('[data-pick-type="intervalH"]');
  await page.waitForSelector('[data-sch-field="every"]');
  await page.screenshot({ path: join(SHOTS, `${device.label}-4-med-editor-interval.png`) });

  await page.click('[data-act="save"]');
  await page.waitForTimeout(300);
  ok(
    '保存后出现在药品列表',
    (await page.locator('.med-row .m-name').first().textContent()).includes('泼尼松龙')
  );

  // 3) 回今日页
  await page.click('[data-view="today"]');
  await page.waitForSelector('.slot');
  const slotCount = await page.locator('.slot').count();
  ok('今日时间线有卡片', slotCount >= 2, `实际 ${slotCount}`);
  ok('逾期卡片被标红', await page.locator('.slot.is-overdue').count() >= 1);
  ok('顶部出现逾期徽标', (await page.locator('#top-badge').textContent()).includes('逾期'));
  await page.screenshot({ path: join(SHOTS, `${device.label}-5-today.png`) });

  // 4) 打卡
  const firstSlotText = await page.locator('.slot').first().textContent();
  await page.locator('.slot').first().locator('.slot-check').click();
  await page.waitForTimeout(250);
  ok('打卡后卡片进入已完成态', await page.locator('.slot.is-done').count() >= 1);
  ok('打卡出现 toast', await page.locator('.toast').count() >= 1, firstSlotText.slice(0, 20));
  await page.screenshot({ path: join(SHOTS, `${device.label}-6-checked.png`) });

  // 取消打卡（幂等撤销）
  await page.locator('.slot.is-done').first().locator('.slot-check').click();
  await page.waitForTimeout(250);
  ok('再次点击取消打卡', await page.locator('.slot.is-done').count() === 0);
  await page.locator('.slot').first().locator('.slot-check').click();
  await page.waitForTimeout(200);

  // 5) 食水加减
  const feedCard = page.locator('.intake-card[data-type="feed"]');
  await feedCard.locator('.step-btn.plus').click();
  await page.waitForTimeout(220);
  await feedCard.locator('.step-btn.plus').click();
  await page.waitForTimeout(220);
  ok(
    '猫粮 +10 两次 = 20',
    (await page.locator('.intake-card[data-type="feed"] .intake-value b').textContent()) === '20'
  );

  // 超额：点 5 次 +10 → 70/60
  for (let i = 0; i < 5; i++) {
    await page.locator('.intake-card[data-type="feed"] .step-btn.plus').click();
    await page.waitForTimeout(120);
  }
  const feedTotal = await page.locator('.intake-card[data-type="feed"] .intake-value b').textContent();
  ok('允许超出目标（70/60）', feedTotal === '70', `实际 ${feedTotal}`);
  ok('超额显示 +N 标记', (await page.locator('.intake-card[data-type="feed"] .over-flag').count()) === 1);
  ok('超额卡片加 is-over', (await page.locator('.intake-card[data-type="feed"].is-over').count()) === 1);

  // 减号
  await page.locator('.intake-card[data-type="feed"] .step-btn.minus').click();
  await page.waitForTimeout(220);
  ok(
    '减号生效（60）',
    (await page.locator('.intake-card[data-type="feed"] .intake-value b').textContent()) === '60'
  );

  // 饮水
  await page.locator('.intake-card[data-type="water"] .step-btn.plus').click();
  await page.waitForTimeout(220);
  ok(
    '饮水 +50 = 50',
    (await page.locator('.intake-card[data-type="water"] .intake-value b').textContent()) === '50'
  );
  await page.screenshot({ path: join(SHOTS, `${device.label}-7-intake.png`) });

  // 6) 记录页
  await page.click('[data-view="history"]');
  await page.waitForSelector('.view-history');
  const recordCount = await page.locator('.record').count();
  ok('记录页有流水', recordCount >= 3, `实际 ${recordCount}`);
  ok('连续加减合并成 1 条猫粮记录', await page.locator('.record.is-feed').count() === 1,
    `实际 ${await page.locator('.record.is-feed').count()} 条`);
  ok('合并后猫粮记录量为 60 g',
    (await page.locator('.record.is-feed .r-title').first().textContent()).includes('60'));
  ok('记录页显示漏喂统计', await page.locator('.missed, .sum').count() >= 1);
  await page.screenshot({ path: join(SHOTS, `${device.label}-8-history.png`) });

  // 6.5) 记录删除 + 撤销
  const beforeDel = await page.locator('.record').count();
  await page.locator('.record .r-del').first().click();
  await page.waitForTimeout(300);
  ok('删除记录后条数减少', await page.locator('.record').count() === beforeDel - 1);
  await page.locator('.toast .toast-action').click();
  await page.waitForTimeout(300);
  ok('撤销删除后记录恢复', await page.locator('.record').count() === beforeDel);

  // 6.6) 切日期
  await page.click('[data-view="today"]');
  await page.waitForSelector('.view-today');
  await page.click('[data-day="-1"]');
  await page.waitForTimeout(250);
  ok('切到昨天', (await page.locator('.day-switch-label').textContent()).includes('昨天'));
  ok('开始日之前不显示计划（昨天为空）', await page.locator('.slot-list .empty').count() === 1);
  await page.click('[data-day="1"]');
  await page.waitForTimeout(250);
  await page.click('[data-day="1"]');
  await page.waitForTimeout(250);
  ok('明天也展开计划（跨天推算）', await page.locator('.slot').count() >= 2,
    `实际 ${await page.locator('.slot').count()}`);
  await page.click('[data-day="today"]');
  await page.waitForTimeout(250);
  ok('回到今天', (await page.locator('.day-switch-label').textContent()).includes('今天'));

  // 7) 设置页目标值持久化
  await page.click('[data-view="settings"]');
  await page.waitForSelector('.view-settings');
  await page.evaluate(() => {
    const input = document.querySelector('[data-path="feed.goal"]');
    input.value = '80';
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(250);
  await page.click('[data-view="today"]');
  await page.waitForSelector('.intake-card[data-type="feed"]');
  const goalText = await page.locator('.intake-card[data-type="feed"] .intake-value').textContent();
  ok('改目标后今日页同步（/80）', goalText.includes('/ 80'), goalText.trim());

  // 7.5) 备份导出与导入
  await page.click('[data-view="settings"]');
  await page.waitForSelector('.view-settings');
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 8000 }),
    page.click('[data-act="export"]'),
  ]);
  const backupPath = join(SHOTS, `${device.label}-backup.json`);
  await download.saveAs(backupPath);
  const backupRaw = await readFile(backupPath, 'utf8');
  const backupJson = JSON.parse(backupRaw);
  ok('导出备份包含药品', Array.isArray(backupJson.meds) && backupJson.meds.length === 1);
  ok('导出备份包含记录', Array.isArray(backupJson.logs) && backupJson.logs.length >= 3);
  ok('导出备份文件名带日期', /zhoudun-backup-\d{4}-\d{2}-\d{2}\.json/.test(download.suggestedFilename()));

  // 导入：先清空全部，再导入还原
  page.once('dialog', (d) => d.accept());
  await page.evaluate(() => {
    const db = indexedDB.open('zhoudun');
    db.onsuccess = () => {
      const d = db.result;
      const tx = d.transaction(['meds', 'logs', 'settings'], 'readwrite');
      tx.objectStore('meds').clear();
      tx.objectStore('logs').clear();
      tx.objectStore('settings').clear();
    };
  });
  await page.waitForTimeout(400);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.view-today');
  ok('清空后回到空状态', (await page.locator('.slot-list .empty').count()) === 1);

  await page.click('[data-view="settings"]');
  await page.waitForSelector('#import-file', { state: 'attached' });
  await page.setInputFiles('#import-file', backupPath);
  await page.waitForSelector('[data-act="ok"]');
  await page.click('[data-act="ok"]');
  await page.waitForTimeout(600);
  await page.click('[data-view="today"]');
  await page.waitForSelector('.slot');
  ok('导入后药品与计划恢复', await page.locator('.slot').count() >= 2);
  ok('导入后食水进度恢复（60 g）',
    (await page.locator('.intake-card[data-type="feed"] .intake-value b').textContent()) === '60');

  // 8) 布局检查
  const layout = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    tapify: Array.from(document.querySelectorAll('.tab, .step-btn, .slot-check')).map((el) => {
      const r = el.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) };
    }),
    tabbarBottom: (() => {
      const el = document.querySelector('.tabbar');
      return el ? Math.round(el.getBoundingClientRect().bottom) : -1;
    })(),
    viewportH: window.innerHeight,
  }));
  ok('无横向溢出', layout.bodyOverflowX === 0, `scrollWidth ${layout.scrollWidth} > client ${layout.clientWidth}`);
  ok(
    '所有可点元素 ≥44 高',
    layout.tapify.every((t) => t.h >= 44),
    JSON.stringify(layout.tapify.filter((t) => t.h < 44))
  );
  ok('Tabbar 贴底', Math.abs(layout.tabbarBottom - layout.viewportH) <= 1);

  // 9) 离线（Service Worker）验证
  await page.waitForTimeout(600);
  const swReady = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return false;
    const reg = await navigator.serviceWorker.getRegistration();
    return !!(reg && (reg.active || reg.installing || reg.waiting));
  });
  ok('Service Worker 已注册', swReady);

  ok('无 JS 错误', jsErrors.length === 0, jsErrors.slice(0, 3).join(' | '));
  ok('无 404 资源（图标/预缓存齐全）', httpErrors.length === 0, httpErrors.slice(0, 4).join(' | '));

  await page.screenshot({ path: join(SHOTS, `${device.label}-9-final.png`) });
  await context.close();
}

await mkdir(SHOTS, { recursive: true });
const { server, port } = await serve(0);
const baseURL = `http://127.0.0.1:${port}/index.html`;
console.log(`静态服务：${baseURL}`);

const browser = await chromium.launch();
try {
  for (const device of DEVICES) {
    await runFlow(browser, baseURL, device);
  }
} finally {
  await browser.close();
  server.close();
}

console.log(`\n=== UI 冒烟测试：${pass} 通过 / ${fail} 失败 ===`);
if (failures.length) {
  console.log('失败项：');
  failures.forEach((f) => console.log(' - ' + f));
}
process.exit(fail ? 1 : 0);
