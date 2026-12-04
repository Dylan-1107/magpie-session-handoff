# 会话交接 UI 交付

日期：2026-12-04 23:04 +08:00。客户端：codex-home。版本：0.3.0。分支：`feat/handoff-ui-a`。

本单实现及独立实例验收已完成。基于无 UI 的 v0.2.0（`f93f163`）新增页面，未参考 `feat/handoff-ui` 页面代码，未合并主干。王姐纠偏后，验收只使用本项目夹具服务 3497 与独立协议宿主 3498；共享 Magpie 未继续安装、写 options 或重启。正式装配由王姐排队执行。

## 交付内容

| 视图 | 已实现行为 |
|---|---|
| 总览 | 活跃会话、今日提醒、今日交接大数字；客户端→Magpie→四档压力流图，数量决定线宽并带克制流动；等级分布、最近文档、最高压力会话；4 秒自动刷新 |
| 会话 | 按等级和实际压力降序；客户端、模型、标题、目录、轮数、请求、上下文、等级、活动、状态；搜索、筛选、无限续拉；立即提醒、忽略、已接手、恢复监测 |
| 详情 | 请求/轮数/上下文三条真实采样曲线，提醒记录续拉，关联交接文档全文与返回 |
| 汇总 | 系统主机名原样显示，本机置顶，远端只读；机器计数、最高压力会话、摘要新鲜度；R2/S3 SigV4 传输只写 `summaries/` |
| 文档 | 本机已记录工作目录中的交接文档无限续拉、全文阅读；限制到交接目录，拒绝越界 |
| 设置 | 官方目录点选整供应商或单模型、自动获取窗口；阈值/语言/总开关点选；R2 四字段默认全空；官方 options 保存，密钥不回显 |

钩子保留原计数、分档和注入逻辑，补充 title≤80、agent、modelId、事件记录和最多 120 次采样。force 下一次受监测且带工具的请求注入一次 urgent；mute/handled 停止计数及注入，支持恢复。名单外、无工具与异常旁路的原有规则保持。生产阈值为请求 60/80/92、轮数 30/50/70、上下文 40%/60%/85%，中文，summary 全空，无 demo 生产名单。

关键实现：`plugin.mjs`、`page/`、`lib/`、`session-handoff.hooks.mjs`、`pressure.mjs`。使用方式与接口草图见 `README.md`、`DESIGN.md`；阶段事实和修复记录见 `WORKLOG-ui.md`。

供王姐排队安装的本地产物：`verification/magpie-session-handoff-0.3.0.tgz`（21 个文件、47791 字节），清单与完整性字段见 `verification/package-artifact.json`。本单未将此产物装入共享实例。

## 官方接口与规范依据

官方源码基准：`yetone/magpie` 提交 `ff3a1002d65367315d7963fbcc1ed512d24d618c`。本机参考克隆保存在 `.reference/magpie/`，不进入交付包。

| 事项 | 使用方式与出处 |
|---|---|
| 启动、设置、主题 | 原样采用 `internal/gui/pagebridge.js`，对应 `page/bridge.js`；使用 `magpie.ready`、`magpie.options.get/set`、宿主主题 token 和主题变化事件 |
| 页面服务 | 按 manifest `magpie.page.service` 与插件 `server` 合同；boot 握手后进入 `magpie.service`；仅绑定 loopback，遵守代理 Origin/CSP。出处 `internal/gui/pluginpage.go`、`pageservice.go`、`assets/pluginpages.js`、`internal/plugin/host.js` |
| 模型目录 | 只读网关 `/v1/models`；读取完整 ID、display_name、context_window 与供应商信息，缓存 5 分钟。供应商监测按稳定 ID 前缀分组，避免 owned_by 随路由变化 |
| 控件与视觉 | 实际查看本体九个主视图、设置及脱敏深浅主题，按 `internal/gui/assets/app.css`、`assets/plugins/redact/redact.css` 的字体、字号、间距、圆角、色板实现；嵌入时以宿主实时 token 为准 |
| 官方同步范围 | 按 `internal/provider/backup.go`、`internal/backup/backup.go` 与插件配置实现核对：安装项/options 是否同步受宿主选项控制，秘密字段过滤，本地路径插件和 plugin-work 会话数据无跨机复制承诺 |
| 两个参照插件 | 已读本机 `@magpie-community/page-agent-office` 与 `page-fingerprint` 源码、文档及 `integration.md`，核对 page.service、boot、令牌代理、loopback、CSP 合同 |

官方 bridge 工作副本与历史 WIP 中已提交的文件均与来源字节一致；`.gitattributes` 防止 Windows 检出时转换它的换行。MIT 原文随包保存于 `page/MAGPIE-LICENSE`，署名见 `THIRD_PARTY_NOTICES.md`。

## 确认缺口后自行实现的部分

1. 社区 iframe 不可直接调用本体内置插件的 `magpie.ui` 控件对象。因此复用官方 bridge 和主题，按官方已渲染控件形态实现分段、开关、选择菜单、列表；没有引入其他设计模板。
2. 官方没有本插件的 state/events/commands/采样/交接文档接口。因此增加自己的 loopback 服务，带令牌鉴权、Host/Origin 校验、静态资源白名单、文档边界和游标续拉；设置保存仍统一走官方 options。
3. 官方同步不覆盖本插件会话摘要，也不提供任务要求的三机摘要合并合同。因此实现 S3 SigV4 与 `summaries/` 约束；出站只传计数、压力、模型、客户端等白名单摘要，远端字段再次投影，不传标题、目录、文档或密钥。
4. 共享实例禁止继续操作后，以独立协议宿主验证原样官方 bridge 的握手、主题与 options 存取；保存只重启本项目夹具服务。此宿主仅为验收工具，不进入 npm 包。

## 实际验证结果

| 验证 | 结果与证据 |
|---|---|
| `npm test` | 原有用例和新增标题、四协议、范围、命令、事件、采样、目录缓存、异常旁路全部通过；`verification/hooks.log` |
| `npm run verify:service` | 真实 HTTP 鉴权/Origin/CSP/资源、135 会话/95 提醒/75 文档对账、65 模型、最高压力排序、游标无重漏、全文越界拒绝、四动作、三机摘要、离线 SigV4/前缀/白名单全部通过；`verification/service.log` |
| 页面视觉矩阵 | 五视图×深浅两套、两张设置底部、700/390 各五视图，共 20 项检查、22 张截图；已逐张亲看，无空白、重叠或横向溢出；`verification/browser-matrix.json` |
| 页面交互 | 136 会话续拉及刷新无重漏，最高压力首行；详情徽标颜色正确，三曲线各 24 采样；95 记录及 75 文档续拉、全文末尾/返回、所有行内动作、空态、三机本机置顶与远程只读通过；`verification/browser-flows.json` |
| 设置官方桥接 | 65 模型续拉、供应商半选、点选阈值/语言/开关、草稿保留、保存/重连/持久化/密钥不回显通过；2 次 options.set、0 桥接错误；结束恢复默认阈值、中文、开启、供应商全选与空 summary；`verification/browser-options.json` |
| 真实钩子跨档 | 离线直接执行本项目真实钩子：59 次 low/零注入→61 次 watch/新增 2 次注入；总览未点刷新即与 state 一致，列表 61 次/留意；`verification/browser-watch.json` |
| 语法与设计检查 | 22 个 JS/ESM 文件 `node --check` 通过，`verification/syntax.log`；Impeccable 对未提交改动检测为 `[]`、退出 0，`verification/design-detect.log` |
| 发布边界 | 运行 `node scripts/verify-release.mjs` 检查候选交付文件脱敏、生产默认、官方 bridge 哈希、npm 打包边界；最终结果见 `verification/release.json` |

截图与原始日志只在工作区本机保留。公开仓提交脱敏 JSON 结果与脚本，不提交含本机目录/主机名的截图、runtime 或参考克隆。`verification/visual-review.json` 记录逐图验收的 32 张有效证据及 SHA256；旧共享实例截图、旧诊断截图不作为本次交付验收依据。

## 截图位置

以下路径均相对工作区，位于 `verification/`：

| 视图 | 浅色 | 深色 |
|---|---|---|
| 总览 | `overview-light.png` | `overview-dark.png` |
| 会话 | `sessions-light.png` | `sessions-dark.png` |
| 汇总 | `summaries-light.png` | `summaries-dark.png` |
| 文档 | `documents-light.png` | `documents-dark.png` |
| 设置 | `settings-light.png` | `settings-dark.png` |
| 设置底部 | `settings-light-bottom.png` | `settings-dark-bottom.png` |

窄屏：五视图各自的 `*-narrow-700.png`、`*-narrow-390.png`。详情与全文：`session-detail-chart.png`、`document-fulltext.png`。交互：`sessions-loaded-136.png`、`documents-loaded-75.png`、`sessions-empty.png`。跨档：`overview-watch-59.png`、`overview-watch-61.png`、`session-watch-61.png`。设置桥接：`settings-model-mixed.png`、`settings-saved-reconnected.png`。

复验工具：`scripts/preview.mjs`、`verify-browser.mjs`（matrix/flows）、`verify-options-browser.mjs`、`verify-watch-browser.mjs`、`verify-service.mjs`、`verify-release.mjs`。通过 Orca 浏览器逐页操作与截图；尺寸模拟只验布局，原生尺寸单独验证实际鼠标操作。安全停止自己的实例使用 `scripts/stop-preview.ps1`。

## 未验范围与运行限制

- 真实 R2 桶与真实三机联网传输未验；签名、路径前缀、收发与远端字段过滤已通过离线接口验收。预览明确阻断真实 R2，不发模型推理请求。
- 最终版本在共享 Magpie 的安装、正式代理与多端装配未验，由王姐排队安装。独立宿主验收不能替代该步骤。
- 文档发现范围是 state 中已记录会话的交接目录，扫描深度最多 4 层、最多 2000 个文件；全文超过 4 MB 提示本机打开。
- Impeccable 的 `--changed` 只覆盖本轮未提交修改，完整页面以本次截图和实际交互验收为准。
- npm dry-run 检查使用现有调用方式，可能出现 Node `DEP0190` 提示；不影响验证结果或交付包。

## 推送与完工信回执

- 功能与交付提交 `53f242e827a40723b35bac7a73802d49e329b489` 已推送既有 GitHub origin 的 `feat/handoff-ui-a`，`git ls-remote` 核对一致；推送回执 `verification/push.log`。后续仅补录本节和工作留档。
- R2 完工信：**发信失败**。署名 `codex-home`，按现成工具与原任务标题发送，并按 `LETTER.md` 原样重试一次；两次均在 HTTP 发送前抛出 `UnicodeEncodeError`。工具将中文任务标题中的汉字保留在对象 URL，Python 请求行按 ASCII 编码时报错。未收到 HTTP 成功回执，没有改工具或换发送路径；原始证据 `verification/letter.log`。
- 最终状态见 `verification/delivery-status.json`。独立预览 3497/3498 保留供本机查看，3497 `/health` 已确认版本 0.3.0；共享 Magpie 未继续操作。未合并主干。
