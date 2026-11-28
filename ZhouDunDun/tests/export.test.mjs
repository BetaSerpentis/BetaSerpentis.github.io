// 墩墩健康 — 导出备份的三条路径与错误提示
// 运行：node ZhouDunDun/tests/export.test.mjs
// 覆盖：① 不支持 share → 走 a[download] ② 支持 share → 调用系统分享（iOS 主路径）
//      ③ share 被拒 → 回退下载 ④ 备份还没生成好时点击 → 只提示、不报错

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

await mkdir(SHOTS, { recursive: true });
const { server, port } = await serve();
const baseURL = `http://127.0.0.1:${port}/index.html`;
const browser = await chromium.launch();

/** 造一条数据，保证备份非空 */
async function seed(page, { withPhoto = false } = {}) {
  await page.click('[data-view="settings"]');
  await page.waitForSelector('.view-settings');
  await page.click('[data-act="add-med"]');
  await page.waitForSelector('#med-name');
  await page.fill('#med-name', '导出测试药');
  await page.fill('#med-dose', '1');
  if (withPhoto) {
    await page.setInputFiles('#photo-input', join(ROOT, 'icons', 'icon-192.png'));
    await page.waitForSelector('.photo-preview img', { timeout: 8000 });
  }
  await page.click('[data-act="add-sch"]');
  await page.waitForSelector('[data-pick-type="fixed"]');
  await page.click('[data-pick-type="fixed"]');
  await page.waitForSelector('[data-add-time]');
  await page.click('[data-act="save"]');
  await page.waitForTimeout(400);
}

try {
  // ---------- ① 不支持 share：走下载 ----------
  console.log('\n=== ① 无 Web Share（桌面/安卓路径） ===');
  {
    const ctx = await browser.newContext({ viewport: { width: 440, height: 956 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
      Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
    });
    await page.goto(baseURL, { waitUntil: 'networkidle' });
    await page.waitForSelector('.view-today');
    await seed(page);

    // 备份在进入设置页时预生成，等它完成
    await page.waitForTimeout(600);

    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 8000 }),
      page.click('[data-act="export"]'),
    ]);
    ok('触发了下载', !!download);
    ok('文件名带日期', /^zhoudun-backup-\d{4}-\d{2}-\d{2}\.json$/.test(download.suggestedFilename()), download.suggestedFilename());
    const path = join(SHOTS, 'export-download.json');
    await download.saveAs(path);
    const json = JSON.parse(await readFile(path, 'utf8'));
    ok('下载内容是可解析的备份', json.app === 'zhoudun' && Array.isArray(json.meds) && json.meds.length === 1);
    ok('提示为「备份已导出」', (await page.locator('.toast').textContent()).includes('备份已导出'));
    ok('无 JS 错误', errs.length === 0, errs.slice(0, 2).join(' | '));
    await ctx.close();
  }

  // ---------- ② 支持 share：调用系统分享并传入文件 ----------
  console.log('\n=== ② 支持 Web Share（iOS 主路径） ===');
  {
    const ctx = await browser.newContext({ viewport: { width: 440, height: 956 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript(() => {
      window.__shared = null;
      Object.defineProperty(navigator, 'canShare', {
        value: (data) => !!(data && data.files && data.files.length),
        configurable: true,
      });
      Object.defineProperty(navigator, 'share', {
        value: async (data) => {
          const f = data.files && data.files[0];
          window.__shared = {
            title: data.title,
            name: f && f.name,
            type: f && f.type,
            size: f && f.size,
            text: f ? await f.text() : null,
          };
        },
        configurable: true,
      });
    });
    await page.goto(baseURL, { waitUntil: 'networkidle' });
    await page.waitForSelector('.view-today');
    await seed(page);
    await page.waitForTimeout(600);

    await page.click('[data-act="export"]');
    await page.waitForTimeout(500);

    const shared = await page.evaluate(() => window.__shared);
    ok('调用了 navigator.share', !!shared);
    ok('分享了 title', shared && shared.title === '墩墩健康备份');
    ok('文件名为 zhoudun-backup-*.json', !!shared && /^zhoudun-backup-\d{4}-\d{2}-\d{2}\.json$/.test(shared.name), shared && shared.name);
    ok('MIME 为 application/json', shared && shared.type === 'application/json');
    ok('文件内容能解析且含药品', (() => {
      try {
        const j = JSON.parse(shared.text);
        return j.app === 'zhoudun' && j.meds.length === 1;
      } catch (e) {
        return false;
      }
    })());
    ok('提示为「已打开分享」', (await page.locator('.toast').textContent()).includes('已打开分享'));
    ok('无 JS 错误', errs.length === 0, errs.slice(0, 2).join(' | '));
    await ctx.close();
  }

  // ---------- ③ share 抛错：回退下载 ----------
  console.log('\n=== ③ 分享被系统拒绝 → 回退下载 ===');
  {
    const ctx = await browser.newContext({ viewport: { width: 440, height: 956 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
      Object.defineProperty(navigator, 'share', {
        value: async () => {
          const err = new Error('not allowed');
          err.name = 'NotAllowedError';
          throw err;
        },
        configurable: true,
      });
    });
    await page.goto(baseURL, { waitUntil: 'networkidle' });
    await page.waitForSelector('.view-today');
    await seed(page);
    await page.waitForTimeout(600);

    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 8000 }),
      page.click('[data-act="export"]'),
    ]);
    ok('分享失败后回退到了下载', !!download);
    ok('提示为「已通过下载导出」', (await page.locator('.toast').textContent()).includes('已通过下载导出'));
    await ctx.close();
  }

  // ---------- ④ 备份没准备好就点：只提示，不报错 ----------
  console.log('\n=== ④ 备份尚未生成时点击 ===');
  {
    const ctx = await browser.newContext({ viewport: { width: 440, height: 956 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    // 让数据转 dataURL 变慢，模拟首屏还没生成完
    await page.addInitScript(() => {
      const orig = FileReader.prototype.readAsDataURL;
      FileReader.prototype.readAsDataURL = function (blob) {
        const self = this;
        setTimeout(() => orig.call(self, blob), 400);
      };
    });
    await page.goto(baseURL, { waitUntil: 'networkidle' });
    await page.waitForSelector('.view-today');
    // 带照片的药：导出时要把 Blob 转成 dataURL，配合上面的延迟能稳定造出「未就绪」
    await seed(page, { withPhoto: true });
    await page.waitForTimeout(1200); // 让第一次预生成完成

    // 改数据（打卡）→ 缓存版本失效
    await page.click('[data-view="today"]');
    await page.waitForSelector('.slot');
    await page.locator('.slot').first().locator('.slot-check').click();
    await page.waitForTimeout(300);

    // 回设置页：bindSettings 立即开始重新生成（约 400ms），此刻马上点导出
    await page.click('[data-view="settings"]');
    await page.waitForSelector('[data-act="export"]');
    await page.click('[data-act="export"]');
    await page.waitForTimeout(150);
    const text = await page.locator('.toast').textContent();
    ok('数据变化后点击导出会提示「备份正在生成」', text.includes('备份正在生成'), text);
    ok('没有出现「导出失败」', !text.includes('导出失败'), text);
    await page.waitForTimeout(900);
    await page.click('[data-act="export"]');
    await page.waitForTimeout(700);
    ok('准备好的再点一次可以正常导出', (await page.locator('.toast').textContent()).includes('导出') || (await page.locator('.toast').textContent()).includes('分享'));
    ok('无 JS 错误', errs.length === 0, errs.slice(0, 2).join(' | '));
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}

console.log(`\n=== 导出测试：${pass} 通过 / ${fail} 失败 ===`);
if (failures.length) failures.forEach((f) => console.log(' - ' + f));
process.exit(fail ? 1 : 0);
