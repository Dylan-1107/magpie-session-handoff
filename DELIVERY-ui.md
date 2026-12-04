# DELIVERY — 会话交接 UI（v0.3.0）

日期：2026-12-04（Asia/Shanghai）
分支：`feat/handoff-ui-b`
分支 HEAD：以远程 `feat/handoff-ui-b` 为准（主体 c177815，随后若干修复/文档提交）
底子：主干 f93f163 的无 UI 版本（package.json 已标 0.2.0），未参考 `feat/handoff-ui` 的页面代码。

## 结论

五个视图（总览 / 会话 / 汇总 / 文档 / 设置）、页面服务、模型目录点选、阈值步进器、R2/S3 `summaries/` 汇总传输都已实现，独立服务在 3493 端口完成浏览器视觉与交互验收；钩子按单子补齐 title / agent / 事件 / 采样 / force / mute / handled，原有测试全过。

**没有安装进共享 Magpie**：按王姐纠偏，三条线共用这台电脑的 Magpie，不安装、不改 options、不重启网关。页面验收走独立服务 + 夹具；最后哪一版进 Magpie 由王姐排队装。

## 做了什么

### 钩子（原计数/分档/注入逻辑保留）

- `state.json` 每行新增 `title`（首条用户消息，压缩空白后 ≤80 字）、`agent`、`modelId`、`level`、`ratio`、`status`（active/muted/handled）、`force`。
- 注入写 `events.jsonl`（`inject` / `force` / `mute` / `handled` / `resume` / `force-consumed`）。
- 压力采样写 `samples.jsonl`（每会话 10 秒最多一点，等级变化立即写）。
- 新增 `cwds.json`，记住见过的工作目录，交接文档在会话滚出 48 小时状态后仍能列出。
- `force`：下一次可注入请求按 urgent 注入一次，写事件后清标记；没有可注入的用户轮时保持待提醒。
- `mute` / `handled`：不计数、不注入；恢复后继续计数。
- 监测范围匹配同时支持裸模型名、完整路由 id、`provider/*`；设置页选整家供应商写 `provider/*`。
- 异常全吞、请求原样通过、名单外模型零影响、无工具不计数这四条未变。

### 页面服务

- `main.mjs`：Magpie 插件入口（package.json 必须有 main/exports，`magpie.page.service` 才会被 Magpie 认可）。
- `server.mjs`：只绑 `127.0.0.1:3491`（可被 `port` option 改）；页面静态文件 + 本地 JSON API；不代理网关。
- `store.mjs`：读 state/events/samples/cwds、扫描各 cwd 的 `.magpie/handoffs/*.md`、组装会话/总览/文档/汇总数据。
- `summary.mjs`：S3 兼容 `summaries/` 的 SigV4 签名读写；只允许 `summaries/` 前缀。
- 安全：拒绝非本页 Origin；沙箱 `Origin: null` 放行并回 CORS（预检 204）；`no-store`；CSP 命名具体页面 origin；secret 从不回显；路径读取限制在已知 handoff 目录内。
- 页面 name/title：`会话交接`；页面文件 `page/index.html`，服务 UI `page/ui.html`。

### 五个视图

- **总览**：大数字（活跃会话）、今日提醒 / 今日交接 / 会话总数、等级分布条、客户端 → 本机 Magpie → 四等级的流线图（线宽按会话数，SVG 动画点）、压力最高会话、最近一次交接。
- **会话**：压力降序、无限下滑；行有客户端、模型、目录、标题、轮数/请求数、上下文进度条与百分比、等级、最后活动、状态；行内动作立即提醒 / 忽略 / 已接手（非 active 显示恢复）。详情有按各自 urgent 阈值归一的三条压力曲线（上下文 / 请求数 / 轮数，带悬停提示）、提醒记录、该目录最新交接文档全文。
- **汇总**：本机置顶、远程只读；机器卡片有活跃会话、等级分布、今日提醒/交接、压力最高会话、数据新鲜度；S3 错误显示在顶部。
- **文档**：本机已知工作目录下全部 Markdown 交接文档，无限下滑 + 搜索 + Markdown 全文；窄屏切阅读视图并带返回。
- **设置**：`/v1/models` 供应商/模型点选（整家写通配符、单个写完整 id），上下文窗口自动写入 `modelWindows`；三组阈值步进器（请求数/轮数/上下文比例，自动维持 watch ≤ soft ≤ urgent）；中文/English；总开关；汇总传输 endpoint/桶/AK/SK + 自动发布间隔 + 测试连接 + 立刻发布；保存栏。

### 设置存取

- Magpie 窗口内优先使用官方 `magpie.options.get/set`（vendored 官方 bridge）。页面向本地服务同步一份内存态，供服务立即使用。
- 独立打开（本机验收）没有官方 options，写同目录 `ui-options.json`。
- 密钥只写不读：`GET /api/options` 只回 `summarySecretKeySet`，不回密钥原文。

## 官方盘点与出处

本机 Magpie 0.1.5555；官方仓库浅克隆在 `.upstream/magpie`（不随分支提交），HEAD `8472f8a`（2026-12-04）。

采用官方的部分：

1. **设计变量与控件形态**：`internal/gui/assets/app.css`。使用了它的字体栈、`--bg/--card/--fg/--fg-2/--muted/--faint/--line/--line-2/--pill/--pill-hover/--accent/--accent-soft/--accent-fg/--green/--red/--amber/--seg-*` 语义、12–14px 圆角、`1px` 发丝线、`.text` 文本按钮、`.list/.row`、`.seg` 分段控件、`.lib-switch` 开关、`.find` 搜索框、`.pop` 阴影与 12.5/11.5/10.5px 字号节奏。
2. **主人点名的「脱敏」页**：`internal/gui/assets/plugins/redact/redact.css` 与 `page.js`。总览的大数字（52px/600/-0.035em）、左侧数字 + 右侧流线图、`mo-flow` 三列布局、`mo-th` 发丝线、hub 圆点、出向按类目着色、卡片与列表收尾，都照它的结构做。流线图算法（按计数决定线数、`curve()` 贝塞尔、中央 hub、线宽与透明度）改编自该页（MIT）。
3. **页面合同**：`internal/gui/pagebridge.js`（vendored 到 `page/bridge.js`，MIT 声明见 `THIRD_PARTY_NOTICES.md`）、`internal/gui/pageservice.go`、`internal/gui/pluginpage.go`、`docs/subsystems/plugin-runtime.md`（§ page.service）。据此实现：127.0.0.1 绑定、`Origin: null`、CORS、页面 token 代理、`uiOrigin` 进 CSP、`Set-Cookie` 不设、`no-store`、服务端口由 `port` option 移动。
4. **主题**：`internal/gui/assets/pluginpages.js` 的 `TOKENS`（bg/card/fg/fg-2/muted/faint/line/accent/accent-soft/accent-fg/green/red/amber/font/code）→ bridge 的 `--magpie-*`；页面 CSS 全部优先取这些变量，深浅两套只做 fallback。
5. **模型目录**：网关 `GET /v1/models` 的 `id` / `owned_by` / `display_name` / `context_window`；设置页按 `owned_by` 分组，窗口自动取。
6. **参照插件合同**：`@magpie-community/page-fingerprint`（0.2.4，`integration.md`）的 page.service / bridge / loopback / Origin 与 CSP 处理；`@magpie-community/page-agent-office`（0.3.9）的插件页资源组织与 `magpie.options` 用法。
7. **Magpie 本体蓝与色板**：默认 accent `#4f46e5`、图表蓝 `#2563eb`、绿/红/琥珀语义色；若用户在 Magpie 设置了 accent，则走 bridge 的 `--magpie-accent`。

没有官方面、必须自创的缺口（均已在服务内隔离，不碰网关）：

| 缺口 | 自创做法 | 理由 |
|---|---|---|
| 会话列表 / 事件 / 采样 / 交接文档的读取 API | 本地 `/api/*`，读插件自己的 state/events/samples/cwds | Magpie 没有会话交接数据的官方接口；插件状态本来就归插件 |
| force/mute/handled 命令 | 本地 `/api/action` → 同宿主 admin 函数（独立服务时改 state 文件） | 官方 options 只有设置，没有逐会话命令 |
| R2 摘要传输 | `summary.mjs` 的 SigV4 GET/PUT/LIST，固定 `summaries/` | 官方同步/备份不暴露插件自定义摘要桶接口 |
| 文档全文渲染 | 页面内轻量 Markdown（不引库） | 插件页 CSP 与体积限制；只渲染标题/列表/代码/链接等常见语法 |
| 独立验收的设置持久化 | `ui-options.json` | 独立服务没有 Magpie options；Magpie 内仍优先官方 |

## 验收证据

命令与结果（2026-12-04，本机）：

```text
$ node test.mjs
all tests passed
```

新增用例覆盖：title/agent/modelId、events.jsonl、samples.jsonl、force 注入 urgent 且消费、mute/handled 不计数不注入、resume、事件种类、provider/* 匹配、80 字标题上限、未知动作/未知会话拒绝。原有用例（名单外、无工具、steps/context 升级、chat/responses、原请求不变、垃圾输入、状态落盘）全过。

```text
$ node tools/smoke-service.mjs
[mock-s3] put summaries/smoke-pc.json
service smoke passed: 9954 (catalog 9952, s3 9953)
```

冒烟覆盖：health、overview、sessions（分页/筛选）、session 详情、docs、doc（含越界路径 404）、catalog、options 脱敏、machines、summary test/publish、action mute/resume、options 保存、HTML/CSP、`Origin: null` CORS、OPTIONS 预检、JSON POST、异源 403。

真实 `state.json` 副本对照（只读复制，不写共享目录）：

```text
EXPECT total 5 active 5 todayReminders 169
API    total 5 active 5 todayReminders 169
```

实时性：用真实钩子把一条新会话刷 96 次请求（其中工具步骤为主），页面轮询后：

```text
before  active 51, todayReminders 217
after   active 52, todayReminders 283
top     "实时验证：把请求数刷过留意档，观察页面是否跟着变"  cwdDisplay ~/work/orion
```

无限下滑：会话列表滚动触发续拉 `20 → 40 → 54` 行，到底显示「没有更多会话了」。

Magpie 宿主合同模拟：`tools/bridge-harness.mjs` 用 `sandbox="allow-scripts"` 的 opaque-origin iframe 模拟 Magpie 窗口，回 hello/theme/options.get。页面在沙箱里正常渲染、深色主题生效、官方 options 生效（夹具服务里是 `xingchiapi/*`，harness 的官方 options 是 `luna/gpt-6.2-astra`，页面只显示 `luna 1/2`），证明 bridge + 官方 options + CORS/Origin null 链路可用。

截图（均在 `verification/`，夹具，无真实主机名/路径/凭据）：

- 五视图浅色：`01-overview-light.png`、`02-sessions-light.png`、`04-summary-light.png`、`05-docs-light.png`、`06-settings-light.png`
- 五视图深色：`09-overview-dark.png`、`10-sessions-dark.png`、`11-summary-dark.png`、`12-docs-dark.png`、`13-settings-dark.png`
- 详情/设置分区：`03-session-detail-light.png`、`15-session-detail-dark.png`、`07-settings-thresholds-light.png`、`08-settings-bottom-light.png`、`14-settings-bottom-dark.png`
- 窄屏：`25-narrow-sessions-light.png`（760）、`16-overview-phone-light.png`、`17-settings-phone-light.png`、`18-docs-phone-light.png`、`19-summary-phone-light.png`、`26-phone-sessions-light.png`（430）
- 英文：`20-overview-en-light.png`、`21-settings-en-light.png`、`22-sessions-en-light.png`、`22-summary-en-light.png`、`22-docs-en-light.png`
- 实时：`23-realtime-overview-light.png`、`24-realtime-sessions-light.png`
- 沙箱宿主：`27-bridge-sandbox-dark.png`、`28-bridge-options-sandbox-dark.png`

逐页检查过的项：无空白/横向溢出/元素重叠；表格列在 1264 / 760 / 430 三种宽度下不互相挤压；深浅色文字与发丝线可读；流线图、曲线、数字滚动、切换过渡和悬停提示渲染正常；无限下滑、搜索、筛选、行内动作、详情展开、文档阅读/返回、设置步进器与保存都实际点过。

## 未验项（如实）

- **没有安装进共享 Magpie**（按纠偏）。因此真实的 Magpie 窗口、真实 iframe boot 握手、真实主题 token 下的最终观感**没有在真机 Magpie 里截图**；用 sandbox harness 模拟验证了 bridge/options/CORS/theme。
- **真实 R2 桶没有验**：没有提供凭据。只在本机 mock S3 上覆盖 LIST/GET/PUT 与 `summaries/` 前缀；SigV4 逻辑按 AWS/R2 规则实现，但未对真实桶校验签名。
- **`magpie web` 反代路径没有真机验**：按官方 `pageservice.go` 合同实现了 `uiOrigin`、CSP、`Origin: null`、CORS；沙箱 harness 覆盖了同构路径。
- **真实网关流量没有接**：共享网关禁动；钩子用合成 96 请求验证。真实网关下 ctx 字段（agent/cwd/session）与模型路由 id 的差异未逐一对照。
- 生产主机名显示走 `os.hostname()`；夹具用 `fixture-pc`，没有用真实主机名截图。
- 客户端显示名映射覆盖常见 8 类；未知 agent 显示原值/未知客户端，未穷举全部客户端。

## 验收命令

```bash
node test.mjs
node tools/smoke-service.mjs
node tools/fixture.mjs
node tools/serve-fixture.mjs          # 服务 3493；mock 目录 4390；mock S3 4391
# 浏览器：
#   http://127.0.0.1:3493/?theme=light&lang=zh
#   http://127.0.0.1:3493/?theme=dark&lang=zh
node tools/simulate-traffic.mjs 96    # 真实钩子刷 watch/urgent
node tools/bridge-harness.mjs 3493 4399  # 沙箱宿主模拟
```

默认服务端口 3491（与单子一致）；本机验收用 3493，因为 3491/3492 已被另一条线占用。mock 用 4390/4391/4399，均只绑 127.0.0.1。

## 脱敏

- 代码/仓库没有真实 endpoint、桶名、账号、密钥、机器名或本机路径；`summaryEndpoint/summaryBucket/AccessKey/SecretKey` 默认全空，测试用 `FIXTUREACCESSKEY`/`FIXTURESECRETKEY` 明显占位。
- 夹具路径通过 `MSH_DISPLAY_ROOT` 显示为 `~/work/...`；截图机器名 `fixture-pc`。
- 页面从不回显 Secret Key；日志只记 method/URL（`MSH_HTTP_LOG`），不记请求体。
- 已用 grep 扫描 `C:\Users`、`D:\muse`、真实主机名、真实地址；只剩夹具占位。

## 合并状态

还没合并。成果在 `feat/handoff-ui-b`（远程 HEAD 为准）；是否合回主线由王姐拍板。

## 嫁接改造（2026-12-05 00:15，feat/handoff-ui-b）

按 R2 单子，只动设置页，其余视图未改。参照 `handoff-ui-a`（Codex 版）的设置页排法，搬了两处。

### ① 提醒阈值：3×3 下拉矩阵

- 位置：设置页 `#setThresholds` 卡片；行 = 请求数 / 用户轮数 / 上下文占用，列 = 留意 / 建议交接 / 立即交接。
- 每个格子是原生下拉（`select`，自定义箭头样式）；候选值与 `handoff-ui-a` 同源：请求数 5–300、用户轮数 5–150、上下文 10%–95%；已存但不在候选表里的值自动补进选项。
- 校验：改动和保存时都检查「留意 < 建议交接 < 立即交接」；不递增时矩阵下方显示红字，保存被拦下。
- 旧的三列步进器（`−` / `+`）已替换，未保留。

### ② 汇总传输：成组表单，跟在监测范围下面

- `#setTransfer` 卡片移到 `#setScope` 后面；Endpoint / 桶名 / Access Key / Secret Key 四个字段放进带边框的 `form-box`，两列成组、每个字段带标签。
- 默认空、占位示例：`https://<account>.r2.cloudflarestorage.com`、`my-bucket`、`Access Key ID`、`输入 Secret Key`；Secret 已设置时占位改为「留空表示不修改」。
- 自动发布改为独立的行（标签 + 分段控件）；测试连接 / 立刻发布保留。
- 供应商点选器（真实目录、整家勾选 + 单个勾选）原样未动：HTML 结构、`renderProviders`、样式均未改。

### 验证

- `node test.mjs`：all tests passed；`node tools/smoke-service.mjs`：passed。
- 夹具实例（`tools/fixture.mjs` + `tools/serve-fixture.mjs`，3493 端口；mock 网关 4390、mock S3 4391）实测：
  - 9 个下拉全部渲染，值为 60/80/92、30/50/70、40%/60%/85%；把 Soft 改成 10 时红字出现、保存被拦、API 仍为 80；改回后保存 turnsWatch=35 → API 返回 35，再恢复 30。
  - 语言切换（中文 ↔ English）矩阵表头与行名同步刷新。
  - 空态：清空 Endpoint / 桶名 / Access Key 后输入框为空并显示占位示例（31 图）。
  - 430px 宽矩阵四列不挤压；1264px 与 1000px、430px 均实际打开看过。
- 截图（3493 夹具，1264×1000）：`verification/29-settings-graft-light.png`、`verification/30-settings-graft-dark.png`；默认空态 `31-settings-graft-empty-light.png`。
- 其余四个视图切换后均正常渲染，浏览器控制台无报错。

### 改动文件

- `page/ui.html`：设置页四张卡片的顺序与结构（仅设置视图）。
- `page/ui.js`：阈值矩阵渲染/校验、设置页文案定位改用 `#setScope` 等 id、Secret 占位文案。
- `page/ui.css`：阈值矩阵、下拉、成组表单样式；删除旧步进器样式。
- `verification/README.md`：补 29–31 说明。
- 未改：服务端、钩子、其余视图的 HTML/CSS/JS。

分支状态：仍在 `feat/handoff-ui-b`（远程 HEAD 为准），还没合并。
