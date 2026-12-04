// Builds a fixture world for the page: 57 sessions over eight clients,
// four pressure levels, an events log, pressure samples and six handoff
// documents under fake working folders. Nothing here is a real path or a
// real machine; `fixture-pc` is the name the fixture service reports.
//
// Usage: node tools/fixture.mjs [root]
//        default root: .fixture

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(process.argv[2] || ".fixture");
const STATE = join(ROOT, "state");
const WORK = join(ROOT, "work");

rmSync(ROOT, { recursive: true, force: true });
mkdirSync(STATE, { recursive: true });
mkdirSync(WORK, { recursive: true });

const AGENTS = ["codex", "zcode", "dsh", "claude", "opencode", "gemini", "qwen", "pi"];
const MODELS = [
  ["xingchiapi/gpt-6.1-sol", "gpt-6.1-sol", "GPT-6.1 Sol", 1050000],
  ["luna/gpt-6.2-astra", "gpt-6.2-astra", "GPT-6.2 Astra", 1050000],
  ["ay/gpt-6.1-sol", "gpt-6.1-sol", "GPT-6.1 Sol", 1050000],
  ["gptxiaoyi/gpt-6.2-sol", "gpt-6.2-sol", "GPT-6.2 Sol", 1050000],
  ["tokenrhythm/deepseek-v4.1-flash-1017", "deepseek-v4.1-flash-1017", "DeepSeek V4.1 Flash", 1048576],
  ["opencsg/glm-5.3-flash", "glm-5.3-flash", "GLM-5.3-Flash", 1000000],
];
const PROJECTS = [
  { dir: "orion", title: "Orca 工作区：整理交接页的组件结构" },
  { dir: "lumen", title: "把网关压测脚本收敛成可复用的命令" },
  { dir: "harbor", title: "修 R2 摘要上传的签名路径" },
  { dir: "meadow", title: "给导出流程补一份验收清单" },
  { dir: "atlas", title: "把旧的会话文件迁进新目录" },
  { dir: "pebble", title: "检查五个视图在深色主题下的对比度" },
];
const TASKS = [
  "把交接文档的六节模板写进提示词",
  "对照 state.json 校准页面数字",
  "把会话列表改成压力降序并补详情曲线",
  "排查提醒注入在工具步骤上的重复计数",
  "给汇总页接上 summaries 前缀的只读数据",
  "统一设置页的阈值步进器交互",
  "补一组无限下滑的夹具数据",
  "把模型目录按供应商分组",
  "确认深色主题下的进度条颜色",
  "把事件记录从 state 行里拆出来",
  "给交接文档加全文预览",
  "整理测试脚本的临时目录",
  "把本地服务端口改成可配置",
  "去掉页面里重复的标题",
  "检查空状态文案与按钮位置",
  "把客户端显示名统一成产品名",
  "给强制提醒加一次消费标记",
  "把忽略和接手状态持久化",
  "补充 provider/* 的监测范围匹配",
  "给上下文比例加 40/60/85 三档",
  "验证 30 轮 / 50 轮 / 70 轮的分档",
  "把今日提醒的数字按本地时区切日",
  "检查无限列表滚动到底的提示",
  "把交接文档按修改时间排序",
  "给设置页补测试连接按钮",
  "把凭据保存进官方 options",
  "给摘要加上机器名与更新时间",
  "在总览里加客户端到等级的流线图",
  "把压力最高的会话放在首屏",
  "补齐英文界面的静态文案",
  "检查 560px 宽度下的行内动作",
  "把详情里的文档预览做成 Markdown",
  "把提醒记录的时间格式统一",
  "给会话行加状态标签",
  "把模型窗口从目录里取",
  "核对轮数与请求数的计数口径",
  "给采样加上 10 秒节流",
  "把强制提醒写进 events.jsonl",
  "修正供应商通配符的匹配顺序",
  "检查设置保存后钩子是否立即生效",
  "补齐服务接口的 404 与 403",
  "给页面服务加 CSP 头",
  "检查沙箱 iframe 下的相对路径",
  "把文档列表加搜索",
  "把图表悬停提示做成真实数值",
  "给总览加今日交接数字",
  "把最近一次交接放在首屏右侧",
  "检查空数据时的流线图",
  "给汇总卡的远程数据加只读标识",
  "把机器名改成系统主机名",
  "在设置页加自动发布间隔",
  "检查摘要里的目录只保留末两级",
  "给服务加健康检查",
  "把夹具机器名固定成 fixture-pc",
  "检查页面标题与插件清单一致",
  "补齐设置页的保存状态",
  "把阈值步进器做成点选",
  "检查 0 活跃会话时的数字动画",
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261204);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const between = (a, b) => a + rnd() * (b - a);
const int = (a, b) => Math.floor(between(a, b + 1));

// ---- handoff documents -----------------------------------------------------
const DOCS = [
  {
    project: "orion",
    name: "handoff-20261204-1632.md",
    age: 18 * 60_000,
    body: `# Orca 工作区：整理交接页的组件结构

## 目标
把交接页的五个视图拆成可独立验收的区块，先保证总览与会话页在深浅两套主题下都干净。

## 已完成
- 五个视图的骨架与切换动画
- 会话行的压力降序、上下文进度条和行内动作
- 总览的流线图：客户端 → Magpie → 四个压力等级
- 设置页的模型目录点选与阈值步进器

## 剩余
- 汇总页的远程卡片在窄窗下的换行
- 文档页在 900px 以下的返回逻辑
- 事件记录的相对时间文案

## 关键上下文
- 页面入口：page/ui.html，样式：page/ui.css，代码：page/ui.js
- 服务：server.mjs，读取 state.json、events.jsonl、samples.jsonl
- 验收端口：3493，夹具目录 .fixture

## 已定的决策
- 不引入前端框架，保持与 Magpie 插件页一致的原生页面
- 颜色全部走 Magpie 的 CSS 变量，深色不另造一套
- 列表一律无限下滑，不做分页

## 下一步
先在 1280×720 与 760×900 两个宽度各截一遍五个视图，再处理窄窗下的汇总卡。
`,
  },
  {
    project: "lumen",
    name: "handoff-20261204-1120.md",
    age: 5 * 3600_000,
    body: `# 把网关压测脚本收敛成可复用的命令

## 目标
把一次性的压测脚本收进 tools/，参数化目标地址、并发和持续时间，避免每次临时改。

## 已完成
- 脚本骨架与退出码约定
- 读取 \`/v1/models\` 选择模型
- 结果按状态码与耗时聚合

## 剩余
- 把并发模型改成可配置
- 输出一份 Markdown 摘要

## 关键上下文
- tools/stress.mjs
- 测试网关：127.0.0.1:3425
- 只打 loopback，不碰远程

## 已定的决策
- 不加依赖，使用 Node 自带 fetch
- 默认 8 并发，最多 32

## 下一步
补齐参数校验后跑一次 30 秒的冒烟。
`,
  },
  {
    project: "harbor",
    name: "handoff-20261203-1745.md",
    age: 26 * 3600_000,
    body: `# 修 R2 摘要上传的签名路径

## 目标
让 summaries/ 前缀的上传在 R2 与本地 MinIO 上都能通过 SigV4 校验。

## 已完成
- 规范化 endpoint 结尾的斜杠
- 把对象键限定在 summaries/
- 补了列表请求的 canonical query

## 剩余
- 用真实桶做一次只读列表验证
- 把 403 的错误信息收敛成可读文案

## 关键上下文
- summary.mjs：signedFetch、listSummaryKeys、putSummary
- 只写 summaries/，绝不碰桶里其他前缀
- 凭据只来自插件 options，不落仓库

## 已定的决策
- 区域固定 auto，R2 与 MinIO 都接受
- 路径风格寻址，不用 virtual-host

## 下一步
在本地 mock S3 上覆盖 GET / PUT / LIST 三条路径，再合回主线。
`,
  },
  {
    project: "meadow",
    name: "handoff-20261203-0940.md",
    age: 30 * 3600_000,
    body: `# 给导出流程补一份验收清单

## 目标
导出前能一眼看出缺了哪些产物，避免交付时才发现截图或录屏没存。

## 已完成
- 清单的六项分类
- 每项的路径约定

## 剩余
- 把清单接进交付文档模板
- 给截图命名加日期

## 关键上下文
- verification/ 存最终截图
- DELIVERY-ui.md 引用截图路径

## 已定的决策
- 清单只列本机需要确认的项，不写远程步骤

## 下一步
先按清单走一遍本次 UI 交付。
`,
  },
  {
    project: "atlas",
    name: "handoff-20261202-2210.md",
    age: 46 * 3600_000,
    body: `# 把旧的会话文件迁进新目录

## 目标
把散在几个临时目录里的会话记录集中到 plugin-work/session-handoff 下。

## 已完成
- 扫描旧目录并列出候选
- 去重规则：按首条用户消息的哈希

## 剩余
- 迁移后校验行数
- 清理空目录

## 关键上下文
- 旧目录：临时工作区的 .session 子目录
- 新目录：plugin-work/session-handoff

## 已定的决策
- 只复制，不删除原文件，确认后再清理

## 下一步
写一个只读的比对脚本。
`,
  },
  {
    project: "pebble",
    name: "handoff-20261202-1405.md",
    age: 52 * 3600_000,
    body: `# 检查五个视图在深色主题下的对比度

## 目标
把页面放进 Magpie 的深色主题，逐页检查文字、边框、进度条和图表。

## 已完成
- 总览与会话页的初检
- 进度条在深色下的绿色与蓝色区分

## 剩余
- 汇总卡与设置页
- 图表网格线在深色下是否过亮

## 关键上下文
- 主题变量来自 pagebridge.js 的 --magpie-*
- 深色背景 #1a1a1e，卡片 #232327

## 已定的决策
- 不手写第二套颜色，只补必要的 fallback

## 下一步
用 1280×720 截五个视图的深色版本。
`,
  },
];

const projectDirs = new Map();
for (const p of PROJECTS) {
  const cwd = join(WORK, p.dir);
  const handoff = join(cwd, ".magpie", "handoffs");
  mkdirSync(handoff, { recursive: true });
  projectDirs.set(p.dir, { cwd, handoff });
  writeFileSync(
    join(cwd, "README.md"),
    `# ${p.dir}\n\nFixture working folder for the 会话交接 page. Nothing here is real.\n`,
  );
  // a little source tree so the folder looks lived in
  mkdirSync(join(cwd, "src"), { recursive: true });
  writeFileSync(join(cwd, "src", "index.js"), `// ${p.title}\nexport const ready = true;\n`);
}
const now = Date.now();
for (const d of DOCS) {
  const dir = projectDirs.get(d.project);
  writeFileSync(join(dir.handoff, d.name), d.body);
  // set mtime through utimes
  const when = new Date(now - d.age);
  try {
    const fs = await import("node:fs");
    fs.utimesSync(join(dir.handoff, d.name), when, when);
  } catch {}
}

// ---- sessions --------------------------------------------------------------
const levels = ["low", "watch", "recommended", "urgent"];
// 12 urgent, 15 recommended, 17 watch, 10 low, 2 muted, 1 handled
const plan = [
  ...Array(12).fill("urgent"),
  ...Array(15).fill("recommended"),
  ...Array(17).fill("watch"),
  ...Array(10).fill("low"),
];
const rows = [];
const events = [];
const samples = [];
const baseTime = now - 3 * 3600_000;

for (let i = 0; i < plan.length; i++) {
  const level = plan[i];
  const agent = AGENTS[i % AGENTS.length];
  const [modelId, model, , window] = MODELS[i % MODELS.length];
  const project = PROJECTS[i % PROJECTS.length];
  const cwd = projectDirs.get(project.dir).cwd;
  const keyBase = `s:fixture-${String(i + 1).padStart(4, "0")}`;
  const key = `${keyBase}#${(0x9e37 + i * 7919).toString(16).slice(0, 12)}`;
  const rank = levels.indexOf(level);
  const ratio =
    level === "urgent" ? between(0.86, 1.18) : level === "recommended" ? between(0.61, 0.84) : level === "watch" ? between(0.41, 0.59) : between(0.04, 0.38);
  const steps =
    level === "urgent" ? int(93, 128) : level === "recommended" ? int(76, 91) : level === "watch" ? int(56, 75) : int(2, 40);
  const turns =
    level === "urgent" ? int(70, 96) : level === "recommended" ? int(51, 68) : level === "watch" ? int(30, 49) : int(1, 28);
  const updatedAt = now - int(1, 170) * 60_000;
  const createdAt = updatedAt - int(2, 20) * 3600_000;
  const muted = i >= plan.length - 3 && i !== plan.length - 1;
  const handled = i === plan.length - 1;
  const status = handled ? "handled" : muted ? "muted" : "active";
  const title = `${TASKS[i % TASKS.length]}`;
  const row = {
    key,
    base: keyBase,
    turns,
    steps,
    lastInputTokens: Math.round(ratio * window),
    model,
    modelId,
    agent,
    cwd,
    title,
    status,
    level,
    ratio,
    lastInjectedRank: rank,
    createdAt,
    updatedAt,
  };
  if (i === 3) row.force = true;
  rows.push(row);

  // samples: a rising curve over the last hours
  const n = level === "urgent" ? 34 : level === "recommended" ? 26 : level === "watch" ? 20 : 12;
  const start = Math.max(createdAt, updatedAt - 2.5 * 3600_000);
  for (let k = 0; k < n; k++) {
    const p = k / Math.max(1, n - 1);
    const lv = levels[Math.min(3, Math.floor(p * 4))];
    samples.push({
      ts: Math.round(start + (updatedAt - start) * p),
      key,
      steps: Math.max(1, Math.round(steps * (0.25 + p * 0.75))),
      turns: Math.max(1, Math.round(turns * (0.25 + p * 0.75))),
      ratio: Math.max(0.01, ratio * (0.25 + p * 0.75)),
      level: p > 0.82 && rank > 0 ? level : lv,
    });
  }
  // injection events
  if (rank >= 1) {
    const count = rank === 3 ? 9 : rank === 2 ? 5 : 2;
    for (let k = 0; k < count; k++) {
      const ts = updatedAt - (count - k) * int(4, 22) * 60_000;
      events.push({
        ts,
        key,
        level,
        steps: Math.max(1, steps - (count - k) * 4),
        turns,
        ratio,
        kind: i === 3 && k === count - 1 ? "force" : "inject",
      });
    }
  }
  if (status !== "active") {
    events.push({
      ts: updatedAt,
      key,
      level,
      steps,
      turns,
      ratio,
      kind: status,
    });
  }
}

// a few today/tomorrow mix for the overview counters
events.sort((a, b) => a.ts - b.ts);
writeFileSync(join(STATE, "state.json"), JSON.stringify(rows, null, 2));
writeFileSync(join(STATE, "events.jsonl"), events.map((e) => JSON.stringify(e)).join("\n") + "\n");
writeFileSync(join(STATE, "samples.jsonl"), samples.map((s) => JSON.stringify(s)).join("\n") + "\n");
writeFileSync(join(STATE, "cwds.json"), JSON.stringify([...projectDirs.values()].map((p) => p.cwd)));

// ---- options ---------------------------------------------------------------
const options = {
  enabled: true,
  models: ["xingchiapi/*", "luna/gpt-6.2-astra", "ay/gpt-6.1-sol"],
  stepsWatch: 60,
  stepsSoft: 80,
  stepsUrgent: 92,
  turnsWatch: 30,
  turnsSoft: 50,
  turnsUrgent: 70,
  contextWatch: 0.4,
  contextSoft: 0.6,
  contextUrgent: 0.85,
  modelWindows: Object.fromEntries(MODELS.map(([, bare, , w]) => [bare, w])),
  handoffDir: ".magpie/handoffs",
  language: "zh",
  statePath: "",
  debugLog: "",
  port: 3493,
  summaryEndpoint: "http://127.0.0.1:4391",
  summaryBucket: "fixture-bucket",
  summaryAccessKey: "FIXTUREACCESSKEY",
  summarySecretKey: "FIXTURESECRETKEY",
  publishMinutes: 0,
};
writeFileSync(join(STATE, "ui-options.json"), JSON.stringify(options, null, 2) + "\n");

console.log(`fixture: ${rows.length} sessions, ${events.length} events, ${samples.length} samples, ${DOCS.length} documents`);
console.log(`state: ${join(STATE, "state.json")}`);
console.log(`work:  ${WORK}`);
