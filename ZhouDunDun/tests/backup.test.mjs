// 墩墩健康 — 备份导出/导入完整性往返测试
// 运行：node ZhouDunDun/tests/backup.test.mjs
// 覆盖：药品名称/剂量/单位/备注/图样、四种计划（含 weekly）、食水目标与步长与单位、
//      全部用药打卡与食水记录 —— 导出 → 清空 → 导入 → 逐项比对

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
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
  '.jpg': 'image/jpeg',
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
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), `得到 ${JSON.stringify(a)}，期望 ${JSON.stringify(b)}`);

await mkdir(SHOTS, { recursive: true });
const { server, port } = await serve();
const baseURL = `http://127.0.0.1:${port}/index.html`;
const browser = await chromium.launch();

try {
  const ctx = await browser.newContext({
    viewport: { width: 440, height: 956 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  // 这条用例验证下载路径，禁用 Web Share 避免走系统分享
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
  });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });

  await page.goto(baseURL, { waitUntil: 'networkidle' });
  await page.waitForSelector('.view-today');

  // ---------- 1) 造数据：药品 A（带图样 + 每天两次档 + 每周档） ----------
  await page.click('[data-view="settings"]');
  await page.waitForSelector('.view-settings');

  await page.click('[data-act="add-med"]');
  await page.waitForSelector('#med-name');
  await page.fill('#med-name', '泼尼松龙');
  await page.fill('#med-dose', '0.5');
  await page.selectOption('#med-dose-unit', '片');
  await page.fill('#med-note', '拌在罐头里，饭后喂');

  // 图样
  await page.setInputFiles('#photo-input', join(ROOT, 'icons', 'icon-192.png'));
  await page.waitForSelector('.photo-preview img', { timeout: 8000 });
  ok('图样已选入编辑器', await page.locator('.photo-preview img').count() === 1);

  // 计划 1：每天固定（默认 08:00）
  await page.click('[data-act="add-sch"]');
  await page.waitForSelector('[data-pick-type="fixed"]');
  await page.click('[data-pick-type="fixed"]');
  await page.waitForSelector('[data-add-time]');

  // 计划 2：每周三、周六
  await page.click('[data-act="add-sch"]');
  await page.waitForSelector('[data-pick-type="weekly"]');
  await page.click('[data-pick-type="weekly"]');
  await page.waitForSelector('.weekday-picker');
  eq('weekly 默认选中 3、6', await page.locator('.wd-chip.is-on').count(), 2);

  // 计划 3：每隔 3 天
  await page.click('[data-act="add-sch"]');
  await page.waitForSelector('[data-pick-type="intervalD"]');
  await page.click('[data-pick-type="intervalD"]');
  await page.waitForTimeout(150);
  eq('编辑器内共 3 个计划卡', await page.locator('.sched-card').count(), 3);

  await page.screenshot({ path: join(SHOTS, 'backup-1-editor.png') });
  await page.click('[data-act="save"]');
  await page.waitForTimeout(400);
  ok('药品已保存', (await page.locator('.med-row .m-name').first().textContent()).includes('泼尼松龙'));

  // 药品 B（无图样，只有每周档）
  await page.click('[data-act="add-med"]');
  await page.waitForSelector('#med-name');
  await page.fill('#med-name', '甲硝唑');
  await page.fill('#med-dose', '0.25');
  await page.selectOption('#med-dose-unit', 'ml');
  await page.click('[data-act="add-sch"]');
  await page.waitForSelector('[data-pick-type="weekly"]');
  await page.click('[data-pick-type="weekly"]');
  await page.waitForSelector('.weekday-picker');
  await page.click('[data-act="save"]');
  await page.waitForTimeout(400);

  // ---------- 2) 改食水设置 ----------
  await page.evaluate(() => {
    const set = (path, val) => {
      const el = document.querySelector(`[data-path="${path}"]`);
      el.value = String(val);
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    set('feed.goal', 90);
    set('feed.step', 20);
    set('water.goal', 260);
    set('water.step', 60);
  });
  await page.waitForTimeout(300);
  const feedUnitSel = '[data-path="feed.unit"]';
  await page.selectOption(feedUnitSel, 'g');
  await page.waitForTimeout(200);

  // ---------- 3) 打卡 + 食水记录 ----------
  await page.click('[data-view="today"]');
  await page.waitForSelector('.slot');
  const slotCount = await page.locator('.slot').count();
  ok('今日有用药时点', slotCount >= 1, `实际 ${slotCount}`);

  await page.locator('.slot').first().locator('.slot-check').click();
  await page.waitForTimeout(300);
  ok('打卡 1 项', await page.locator('.slot.is-done').count() === 1);

  await page.locator('.intake-card[data-type="feed"] .step-btn.plus').click();
  await page.waitForTimeout(250);
  await page.locator('.intake-card[data-type="water"] .step-btn.plus').click();
  await page.waitForTimeout(250);
  const feedTotal = await page.locator('.intake-card[data-type="feed"] .intake-value b').textContent();
  eq('罐头进度 = 20', feedTotal, '20');

  // 排便记录（状况 + 备注都要能往返）
  await page.locator('[data-act="add-poop"]').click();
  await page.waitForSelector('.poop-cond-grid');
  await page.locator('.poop-cond-btn[data-cond="loose"]').click();
  await page.fill('#poop-note', '稀，有点软');
  await page.click('[data-act="save"]');
  await page.waitForTimeout(400);
  eq('排便记录 1 条', await page.locator('.excrete-row[data-kind="poop"] .poop-chip').count(), 1);

  // 排尿记录（一键记一次）
  await page.locator('[data-act="add-pee"]').click();
  await page.waitForTimeout(300);
  eq('排尿记录 1 条', await page.locator('.excrete-row[data-kind="pee"] .poop-chip').count(), 1);

  await page.screenshot({ path: join(SHOTS, 'backup-2-today.png') });

  // ---------- 4) 导出 ----------
  await page.click('[data-view="settings"]');
  await page.waitForSelector('.view-settings');
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10000 }),
    page.click('[data-act="export"]'),
  ]);
  const backupPath = join(SHOTS, 'backup-roundtrip.json');
  await download.saveAs(backupPath);
  const backup = JSON.parse(await readFile(backupPath, 'utf8'));

  // ---------- 5) 校验导出内容 ----------
  eq('导出含 2 种药品', backup.meds.length, 2);
  const medA = backup.meds.find((m) => m.name === '泼尼松龙');
  const medB = backup.meds.find((m) => m.name === '甲硝唑');
  ok('药品 A 存在', !!medA);
  eq('药品 A 剂量', medA.doseValue, 0.5);
  eq('药品 A 单位', medA.doseUnit, '片');
  eq('药品 A 备注', medA.note, '拌在罐头里，饭后喂');
  ok('药品 A 图样以 dataURL 导出', typeof medA.photoDataUrl === 'string' && medA.photoDataUrl.startsWith('data:image/'));
  ok('导出不含 blob（JSON 可序列化）', medA.photoBlob === undefined && medA.__url === undefined);
  eq('药品 A 三个计划', medA.schedules.length, 3);
  const types = medA.schedules.map((s) => s.type).sort();
  eq('计划类型齐全', types, ['fixed', 'intervalD', 'weekly']);
  const weekly = medA.schedules.find((s) => s.type === 'weekly');
  eq('weekly 星期保存正确', weekly.weekdays, [3, 6]);
  eq('weekly 时间保存正确', weekly.time, '09:00');
  ok('计划带 startDate', !!weekly.startDate && /^\d{4}-\d{2}-\d{2}$/.test(weekly.startDate));
  eq('药品 B 单位', medB.doseUnit, 'ml');
  ok('药品 B 无图样', !medB.photoDataUrl);

  eq('食水设置 feed.goal', backup.settings.feed.goal, 90);
  eq('食水设置 feed.step', backup.settings.feed.step, 20);
  eq('食水设置 feed.unit', backup.settings.feed.unit, 'g');
  eq('食水设置 feed.name', backup.settings.feed.name, '罐头');
  eq('食水设置 water.goal', backup.settings.water.goal, 260);
  eq('食水设置 water.step', backup.settings.water.step, 60);

  eq('导出记录条数（1 打卡 + 2 食水 + 1 排便 + 1 排尿）', backup.logs.length, 5);
  ok('导出含排尿记录', backup.logs.some((l) => l.type === 'pee' && /^\d{4}-\d{2}-\d{2}$/.test(l.date)));
  const poopLog = backup.logs.find((l) => l.type === 'poop');
  ok('导出含排便记录', !!poopLog);
  eq('排便状况正确', poopLog && poopLog.condition, 'loose');
  eq('排便备注正确', poopLog && poopLog.note, '稀，有点软');
  ok('排便记录带日期与时间戳', !!poopLog && /^\d{4}-\d{2}-\d{2}$/.test(poopLog.date) && !!poopLog.doneAt);
  ok('含用药打卡记录', backup.logs.some((l) => l.type === 'med' && l.medName === '泼尼松龙'));
  ok('含罐头记录', backup.logs.some((l) => l.type === 'feed' && l.delta === 20));
  ok('含饮水记录', backup.logs.some((l) => l.type === 'water' && l.delta === 60));

  // ---------- 6) 清空全部 → 导入 → 校验 ----------
  await page.click('[data-act="clear-all"]');
  await page.waitForSelector('[data-act="ok"]');
  await page.click('[data-act="ok"]');
  await page.waitForTimeout(700);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.view-today');
  ok('清空后无药品', (await page.locator('.slot-list .empty').count()) === 1);

  await page.click('[data-view="settings"]');
  await page.waitForSelector('#import-file', { state: 'attached' });
  await page.setInputFiles('#import-file', backupPath);
  await page.waitForSelector('[data-act="ok"]');
  await page.click('[data-act="ok"]');
  await page.waitForTimeout(900);

  eq('导入后药品数恢复', await page.locator('.med-row').count(), 2);
  const rowTexts = await page.locator('.med-row').allTextContents();
  ok('导入后药品 A 摘要含剂量与计划', rowTexts[0].includes('0.5 片') && rowTexts[0].includes('每周'), rowTexts[0]);
  ok('导入后缩略图显示', (await page.locator('.med-row .slot-photo img').count()) >= 1);
  ok(
    '缩略图是可用 blob（naturalWidth>0）',
    await page.evaluate(() => {
      const img = document.querySelector('.med-row .slot-photo img');
      return !!img && img.src.startsWith('blob:') && img.naturalWidth > 0;
    })
  );

  // 设置恢复
  const feedGoal = await page.locator('[data-path="feed.goal"]').inputValue();
  eq('导入后 feed.goal 恢复', feedGoal, '90');
  const waterStep = await page.locator('[data-path="water.step"]').inputValue();
  eq('导入后 water.step 恢复', waterStep, '60');
  const feedUnit = await page.locator('[data-path="feed.unit"]').inputValue();
  eq('导入后 feed.unit 恢复', feedUnit, 'g');

  // 记录恢复
  await page.click('[data-view="history"]');
  await page.waitForSelector('.view-history');
  eq('导入后记录条数', await page.locator('.record').count(), 5);
  eq('导入后排尿记录恢复', await page.locator('.record.is-pee').count(), 1);
  eq('导入后排便记录恢复', await page.locator('.record.is-poop').count(), 1);
  ok(
    '导入后排便状况与备注恢复',
    (await page.locator('.record.is-poop').textContent()).includes('稀') &&
      (await page.locator('.record.is-poop').textContent()).includes('有点软')
  );
  ok('导入后含用药记录', (await page.locator('.record.is-med').count()) === 1);
  ok('导入后含两条饮食记录', (await page.locator('.record.is-feed, .record.is-water').count()) === 2);

  // 今日页恢复
  await page.click('[data-view="today"]');
  await page.waitForSelector('.intake-card');
  eq('今日罐头进度恢复 20', await page.locator('.intake-card[data-type="feed"] .intake-value b').textContent(), '20');
  eq(
    '今日罐头目标恢复 90',
    (await page.locator('.intake-card[data-type="feed"] .intake-value').textContent()).includes('/ 90'),
    true
  );
  ok('打卡状态恢复', await page.locator('.slot.is-done').count() >= 1);

  await page.screenshot({ path: join(SHOTS, 'backup-3-restored.png') });
  ok('全程无 JS 错误', errs.length === 0, errs.slice(0, 3).join(' | '));

  await ctx.close();
} finally {
  await browser.close();
  server.close();
}

console.log(`\n=== 备份往返测试：${pass} 通过 / ${fail} 失败 ===`);
if (failures.length) failures.forEach((f) => console.log(' - ' + f));
process.exit(fail ? 1 : 0);
