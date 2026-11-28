# 墩墩健康（ZhouDunDun）— 设计稿

> 猫咪「墩墩」的**喂药 / 喂食 / 喂水**记录与提醒 PWA
> 目标设备：iPhone 16 Pro Max（440×956 CSS px）、iPhone 17e（约 390×844），并向下兼容 375 宽
> 部署：`https://betaserpentis.github.io/ZhouDunDun/`（与仓库内其他子项目同级，纯静态，无构建）

---

## 1. 需求拆解

### 1.1 用户原始描述

1. 设置里能录入墩墩要吃哪些药：**名称、具体时间、间隔多久、每次喂多少量、药品图样**
2. 日常打开像**日程表**：今天什么时间该喂什么
3. 喂完可以**打钩**标记完成
4. 食、水是**目标量进度条**，用 **＋/－** 按钮调整进度，**允许超过目标量**
5. 目标是 iPhone 16 Pro Max / 17e 上的手感

### 1.2 拆成可执行的需求点

| 编号 | 需求 | 说明 |
|---|---|---|
| R1 | 药品档案 CRUD | 名称、剂量值+单位、备注、药品图样（拍照/相册上传）、启停 |
| R2 | 服药计划 | 一个药可以有多个计划：**固定时刻**（每天 08:00、20:00）、**每周固定几日**（每周三、周六）、**每隔 N 小时**（每隔 8 小时）、**每隔 N 天**（每 3 天一次）；带生效起始日、可暂停 |
| R3 | 今日日程 | 把当天所有计划的"应服时点"展开成时间线，按时间升序，显示药名/剂量/图样 |
| R4 | 打卡 | 点圆点＝已完成，写入一条记录（幂等，重复点＝撤销）；可补记漏掉的时点 |
| R5 | 食/水进度 | 每日目标量（g / ml）、步长、`＋`/`－` 调整、可超额（进度条封顶但数值照实显示） |
| R6 | 记录页 | 今日/历史的用药与食水流水，可删改 |
| R7 | 提醒 | iOS PWA 的现实限制下提供可行方案（见 §5） |
| R8 | 数据 | 本地持久化、导出/导入备份、无账号无网络也能用 |

### 1.3 明确不做（第一版）

- 多宠物切换（只服务墩墩，但数据结构预留 `petId` 字段为单宠物）
- 云端同步 / 账号体系
- 医疗剂量计算（按体重算药量）、药库百科
- 服务器推送（本仓库是 GitHub Pages 纯静态）

---

## 2. 参考项目调研

调研来源：GitHub 搜索（medication reminder / water tracker / pet tracker）。

| 项目 | 星标/许可 | 可借鉴点 |
|---|---|---|
| [waseefakhtar/dose-android](https://github.com/waseefakhtar/dose-android) | 634★ MIT | 药物提醒的数据模型：**Medicine → Schedule（interval / fixed times）→ Reminder 实例**；"每次服药是一条可勾选实例"的思路与本项目 R3/R4 完全一致 |
| [joemasilotti/daily-log](https://github.com/joemasilotti/daily-log) | 281★ MIT | 单一"今日"视图里把 **medication / food / water** 三类日志统一成一张日视图；与本项目"今日页"的信息架构相同 |
| [FancyPixel/gulps](https://github.com/FancyPixel/gulps) | 1057★ | 饮水追踪的经典交互：环形/条形进度 + 大水杯快捷按钮 + **超额记录**（超过目标用另一层颜色/标记），本项目食水卡直接沿用 |
| [112books/cuida](https://github.com/112books/cuida) | — | 纯 PWA 形态的照护提醒（含 push），可参考其**离线优先 + 提醒降级**的产品策略 |
| 仓库内 `zhou-finance/` | 本项目 | 现成同栈模板：无构建 ES Module + IndexedDB + manifest/sw + safe-area 布局，直接作为脚手架基线 |

**结论**：功能上"药物计划→今日实例→打卡"用 dose 的模型；视图上"今日页三块（用药时间线 + 食 + 水）"用 daily-log 的结构；食水交互抄 gulps；工程脚手架复用本仓库 `zhou-finance`。

---

## 3. 技术选型

| 项 | 选择 | 理由 |
|---|---|---|
| 构建 | **无构建**，原生 ES Module | 与 coc/ddp/ptcg/zhou-finance 一致，GitHub Pages 直接跑，改完刷新即生效 |
| 存储 | **IndexedDB**（`zhoudun` 库），药品图片存 Blob | 容量大、能存图片；localStorage 只放轻量设置 |
| 图片 | `<input type="file" accept="image/*">` + canvas 压缩到 ≤512px、JPEG q0.8 | 避免把几 MB 照片塞进库；iPhone 可直接拍照 |
| 样式 | 单文件 CSS + CSS 变量 | 与 zhou-finance 同构，可控尺寸细节 |
| PWA | `manifest.json` + `sw.js`（cache-first app shell） | 可"添加到主屏幕"全屏运行 |
| 状态 | 无框架，`store.js` 单一数据源 + 事件订阅 + 局部重渲染 | 体量小，避免引入依赖 |

目录结构：

```
ZhouDunDun/
├── index.html            # 单页：今日 / 记录 / 设置 三个 view
├── manifest.json
├── sw.js
├── icons/                # icon-192/512 + apple-touch-icon
├── css/style.css
├── js/
│   ├── app.js            # 启动、路由（tab 切换）、渲染编排
│   ├── store.js          # 内存状态 + 变更广播
│   ├── db.js             # IndexedDB 读写（meds / logs / settings）
│   ├── schedule.js       # ★ 计划 → 今日时点展开（纯函数，重点测试对象）
│   ├── image.js          # 图片压缩
│   ├── ics.js            # 导出 .ics 日历提醒
│   └── ui/
│       ├── today.js      # 今日：用药时间线 + 食水卡
│       ├── history.js    # 记录列表
│       ├── settings.js   # 药品/目标/提醒/备份
│       └── sheet.js      # 底部弹层（药品编辑、数量调整）
└── docs/ 或本文件        # 设计与决策记录
```

---

## 4. 数据模型

```js
// IndexedDB: db "zhoudun" v1
// store: meds  { keyPath: 'id' }
{
  id: 'med_xxx',
  name: '泼尼松龙',
  doseValue: 0.5, doseUnit: '片',      // 显示为「0.5 片」
  note: '饭后喂，混在罐头里',
  photoBlob: Blob | null,              // 药品图样（压缩后）
  color: '#F59E0B',                    // 时间线卡片强调色
  active: true,
  schedules: [
    { id: 'sch_1', type: 'fixed',   times: ['08:00','20:00'], startDate: '2026-11-28', endDate: null },
    { id: 'sch_w', type: 'weekly',  weekdays: [3, 6], time: '09:00', startDate: '2026-11-28' },
    { id: 'sch_2', type: 'intervalH', every: 8, anchor: '2026-11-28T08:00', startDate: '2026-11-28' },
    { id: 'sch_3', type: 'intervalD', every: 3, time: '09:00', startDate: '2026-11-28' }
  ],
  createdAt, updatedAt
}

// store: logs  { keyPath: 'id' }
// 用药打卡
{ id: 'log_...', type: 'med', medId, scheduleId, date: '2026-11-28', slot: '08:00',
  doseValue: 0.5, doseUnit: '片', doneAt: 1732..., source: 'check' }
// 食/水
{ id: 'log_...', type: 'feed' | 'water', date: '2026-11-28', delta: 10, unit: 'g' | 'ml', doneAt }

// store: settings { keyPath: 'key' }
feed  -> { goal: 60, unit: 'g',  step: 10 }
water -> { goal: 200, unit: 'ml', step: 50 }
prefs -> { reminderMode: 'inapp' | 'ics', theme: 'light' }
```

要点：
- **打卡幂等**：唯一键 `type+medId+scheduleId+date+slot`，重复点击＝删除该 log（撤销）。
- **食水不用逐条累加界面状态**：进度 = 当日同类 log 的 `delta` 求和，天然支持超额与撤销。
- **剂量快照**：log 里存一份 `doseValue/doseUnit`，日后改药品档案不会篡改历史记录。

---

## 5. iOS 提醒的现实限制与方案（关键决策）

事实（Safari / iOS 视 PWA 为主屏幕 Web App 时）：

1. **Safari 不支持 Notification Triggers API** → 纯前端**无法**定时唤起本地通知（关闭应用后不会有任何系统提示）。
2. **Web Push 自 iOS 16.4 起支持**，但要求：添加到主屏幕、用户授权，且**必须有服务器端用 VAPID 推送**；本仓库是 GitHub Pages 静态站点，无后端 → 不可用。
3. iOS 上 PWA 切后台会被挂起，`setTimeout` / `setInterval` 的"定时提醒"不可靠。

因此提供三档：
| 方案 | 做法 | 可靠性 | 成本 |
|---|---|---|---|
| **A. 应用内提醒（必做）** | 打开即见今日时间线：已过时点未打卡 = 红色高亮 + 「待喂 N 项」徽标 + 逾期分钟数；主屏幕图标尚无角标能力，因此在页面顶部和 Dock 上做红点 | 只要打开就提醒 | 低 |
| **B. .ics 日历导出（建议做）** | 设置页「导出提醒到日历」生成 `.ics`（含 `RRULE`，如每天 08:00 或 `FREQ=HOURLY;INTERVAL=8`），iPhone 用 Safari 下载 → 「添加到日历」→ 获得**系统级、锁屏、离线**提醒 | 高（原生闹钟级） | 中：需写 ics 生成 + 说明页面 |
| **C. 静态推送（可选，后置）** | 引入第三方（ntfy.sh / Pushover）或 GitHub Actions cron 触发 | 取决于第三方 | 高：需保管订阅端点、维护定时任务，且用户要装第三方 App |

> 若你要"锁屏必须响"，最省事的是 **B**；如果要"毫秒不差且免手动"，只能走 **C**。
>
> **v1 实现范围**：只做了 A（应用内提醒）+ 逾期高亮 + 顶部徽标，`.ics` 导出（B）尚未实现，等你确认后再加。

**.ics 导出时的 UID 设计（避免重复提醒）**：iOS 日历导入 `.ics` 时按 `UID` 去重：

- UID 稳定（如 `zhoudun-<medId>-<scheduleId>@zhoudun`）→ 重新导入 = **覆盖更新**同一事件
- UID 每次变化 → 旧事件留在日历里，新旧**叠加**，出现双份提醒

所以实现时约定：UID 由「药品 id + 计划 id」派生（不含时间），改时间只改同一 UID 的 `DTSTART/RRULE`；删除的计划额外输出一条 `STATUS:CANCELLED` 的同 UID 记录，导入后旧提醒会被清掉。同时提供 `X-WR-CALNAME:墩墩健康` 便于在日历 App 里单独管理。

**其他已确认的坑**：Safari「添加到主屏幕」只在分享菜单里（不能程序触发）；`apple-mobile-web-app-capable=yes` 才全屏；离线需先联网打开一次完成 sw 预缓存。

---

## 6. 页面与交互

### 6.1 底部 Tab（3 个）

`今日` · `记录` · `设置` —— 固定底部，高度 56 + `env(safe-area-inset-bottom)`，图标 + 中文标签，命中区 ≥44px。

### 6.2 今日页（主屏）

```
┌──────────────────────────────┐
│ 🐱 墩墩健康        11月28日 周五│  ← 顶栏（safe-area 内）
│ 待喂 2 项 · 下次 20:00 泼尼松龙 │  ← 状态条（有逾期→红）
├──────────────────────────────┤
│ 今日用药                      │
│ ┌──────────────────────────┐ │
│ │ ○ 08:00 [图] 泼尼松龙 0.5片│ │  ← 未打卡：空心圈
│ │   ✓ 08:00 [图] 甲硝唑 1/4片│ │  ← 已打卡：实心勾 + 卡片降透明度
│ │ ● 14:00 [图] 益生菌 1 袋    │ │  ← 逾期未打卡：红圈 + 抖动提示
│ │ ○ 20:00 [图] 泼尼松龙 0.5片│ │
│ └──────────────────────────┘ │
│ 今日饮食                      │
│ ┌──────────────────────────┐ │
│ │ 猫粮   ▓▓▓▓▓▓░░░░ 45/60 g │ │
│ │        [－10]   [＋10]     │ │
│ ├──────────────────────────┤ │
│ │ 饮水   ▓▓▓▓▓▓▓▓▓▓ 230/200 ml││  ← 超额：条满 + 「+30」角标
│ │        [－50]   [＋50]     │ │
│ └──────────────────────────┘ │
└──────────────────────────────┘
```

交互细节：
- 时间线卡片**点右侧圆圈**即打卡；长按/右滑出「改为部分剂量」「补记时间」。
- 食水 `＋/－` 支持**长按连续加减**（`pointerdown` + 100ms 节流，400ms 后加速）；单击＝一次 step。
- 超额：进度条满、颜色换成绿色描边，右侧显示 `230 / 200 ml` 与 `+30` 徽标。
- 当天结束（凌晨）后「今日」自动切到新的一天，逾期项归入历史（历史里标红「漏喂」）。
- 顶部支持左右滑动切「昨天 / 今天 / 明天」，明日视图只读预览（预告排班）。

### 6.3 记录页

- 分段控件：`用药` / `饮食` / `全部`
- 按日期分组，显示时间、项目、数量、状态（完成/漏喂/手动补记）
- 每条可左滑删除（撤销式 toast「已删除 · 撤销」）

### 6.4 设置页

- **药品管理**：列表（图样缩略 + 名称 + 剂量 + 计划摘要 + 启用开关）→ 编辑弹层
  - 编辑弹层字段：图样（拍照/相册，可删）、名称、剂量值 + 单位（片/粒/ml/袋/滴 下拉 + 自定义）、备注
  - 计划区：`每天固定时刻`（可加多个时间 chip，用 `<input type="time">`）/ `每隔 N 小时`（数字 + 首次时间锚点）/ `每隔 N 天`（数字 + 时间）；每个计划可单独暂停、删除
- **饮食目标**：猫粮目标 g + 步长；饮水目标 ml + 步长；单位可改
- **提醒**：应用内提醒开关、逾期阈值（默认 0 分钟）、导出 .ics 按钮 + 图文说明
- **数据**：导出 JSON 备份 / 导入（校验 schema 后再合并）/ 清空当日 / 危险操作二次确认

### 6.5 视觉基调

- 暖猫系：主色 `#F97316`（橙）/ 辅助 `#FDE68A`（奶油黄）/ 背景 `#FFFBF5` / 文字 `#3A2E2A`
- 圆角 16–20px，卡片轻阴影，字号 15–17px（正文不带 zoom，输入框 ≥16px 防 iOS 自动放大）
- 已完成态降透明度而非变灰，减少视觉噪音

---

## 7. iOS 适配清单（16 Pro Max / 17e）

| 项 | 做法 |
|---|---|
| 视口 | `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">` |
| 安全区 | 顶栏 `padding-top: env(safe-area-inset-top)`；底部 Tab `padding-bottom: env(safe-area-inset-bottom)` |
| 高度 | `100dvh`（回退 `100vh`），避免 iPhone 地址栏收起导致跳动 |
| 命中区 | 所有可点元素 ≥44×44；圆圈勾选热区 48px |
| 点击反馈 | `-webkit-tap-highlight-color: transparent`；`:active { transform: scale(.97) }` |
| 滚动 | `overscroll-behavior: contain`；列表 `-webkit-overflow-scrolling: touch` |
| 键盘 | 输入框 `font-size: 16px`；弹层用 `position: fixed` + `padding-bottom: env(safe-area-inset-bottom)`，避免键盘遮挡 |
| 宽度适配 | 内容 `max-width: 560px` 居中；440 与 390 两档验证（375 / 393 / 430 / 440 各拍一张） |
| 状态栏 | `apple-mobile-web-app-status-bar-style: black-translucent` + 背景取主题色 |
| 全屏 | `apple-mobile-web-app-capable: yes`、`display: standalone`、`orientation: portrait` |

---

## 8. 里程碑

| 阶段 | 内容 | 验收 |
|---|---|---|
| **M1 骨架** | 目录/manifest/sw/图标/CSS 变量/三 Tab 壳/safe-area | 手机上打开可见、可装到主屏幕、离线可开 |
| **M2 数据层** | db.js（meds/logs/settings）、store.js、`schedule.js` 今日时点展开 | 控制台造数后今日页正确列出时点（含三种计划类型） |
| **M3 今日页** | 用药时间线 + 打钩/撤销 + 逾期高亮；食水进度卡 + 加减 + 超额 | 全流程可点通 |
| **M4 设置** | 药品 CRUD + 图样上传压缩 + 目标/步长 + 数据导出导入 | 新建药品后立即出现在今日时间线 |
| **M5 记录页** | 分组列表 + 删除/撤销 + 漏喂标记 | 与今日页数据一致 |
| **M6 提醒** | 应用内徽标/逾期提醒 + `.ics` 导出与导入说明 | 导出文件可在 iPhone 日历成功订阅，提醒按时触发 |
| **M7 验收** | 440×956 / 390×844 视口截图检查、离线、字体不缩放、无横向滚动 | 真机手感通过 |

---

## 9. 已确认的产品决策（2026-11-28）

1. **提醒**：先做应用内；`.ics` 等确认后另做一轮（本轮不做）
2. **食水**：不分餐，一天一个总目标 + 加减
3. **剂量单位**：下拉选单位（片/粒/ml/**g**/袋/滴/勺/包/次），数字手填
4. **药品图样**：拍照/相册 → 压缩后存本地，不上传

---

## 10. 实现状态（v1，2026-11-28）

已交付：

- `index.html` / `css/style.css` / `manifest.json` / `sw.js` / `icons/*`
  - 图标用**墩墩本人的照片**（`icons/icon-source.jpg`）裁切成 512/192/180，maskable 版本是「内容 80% + 自身模糊背景」
  - 重新生成：`sh tools/make-icons.sh`（依赖 ffmpeg），裁剪框在脚本里的 `CROP`
- `js/db.js`（IndexedDB：meds / logs / settings）、`js/store.js`（状态与操作）、`js/schedule.js`（日程展开纯函数）
- `js/ui/today.js`（今日时间线与打卡、食水卡）、`js/ui/history.js`（记录）、`js/ui/settings.js`（药品 CRUD / 目标 / 提醒 / 备份）、`js/ui/sheet.js`（弹层 / 确认框 / Toast）

与设计稿的实现差异（有意为之）：

| 项 | 设计 | 实现 |
|---|---|---|
| 添加计划的类型选择 | 弹层选择 | 改为**编辑器内联展开**（弹层会关掉编辑器，导致草稿丢失） |
| 食水连加 | 每条点击写一条记录 | **2.5 秒内的连续加减合并为一条**，抵消为 0 时自动删除，避免记录页刷屏 |
| Toast | 可多条 | 只保留 1 条，新提示顶掉旧的，避免遮挡按钮 |
| 时间 chip 编辑 | 隐藏临时 input | chip 内嵌**透明原生 `<input type="time">`**，iOS 滚轮直接可用 |
| 打卡撤销 | 再点一次 | 再点一次（幂等 key），另有「取消这次打卡」二次确认 |

验证命令：

```bash
cd ZhouDunDun
node tests/schedule.test.mjs    # 日程展开单测 43 项（含 weekly）
node tests/ui-smoke.mjs         # 视口冒烟 202 项（440×956 / 390×844）
node tests/contrast.test.mjs    # 亮色/暗色文字对比度 72 项（WCAG ≥4.5）
node tests/export.test.mjs      # 导出备份三条路径 18 项
node tests/backup.test.mjs      # 备份导出/导入完整性往返 56 项
sh tools/make-icons.sh          # 从照片重新生成图标（ffmpeg）
```

已知限制：

- 关闭应用后**不会有系统通知**（iOS 限制，见 §5），只有打开应用才有提醒
- 数据只在当前设备本地（IndexedDB），换设备需手动导出/导入 JSON
- 刷新/更新版本后，旧 sw 缓存由 `CACHE_NAME` 版本号控制；改代码时记得 bump `sw.js` 的 `zhoudun-vN`

---

---

## 12. v1.1 优化（2026-11-28 第二轮）

用户反馈后做的调整：

| # | 改动 |
|---|---|
| 1 | **移除顶部栏**：原来跨页展示「待喂/逾期」徽标，与今日页状态条重复；现在信息只在今日页状态条 + 底部 Tab 红点 |
| 2 | 删掉「点 ＋ 记一笔，长按可连加」提示（从记账模板带过来的冗余文案） |
| 3 | **今日饮食上移到今日用药之前**：饮食条目固定 2 条，用药条目数会变长，把固定的放前面视觉更稳 |
| 4 | 食水名称「猫粮」→「罐头」，默认目标 85 g / 步长 15 g（旧数据自动迁移，只改默认值） |
| 5 | **＋/－ 移到进度条两侧**：单卡纵向高度从 ~140px 降到 ~100px；按钮视觉 40px，`::after` 把命中区扩到 44px |
| 6 | **修加减闪烁**：① `.view` 淡入动画只在切页签时播（`.main.is-switching`）② 今日页的 slot/食水变更改为局部刷新（`refreshToday(root, 'slots'|'intake')`），不再整页重建 |
| 7 | **新增计划类型「每周固定几日」**：`weekdays: [0-6]` + `time`，设置页是 7 个可点的星期按钮，日程标签显示「每周日、三、六」 |
| 8 | 备份导入导出补强：`sanitizeLog` 校验脏记录、导入时释放被覆盖药品的旧 objectURL、导入后同样跑设置迁移、`version > 1` 给警告、导出/导入结果提示跳过条数 |

备份往返测试覆盖（`tests/backup.test.mjs`）确认可用导出/导入的字段：

- 药品：名称、剂量数值、单位、备注、图样（Blob → dataURL → 导入还原 Blob 且能正常显示）、启用状态
- 计划：四种类型全部字段（`times` / `weekdays` / `time` / `every` / `anchor` / `startDate` / `active`）
- 食水：`name` / `goal` / `step` / `unit`（feed 与 water 各自独立）
- 记录：全部用药打卡（含补记时间、剂量快照）与全部食水加减流水
- 提醒偏好：`prefs.inAppReminder` / `overdueHighlight`

---

## 13. v1.2 可读性修复（2026-11-28 第三轮）

| # | 问题 | 修复 |
|---|---|---|
| 1 | 「取消」按钮字色与底图太接近 | 根因是**系统深色模式**下 `.btn-ghost` 背景仍是亮米色而文字变成了浅色（浅字亮底）。引入 `--surface-2/3` 语义色变量，暗色下自动切换，字重加到 700；顺带把 `.statusbar`、`.unit-tag`、`.step-btn`、`.time-chip` 等硬编码亮底全部换成变量 |
| 2 | 逾期卡片底图与药名太接近 | 同上（暗色下逾期卡还是白粉底 + 浅色字）。新增 `--overdue-bg` / `--overdue-line`，暗色为暗红底；药名加深加粗，左侧色条改红色；逾期时间文字改用 `--red-text`（暗色为亮红） |
| 3 | 「＋ 时间」滚轮弹一下就消失 | 原来是把透明的 `<input type="time">` 覆盖在 chip 里，iOS 上一弹出滚轮就因失焦关闭。改为点「＋ 时间」**内联展开一个常驻可见的时间输入框 + 添加/取消按钮**（默认值为当前时间 +1 小时，抹到 5 分钟） |

顺带（对比度测试发现，非用户提出）：白字配亮橙 `#F97316` 只有 **2.8:1**，达不到 WCAG 4.5。新增 `--orange-fill: #c2410c`（5.18:1）用于「保存 / 添加 / 选中页签 / 星期选中」等白字填充，`--orange` 继续用于进度条和装饰；`--red-fill: #b91c1c` 用于危险按钮与角标；`--orange-ink` / `--red-text` / `--green-text` 统一文字色（暗色下换成亮版本）。

新增 `tests/contrast.test.mjs`：在 light/dark 两种 `prefers-color-scheme` 下对 19 组文字/背景算 WCAG 对比度并断言 ≥4.5，防止再次出现「看不见的字」。

---

## 14. v1.3（2026-11-28 第四轮）

| # | 问题 | 修复 |
|---|---|---|
| 1 | 导出备份提示「导出失败」 | 根因：iPhone 上 `await 生成数据 → a.click()` 已经脱离「用户手势」上下文，Safari/WebKit 会拒绝下载（且 `a[download]` 在 standalone PWA 里不可靠）。改为**进入设置页就预生成备份**（按 `dataVersion` 缓存），点击时**同步**触发：① `navigator.share({ files })` 系统分享（可「存储到文件」/AirDrop 到电脑）→ ② 回退 `a[download]` → ③ 错误提示带上具体 `name/message`；数据变动导致缓存过期时提示「备份正在生成，请稍后再点一次」而不是失败 |
| 2 | 已完成的用药沉到列表底部 | `renderSlotList` 渲染时排序：未完成优先，各自按时间升序；撤销打卡后会回到原时间位置 |
| 3 | 横屏想锁竖屏 | 调研结论（StackOverflow 实测）：**iOS Safari 故意不支持方向锁定** —— `manifest.orientation` 只对 Android/Chrome 生效，`screen.orientation.lock()` 依赖 Fullscreen API 而 Safari 没有（iOS 16.4 只补了 `ScreenOrientation.type/angle/onchange`，没补 `lock()`）。社区只有两个现成做法：横屏弹遮罩、或 **CSS 把页面整体旋转 90°**。采用后者（`v1.4` 落地）：`@media (orientation: landscape) and (max-height: 620px)` 下 `body { position: fixed; left: 100%; width: 100vh; height: 100vw; transform: rotate(90deg); transform-origin: left top }`，同时把 `--safe-top` 映射到 `env(safe-area-inset-left)`（旋转后刘海在顶部），`.app` 高度改为 `100%`（不再用 dvh），`.sheet` 用 `88%` 限高 |

测试：新增 `tests/export.test.mjs`（18 项）覆盖 无 share→下载 / 有 share→调起分享并校验文件内容 / share 被拒→回退下载 / 缓存未就绪→只提示不报错；`ui-smoke` 增加排序与横屏提示断言。

---

## 15. v1.4（2026-11-28 第五轮）

- **横屏锁定改用 CSS 旋转**（原提示条方案删除）：手机横过来时页面整体旋转 90°，排版仍按竖屏，视觉上"屏幕没变"。在 440 和 390 两档横屏视口验证：布局尺寸保持竖屏比例、旋转后铺满视口、底部 Tab 与弹层均正常
- **排序与导出改动此前未推送**，导致线上仍是旧版（用户实测"排序没变化"就是没发版）。本轮一并发布
- 测试：`ui-smoke` 增至 **122 项**（新增横屏旋转/铺满/弹层 4 项 × 2 档）

---

## 16. v1.5：排便记录 + 每日总结（2026-11-28 第六轮）

### 新增数据

```js
// logs 新增一种 type
{ id: 'p_xxx', type: 'poop', date: '2026-11-28', condition: 'normal'|'soft'|'loose'|'hard',
  note: '备注（≤120字）', doneAt: 1732... }
```

- `store.addPoop({ condition, note, at })`、`store.poopLogsOnDate(key)`、`store.POOP_CONDITIONS`
- 备注导入导出走 `sanitizeLog`（`poop` 已加入白名单，非法 condition 归一到 `normal`）

### 今日页

饮食卡下面新增一张「排便卡」：
- 头部：`💩 排便  2 次 · 成形 1 · 偏软 1`
- 当天的每次记录显示为 chip（时间 + 状况，按状况描边着色），**点 chip 可删除**（带撤销）
- `＋ 记一次` → 弹层选状况（成形/偏软/稀/干硬）+ 可选备注

### 新增「总结」Tab（今日 / 总结 / 记录 / 设置）

按日期倒序的每日总结卡片（最近 14 天 + 有记录的更早日期），每张卡：

| 区块 | 内容 |
|---|---|
| 统计三格 | 食量 `90 / 85 g`（超额显示 `+5`）、饮水 `50 / 200 ml`、排便 `2 次` + 状况明细 |
| 用药清单 | 按药聚合的 pill：`泼尼松龙 0.5 片 ×2`；`漏喂 3 项`（红）、`还有 1 项待喂`（灰） |
| 交互 | 点整张卡跳到「今日」并定位到那一天 |

### 其他

- 记录页「饮食」筛选里包含排便记录（`💩 排便 · 稀` + 备注），日期分组摘要加「便 N 次」
- 对比度：`--muted` 全局加深（白底 3.3 → 5.2），总结统计标签改用 `--ink-soft`；contrast 测试扩到 56 项（新增排便卡/chip/状况按钮/总结卡）
- `sw.js` 预缓存加入 `js/ui/summary.js`，版本 bump `zhoudun-v6`

---

## 17. v1.6：排尿记录（2026-11-28 第七轮）

- 今日页的排便卡改成一张「排泄卡」，**两行**：`💩 排便` 与 `💧 排尿`
  - 排便行：次数 + 状况汇总 + 每次的 chip（时间+状况，可删）+ `＋`（选状况弹层）
  - 排尿行：次数 + 最近时间 + 每次的 chip（时间，可删）+ `＋`（**一键记录**，toast 可撤销）
- 数据：新增 `type: 'pee'` 日志（`{ date, doneAt, note }`），`store.addPee()` / `store.peeLogsOnDate()` / `store.undoLastPee()`；备份 `sanitizeLog` 白名单加入 `pee`
- 总结页：统计格改为 **2×2**（食量 / 饮水 / 排便 / 排尿）
- 记录页：排尿记录（💧 排尿）纳入「饮食」筛选，分组摘要加「尿 N 次」
- 测试：ui-smoke 176、backup 56、contrast 62（新增排泄卡两行与排尿 chip）
- `sw.js` 版本 bump `zhoudun-v7`

---

## 18. v1.7：排泄独立分区 + 总结一键复制（2026-11-28 第八轮）

### 今日页结构（三个分区）

```
今日饮食   → 罐头 / 饮水
今日用药   → 时间线（未完成在上，已完成沉底）
今日排泄   → 排泄卡（💩 排便 / 💧 排尿 两行），分区右侧显示「便 2 · 尿 1」
```

排泄卡从"贴着饮食"改到**用药下方**并配独立分区标题，与饮食/用药的视觉层级一致。`refreshToday()` 局部刷新时同步更新分区右侧汇总。

### 总结页复制

- 顶部「**复制全部**」：把列表里所有有内容的日子拼成纯文本
- 每张卡右上角「**复制**」：只复制那一天
- 文本格式（每段之间空行）：

```
墩墩健康 · 11月28日 周六（今天）
食量：90 / 85 g（超出 5）
饮水：50 / 200 ml
排便：2 次（成形 1 · 偏软 1）
排尿：1 次
用药：泼尼松龙 0.5 片×1、甲硝唑 0.25 ml×1（漏喂 3 项，还有 1 项待喂）
```

- 复制实现：同步在点击回调里生成文本 → `navigator.clipboard.writeText`（iOS 需要用户手势，所以不能先 await 别的东西）→ 失败回退 `execCommand('copy')` → 再失败弹层展示文本让用户长按手动复制
- 点复制按钮不会触发卡片跳转（`ev.target.closest('[data-copy-day]')` 拦截）

### 测试

- `ui-smoke` 190 项：新增「三个分区顺序（饮食→用药→排泄）」「排泄卡在今日排泄分区下」「复制单日/复制全部（真实读取剪贴板内容并校验含 食量/饮水/排便/排尿/用药）」
- `contrast` 66 项：新增两个复制按钮（6.6:1 / 5.5:1）
- `sw.js` 版本 bump `zhoudun-v8`

---

## 19. v1.8：每日报告改成表格（2026-11-28 第九轮）

总结卡片从「统计格 + 药名 pill」改成两张真正的 `<table>`：

1. **指标表**（两列 + 右侧备注）：食量 `90 / 85 g`（超额 `+5`）、饮水、排便 `2 次`（状态明细）、排尿 `1 次`
2. **用药明细表**：`时间 | 用药 | 用量` 三列，按时间升序
   - 每条记录一行：计划时间 + 药名 + 用量（如 `08:00 | 泼尼松龙 | 0.5 片`）
   - **漏喂**的时点也列出来，整行红字 + `未喂` 标签（不再只给一个「漏喂 3 项」的汇总）
   - 实际打卡与计划时间偏差 > 5 分钟时，药名后加绿色小标签显示实际时间；补记的显示补记时间
   - 底部保留「漏喂 N 项 / 还有 N 项待喂」汇总

复制到剪贴板的文本同步改为**制表符分隔的表格**，可直接粘进 Excel / 备忘录：

```
墩墩健康 · 11月28日 周六（今天）
食量	90 / 85 g	超出 5
饮水	50 / 200 ml
排便	2 次	成形 1 · 偏软 1
排尿	1 次

时间	用药	用量
00:01	泼尼松龙	0.5 片	实际 21:12
08:00	泼尼松龙	0.5 片	未喂
```

测试：ui-smoke 202（新增表格结构、表头 `时间/用药/用量`、每行三列非空、含时间与剂量、复制文本为 TSV），contrast 72（表格四类单元格）。`sw.js` bump `zhoudun-v9`。
