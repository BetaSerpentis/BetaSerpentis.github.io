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
  ok('顶部栏已移除', await page.locator('.topbar').count() === 0);
  ok('空状态提示存在', await page.locator('.slot-list .empty').count() === 1);
  ok('食水卡渲染两张', await page.locator('.intake-card').count() === 2);
  ok('排泄卡存在（排便 + 排尿两行）', await page.locator('.excrete-card .excrete-row').count() === 2);
  ok('排泄卡位于「今日排泄」分区下', await page.evaluate(() => {
    const titles = [...document.querySelectorAll('.section-title')];
    const excrete = titles.find((t) => t.textContent.includes('排泄'));
    const card = document.querySelector('.excrete-card');
    if (!excrete || !card) return false;
    // 分区标题应在卡片之前，且卡片之前没有其他分区标题
    return excrete.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING;
  }));
  ok('排泄卡含排便行与排尿行', await page.evaluate(() => {
    const kinds = [...document.querySelectorAll('.excrete-row')].map((el) => el.dataset.kind);
    return kinds.includes('poop') && kinds.includes('pee');
  }));
  ok('四种 Tab 都在（今日/总结/记录/设置）', await page.locator('.tab').count() === 4);
  ok('三个分区顺序：饮食 → 用药 → 排泄', await page.evaluate(() => {
    const titles = [...document.querySelectorAll('.section-title')].map((el) => el.textContent.trim());
    const diet = titles.findIndex((t) => t.includes('饮食'));
    const med = titles.findIndex((t) => t.includes('用药'));
    const excrete = titles.findIndex((t) => t.includes('排泄'));
    return diet >= 0 && med > diet && excrete > med;
  }));

  ok('今日饮食在今日用药之前', await page.evaluate(() => {
    const diet = [...document.querySelectorAll('.section-title')].findIndex((el) => el.textContent.includes('饮食'));
    const med = [...document.querySelectorAll('.section-title')].findIndex((el) => el.textContent.includes('用药'));
    return diet >= 0 && med >= 0 && diet < med;
  }));
  ok('没有遗留的「点 + 记一笔」提示', !(await page.locator('.view-today').textContent()).includes('长按可连加'));
  ok('猫粮已改为罐头', (await page.locator('.intake-card[data-type="feed"] .intake-name').textContent()).includes('罐头'));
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
  await page.waitForSelector('[data-add-time]');

  // 先把默认 08:00 删掉，改成 00:01（确保当天一定是「逾期未喂」状态）
  await page.evaluate(() => {
    const del = document.querySelector('[data-del-time]');
    if (del) del.click();
  });
  await page.waitForSelector('[data-add-time]');

  // 新增时间：＋ 时间 → 常驻可见的 input + 添加按钮
  await page.click('[data-add-time]');
  await page.waitForSelector('.new-time-input');
  ok('点「＋ 时间」后出现可见的时间输入框', await page.locator('.new-time-input').isVisible());
  await page.fill('.new-time-input', '00:01');
  await page.click('[data-confirm-time]');
  await page.waitForTimeout(150);
  ok('添加后生成 00:01 的 chip', (await page.locator('.time-chip:not(.add)').first().textContent()).includes('00:01'));

  // 再加一个 23:58（当天一定还没到）
  await page.click('[data-add-time]');
  await page.waitForSelector('.new-time-input');
  await page.fill('.new-time-input', '23:58');
  await page.click('[data-confirm-time]');
  await page.waitForTimeout(150);

  ok('计划卡片出现 2 个时间 chip', await page.locator('.time-chip:not(.add)').count() === 2);
  await page.screenshot({ path: join(SHOTS, `${device.label}-3-med-editor.png`) });

  // 再加「每周固定几日」与「每隔 8 小时」，验证四种类型都渲染
  await page.click('[data-act="add-sch"]');
  await page.waitForSelector('[data-pick-type="weekly"]');
  await page.click('[data-pick-type="weekly"]');
  await page.waitForSelector('.weekday-picker');
  ok('weekly 默认选中周三、周六', await page.locator('.wd-chip.is-on').count() === 2);
  await page.locator('.wd-chip').first().click(); // 打开周日
  ok('可切换星期（变 3 选）', await page.locator('.wd-chip.is-on').count() === 3);

  await page.click('[data-act="add-sch"]');
  await page.waitForSelector('[data-pick-type="intervalH"]');
  await page.click('[data-pick-type="intervalH"]');
  await page.waitForSelector('[data-sch-field="every"]');
  eqPlanCards(await page.locator('.sched-card').count());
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
  ok(
    '回今日页后 Tab 高亮正确',
    await page.locator('.tab[data-view="today"]').evaluate((el) => el.classList.contains('is-active')),
    await page.evaluate(() =>
      [...document.querySelectorAll('.tab')].map((t) => `${t.dataset.view}:${t.className}`).join(' | ')
    )
  );
  ok('状态条显示逾期', (await page.locator('.statusbar').textContent()).includes('逾期'));
  ok('Tab 红点显示逾期数', await page.locator('.tab[data-view="today"] .tab-badge').evaluate((el) => !el.classList.contains('hide')));
  await page.screenshot({ path: join(SHOTS, `${device.label}-5-today.png`) });

  // 4) 打卡（顺带验证「完成的沉到列表末尾」）
  const firstSlotText = await page.locator('.slot').first().textContent();
  const firstSlotKey = await page.locator('.slot').first().getAttribute('data-key');
  await page.locator('.slot').first().locator('.slot-check').click();
  await page.waitForTimeout(300);
  ok('打卡后卡片进入已完成态', await page.locator('.slot.is-done').count() >= 1);
  const lastSlotKey = await page.locator('.slot').last().getAttribute('data-key');
  ok('打卡后该项沉到列表末尾', firstSlotKey === lastSlotKey, `首项 ${firstSlotKey} / 末项 ${lastSlotKey}`);
  ok(
    '未完成的仍在最上面',
    await page.locator('.slot').first().evaluate((el) => !el.classList.contains('is-done'))
  );
  ok('打卡出现 toast', await page.locator('.toast').count() >= 1, firstSlotText.slice(0, 20));
  await page.screenshot({ path: join(SHOTS, `${device.label}-6-checked.png`) });

  // 取消打卡（幂等撤销）—— 撤销后应回到按时间排序的位置
  await page.locator('.slot.is-done').first().locator('.slot-check').click();
  await page.waitForTimeout(300);
  ok('再次点击取消打卡', await page.locator('.slot.is-done').count() === 0);
  ok(
    '撤销后回到按时间排序的首位',
    (await page.locator('.slot').first().getAttribute('data-key')) === firstSlotKey
  );
  await page.locator('.slot').first().locator('.slot-check').click();
  await page.waitForTimeout(250);

  // 5) 食水加减（步长/目标从界面实时读取，避免硬编码默认值）
  const feedCardObjs = {
    step: Number((await page.locator('.intake-card[data-type="feed"] .step-btn.plus').textContent()).replace(/\D/g, '')),
    goal: Number(await page.locator('.intake-card[data-type="feed"]').getAttribute('data-goal')),
    waterStep: Number((await page.locator('.intake-card[data-type="water"] .step-btn.plus').textContent()).replace(/\D/g, '')),
    waterGoal: Number(await page.locator('.intake-card[data-type="water"]').getAttribute('data-goal')),
  };

  await page.locator('.intake-card[data-type="feed"] .step-btn.plus').click();
  await page.waitForTimeout(220);
  await page.locator('.intake-card[data-type="feed"] .step-btn.plus').click();
  await page.waitForTimeout(220);
  const feedAfterTwo = Number(
    await page.locator('.intake-card[data-type="feed"] .intake-value b').textContent()
  );
  ok(
    `罐头 +${feedCardObjs.step} 两次 = ${feedCardObjs.step * 2}`,
    feedAfterTwo === feedCardObjs.step * 2,
    `实际 ${feedAfterTwo}`
  );

  // 超额：继续点，直到超过目标
  const clicksToOver = Math.ceil((feedCardObjs.goal - feedAfterTwo) / feedCardObjs.step) + 1;
  for (let i = 0; i < clicksToOver; i++) {
    await page.locator('.intake-card[data-type="feed"] .step-btn.plus').click();
    await page.waitForTimeout(90);
  }
  const feedOver = Number(await page.locator('.intake-card[data-type="feed"] .intake-value b').textContent());
  ok(`允许超出目标（${feedOver}/${feedCardObjs.goal}）`, feedOver > feedCardObjs.goal, `实际 ${feedOver}`);
  ok('超额显示 +N 标记', (await page.locator('.intake-card[data-type="feed"] .over-flag').count()) === 1);
  ok('超额卡片加 is-over', (await page.locator('.intake-card[data-type="feed"].is-over').count()) === 1);

  // 减号
  await page.locator('.intake-card[data-type="feed"] .step-btn.minus').click();
  await page.waitForTimeout(220);
  const feedAfterMinus = Number(
    await page.locator('.intake-card[data-type="feed"] .intake-value b').textContent()
  );
  ok(`减号生效（${feedAfterMinus}）`, feedAfterMinus === feedOver - feedCardObjs.step, `实际 ${feedAfterMinus}`);

  // 饮水
  // 闪烁回归：加减不应重建 .view-today 节点
  await page.evaluate(() => {
    document.querySelector('.view-today').__marker = 'keep';
  });
  await page.locator('.intake-card[data-type="water"] .step-btn.plus').click();
  await page.waitForTimeout(220);
  ok(
    '加减后没有整页重建（不闪烁）',
    await page.evaluate(() => document.querySelector('.view-today').__marker === 'keep')
  );
  await page.evaluate(() => {
    document.querySelector('.view-today').__marker = 'keep';
  });
  await page.locator('.slot').last().locator('.slot-more').click();
  await page.waitForTimeout(300);
  await page.locator('[data-act="cancel"]').click();
  await page.waitForTimeout(300);
  ok(
    '打开/关闭弹层后今日页也未重建',
    await page.evaluate(() => document.querySelector('.view-today').__marker === 'keep')
  );

  const waterAfter = Number(
    await page.locator('.intake-card[data-type="water"] .intake-value b').textContent()
  );
  ok(`饮水 +${feedCardObjs.waterStep} = ${feedCardObjs.waterStep}`, waterAfter === feedCardObjs.waterStep, `实际 ${waterAfter}`);
  await page.screenshot({ path: join(SHOTS, `${device.label}-7-intake.png`) });

  // 供后续断言使用
  const feedExpected = feedAfterMinus;
  const waterExpected = waterAfter;

  // 5.5) 排便记录
  await page.locator('[data-act="add-poop"]').click();
  await page.waitForSelector('.poop-cond-grid');
  ok('排便弹层有 4 个状况选项', await page.locator('.poop-cond-btn').count() === 4);
  await page.locator('.poop-cond-btn[data-cond="soft"]').click();
  ok('选中「偏软」', await page.locator('.poop-cond-btn[data-cond="soft"]').evaluate((el) => el.classList.contains('is-on')));
  await page.fill('#poop-note', '有点黏');
  await page.click('[data-act="save"]');
  await page.waitForTimeout(400);
  ok('排便次数变成 1', (await page.locator('.excrete-row[data-kind="poop"]').getAttribute('data-count')) === '1');
  ok('出现一条排便 chip（偏软）', (await page.locator('.poop-chip').textContent()).includes('偏软'));
  ok('头部汇总显示状况', (await page.locator('.excrete-row[data-kind="poop"] .excrete-detail').textContent()).includes('偏软'));

  // 再记一次（成形）
  await page.locator('[data-act="add-poop"]').click();
  await page.waitForSelector('.poop-cond-grid');
  await page.click('[data-act="save"]');
  await page.waitForTimeout(400);
  ok('排便次数变成 2', (await page.locator('.excrete-row[data-kind="poop"]').getAttribute('data-count')) === '2');

  // 排尿：一键记录两次，再撤销一次
  await page.locator('[data-act="add-pee"]').click();
  await page.waitForTimeout(300);
  ok('排尿次数变成 1', (await page.locator('.excrete-row[data-kind="pee"]').getAttribute('data-count')) === '1');
  await page.locator('[data-act="add-pee"]').click();
  await page.waitForTimeout(300);
  ok('排尿次数变成 2', (await page.locator('.excrete-row[data-kind="pee"]').getAttribute('data-count')) === '2');
  ok('排尿行有 2 个时间 chip', await page.locator('.excrete-row[data-kind="pee"] .poop-chip').count() === 2);
  ok('排尿行显示最近时间', (await page.locator('.excrete-row[data-kind="pee"] .excrete-detail').textContent()).includes('最近'));
  await page.locator('.toast .toast-action').click();
  await page.waitForTimeout(400);
  ok('撤销后排尿次数回到 1', (await page.locator('.excrete-row[data-kind="pee"]').getAttribute('data-count')) === '1');
  await page.screenshot({ path: join(SHOTS, `${device.label}-5b-poop.png`) });

  // 6) 记录页
  await page.click('[data-view="history"]');
  await page.waitForSelector('.view-history');
  const recordCount = await page.locator('.record').count();
  ok('记录页有流水', recordCount >= 3, `实际 ${recordCount}`);
  ok('记录页有排便记录', await page.locator('.record.is-poop').count() === 2);
  ok('记录页有排尿记录', await page.locator('.record.is-pee').count() === 1);
  ok('连续加减合并成 1 条罐头记录', await page.locator('.record.is-feed').count() === 1,
    `实际 ${await page.locator('.record.is-feed').count()} 条`);
  ok('合并后罐头记录量等于当前进度',
    (await page.locator('.record.is-feed .r-title').first().textContent()).includes(String(feedExpected)),
    `期望含 ${feedExpected}`);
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

  // 6.8) 每日总结
  await page.click('[data-view="summary"]');
  await page.waitForSelector('.view-summary');
  ok('总结页有今日卡片', await page.locator('.summary-card').count() >= 1);
  const todayCard = page.locator('.summary-card').first();
  const cardText = await todayCard.textContent();
  ok('总结含食量', cardText.includes('食量'));
  ok('总结含饮水', cardText.includes('饮水'));
  ok('总结含排便次数', cardText.includes('排便'));
  ok('总结含用药清单', cardText.includes('泼尼松龙'));
  ok('总结含排尿次数', cardText.includes('排尿'));

  // 表格结构：统计表 + 用药明细表（时间 / 用药 / 用量）
  ok('总结用表格呈现', await todayCard.locator('table.summary-table').count() === 2);
  ok(
    '用药表头是「时间 / 用药 / 用量」',
    await todayCard.evaluate((el) => {
      const ths = [...el.querySelectorAll('.summary-med-table thead th')].map((t) => t.textContent.trim());
      return ths.join(',') === '时间,用药,用量';
    })
  );
  ok(
    '用药表格每行都有时间/药名/用量',
    await todayCard.evaluate((el) => {
      const rows = [...el.querySelectorAll('.summary-med-table tbody tr')];
      if (!rows.length) return false;
      return rows.every((r) => {
        const tds = [...r.querySelectorAll('td')];
        return tds.length === 3 && tds[0].textContent.trim() && tds[1].textContent.trim() && tds[2].textContent.trim();
      });
    })
  );
  ok(
    '用药表格里有打卡时间与剂量',
    await todayCard.evaluate((el) => {
      const txt = el.querySelector('.summary-med-table tbody').textContent;
      return /\d{2}:\d{2}/.test(txt) && txt.includes('0.5 片');
    })
  );
  ok(
    '总结里排尿次数与今日一致',
    await todayCard.evaluate((el) => {
      const rows = [...el.querySelectorAll('.summary-table tr')];
      const row = rows.find((r) => (r.querySelector('th') || {}).textContent?.includes('排尿'));
      return !!row && row.textContent.includes('1');
    })
  );
  ok(
    '总结里的排便次数与今日一致',
    await todayCard.evaluate((el) => {
      const rows = [...el.querySelectorAll('.summary-table tr')];
      const row = rows.find((r) => (r.querySelector('th') || {}).textContent?.includes('排便'));
      return !!row && row.textContent.includes('2');
    })
  );
  ok('总结卡可点击跳回那天', await page.locator('.summary-card').first().getAttribute('data-date') !== null);

  // 复制单日 → 校验剪贴板
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.locator('[data-copy-day]').first().click();
  await page.waitForTimeout(400);
  const clipOne = await page.evaluate(() => navigator.clipboard.readText());
  ok('复制单日：剪贴板含日期', clipOne.includes('墩墩健康') && clipOne.includes('11月28日'), clipOne.slice(0, 40));
  ok('复制单日：含食量/饮水/排便/排尿/用药', ['食量', '饮水', '排便', '排尿', '用药'].every((k) => clipOne.includes(k)));
  ok(
    '复制单日：是制表符表格（含「时间\t用药\t用量」表头）',
    clipOne.includes('时间\t用药\t用量'),
    JSON.stringify(clipOne.split('\n').slice(-3))
  );
  ok(
    '复制单日：用药行含时间与用量',
    /\d{2}:\d{2}\t[^\t]+\t[^\t]+/.test(clipOne),
    JSON.stringify(clipOne.split('\n').filter((l) => /^\d{2}:\d{2}/.test(l)))
  );
  ok('复制单日提示', (await page.locator('.toast').textContent()).includes('已复制'));

  // 复制全部
  await page.locator('[data-copy-all]').click();
  await page.waitForTimeout(400);
  const clipAll = await page.evaluate(() => navigator.clipboard.readText());
  ok('复制全部：内容比单日更长', clipAll.length >= clipOne.length, `${clipAll.length} vs ${clipOne.length}`);
  ok('复制全部：含标题行', clipAll.includes('墩墩健康'));
  await page.screenshot({ path: join(SHOTS, `${device.label}-6b-summary.png`) });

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
  ok(`导入后食水进度恢复（${feedExpected}）`,
    Number(await page.locator('.intake-card[data-type="feed"] .intake-value b').textContent()) === feedExpected);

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
    '可点元素命中高度达标（step-btn 视觉 40 + ::after 扩到 44）',
    layout.tapify.every((t) => t.h >= 40),
    JSON.stringify(layout.tapify.filter((t) => t.h < 40))
  );
  ok('Tabbar 贴底', Math.abs(layout.tabbarBottom - layout.viewportH) <= 1);

  // 横屏：整页旋转 90°，视觉上保持竖屏（iOS 无法真正锁定方向）
  await page.setViewportSize({ width: device.height, height: device.width });
  await page.waitForTimeout(300);
  const rotated = await page.evaluate(() => {
    const body = document.body;
    const app = document.querySelector('.app');
    const rect = app.getBoundingClientRect();
    return {
      transform: getComputedStyle(body).transform,
      // 布局尺寸（未旋转）：应当是竖屏比例
      layoutW: body.offsetWidth,
      layoutH: body.offsetHeight,
      // 变换后的视觉尺寸：应当铺满横屏视口
      visualW: Math.round(rect.width),
      visualH: Math.round(rect.height),
      viewportW: window.innerWidth,
      viewportH: window.innerHeight,
    };
  });
  ok('横屏时 body 被旋转（matrix 非 none）', rotated.transform !== 'none', rotated.transform);
  ok(
    '横屏时布局仍按竖屏排版（高 > 宽）',
    rotated.layoutH > rotated.layoutW,
    `布局 ${rotated.layoutW}×${rotated.layoutH}`
  );
  ok(
    '旋转后铺满横屏视口',
    Math.abs(rotated.visualW - rotated.viewportW) <= 2 && Math.abs(rotated.visualH - rotated.viewportH) <= 2,
    `视觉 ${rotated.visualW}×${rotated.visualH} / 视口 ${rotated.viewportW}×${rotated.viewportH}`
  );
  const tabbarVisible = await page.locator('.tabbar').isVisible();
  ok('横屏时底部 Tab 仍可见', tabbarVisible);

  // 横屏时弹层也要正常（sheet 跟着 body 一起旋转）
  await page.locator('.slot').first().locator('.slot-more').click();
  await page.waitForSelector('.sheet-layer.is-open');
  await page.waitForTimeout(400);
  const sheetBox = await page.locator('.sheet').boundingBox();
  ok(
    '横屏时弹层仍在可视区内',
    !!sheetBox && sheetBox.width <= rotated.viewportW + 4 && sheetBox.height <= rotated.viewportH + 4,
    sheetBox ? `${Math.round(sheetBox.width)}×${Math.round(sheetBox.height)}` : 'null'
  );
  ok('横屏时弹层内容可见', await page.locator('.sheet-body').isVisible());
  await page.screenshot({ path: join(SHOTS, `${device.label}-landscape-sheet.png`) });
  await page.click('.sheet-close');
  await page.waitForTimeout(400);

  await page.screenshot({ path: join(SHOTS, `${device.label}-landscape.png`) });

  await page.setViewportSize({ width: device.width, height: device.height });
  await page.waitForTimeout(300);
  ok(
    '切回竖屏后不再旋转',
    (await page.evaluate(() => getComputedStyle(document.body).transform)) === 'none'
  );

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

function eqPlanCards(n) {
  ok('计划卡数量符合预期（fixed + weekly + intervalH）', n === 3, `实际 ${n}`);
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
