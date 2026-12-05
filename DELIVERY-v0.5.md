# magpie-session-handoff v0.5.0 交付说明

交付时间：2026-12-05 20:01:39 +08:00（北京时间）。分支 `Dylan-1107/handoff-v05`，基线 `master f33cda8`。本分支包含全部代码、脚本、原始实测证据和截图；合 master、打 tag 由王姐验收后决定。

## 第 0 步门禁

结论：通过，继续施工的前提已满足。真实 Codex CLI 0.174.0 经本机 `127.0.0.1:3425` 请求 `xingchiapi/gpt-6.1-sol`，同一会话标识 `c2c338bf-b600-418d-b81a-506fde1c772f`：

| 请求 | 原始结果 |
|---|---|
| 101 条短 assistant 历史 | 外层 HTTP 200 的 SSE `response.failed`；内层原文包含上游 `HTTP 400`、`session_turn_limit_exceeded`；Codex exit 1 |
| 同一会话换「一条摘要＋2 条近期 assistant」 | 外层 HTTP 200，`response.completed`，模型原文 `OK`，Codex exit 0 |

这证明本次星驰实测可通过缩短呈上历史恢复调用。没有使用请求次数、用户开口数或服务端累加器替代历史回复计数。

原始请求、响应、客户端 stdout/stderr、时间及 SHA-256：`verification/gate-codex-2026-12-05T18-58-57/`，总判定 `result.json`。四个请求/响应哈希已在收尾脚本复核通过。第一次裸脚本被 `403/client_not_allowed` 拒绝，另存 `verification/gate-2026-12-05T18-56-05/`；未将它当计数依据。真实 CLI 透明转发，没有伪造客户端 User-Agent 或读取用户凭据。

脚本：`verification/probe-xingchi-history.mjs`、`verification/probe-xingchi-codex.mjs`。后者支持 `HANDOFF_PROBE_RECHECK` 只重新解析已有原文，不重复付费请求。网络重跑会使用模型额度。

## 交付行为与改动文件

| 文件 | 最终行为 |
|---|---|
| `package.json` | 版本 0.5.0；删除九个旧阈值字段；默认 85/自动压缩开/成功压缩上限 3；可配摘要模型、保留条数、超时；异步 hook 预算 30000ms |
| `history.mjs`（新增） | 三协议 assistant 历史计数；工具依赖配对；近期原文保留；系统/开发者指令保留；按原始前缀 SHA-256 重用摘要；客户端自行压缩后失效 |
| `pressure.mjs` | 所有自动动作只看本次有效历史回复数；旧 steps/turns/context 仅展示；强制限制四个模型 |
| `session-handoff.hooks.mjs` | 请求边界压缩、同会话串行、重复历史复用、成功次数、失败交接、会话开关、请求快照和北京时间事件；onResponse 不累加回复 |
| `handoff.mjs`（新增） | 仅本机网关摘要调用，固定最多两次；摘要六节校验；插件直接写六节文档及完整历史快照；有摘要则填各节，无摘要则用最近原文兜底并标明未确认项 |
| `server.mjs` / `store.mjs` | 立即交接真实后端入口；永不交接/取消/恢复；新状态与统计；旧 options 清理；不回显 Secret Key |
| `page/ui.html` / `ui.js` / `ui.css` | 保留五视图；新设置表单、两个会话开关、单一回复曲线、已交接状态；修复真实两次保存丢改动；修正永不交接筛选与窄屏状态字样 |
| `test.mjs` | 22 项回归，含三协议工具历史、85、重试、并发、三次后交接、失败转交接、永不交接、HTTP 立即交接、进程重启、指令保留与目标提取 |
| `tools/smoke-service.mjs` | 用既有 `npm run test:service` 跑 4 组服务/API/R2/CSP/CORS 冒烟；移除写死旧版本与旧阈值 |
| `tools/fixture.mjs` / `simulate-traffic.mjs` / `mock-servers.mjs` / `bridge-harness.mjs` | 新机制夹具与 HTTP 替身；夹具重建只允许本项目 `.fixture`；合成演示不调用真实模型 |
| `README.md` / `DESIGN-v0.5.md` / `UPDATE_LOG.md` | 用法、两种设计对照、接口与边界、逐阶段留档 |
| `.gitignore` / `.gitattributes` | 项目内隔离配置与运行时产物不入仓；原始实测证据不做换行转换，保住哈希 |
| `verification/` | 门禁、真实摘要、测试原文、收尾脚本、12 张新截图、按钮落盘产物、检测提示及打包清单 |

`summary.mjs` 的 R2 传输实现、`main.mjs` 和 `turn.mjs` 沿用基线。只在本仓本分支施工，没有修改 Magpie 本体、共享网关配置、其他仓库或任何密钥。开始时就存在未跟踪 `package-lock.json`（v0.4.0），未修改也未提交。

关闭自动压缩只停止自动摘要，不凭空增加交接条件。永不交接会话超过次数上限仍可继续压缩；失败也不自动交接，但主人手点立即交接仍有效。恢复监测不会清空累计次数。

## 真实运行与截图

真实默认摘要模型 `auto/deepseek-v4.1-flash-1017` 已从本机 `/v1/models` 确认存在。本机网关首次调用成功，用时 **7470ms，85 → 6，累计压缩 1 次，仍监测中**。证据 `verification/live-compact-2026-12-05T19-23-58-160-08-00/`；保存了调用请求/原始响应/替换后历史/状态/事件。没有因为改解析或收尾复核重复调用付费模型。

独立夹具页 3493 真运行、真点按钮。两次保存 86/4/关闭 → 85/3/开启，经 API 与界面读数核对。真点永不交接，再点立即交接，文档真实写入会话 cwd，UI 显示已交接；文件副本 `verification/ui-click-handoff.md` 与 `.history.json`。五视图、文档阅读、浅深主题、390px 窄屏均已打开检查；console 无条目。12 张截图在 `verification/screenshots/v05-*.png`；读数在 `ui-acceptance.json` / `ui-doc-acceptance.json`。最初 Orca 1280px 捕获出现重复拼片，已废弃，用无拼片 900px 截图重验并亲眼核对。

## 测试结果原文

执行的是项目已有命令，没有改配置绕过失败。测试使用真实 hook 和本机 HTTP 摘要/S3 替身；真实模型调用另列在上一节。

`npm test`：

```text
> magpie-session-handoff@0.5.0 test
> node test.mjs

PASS 01 chat 历史回复计数，含工具循环
PASS 02 responses 历史回复计数，含工具循环
PASS 03 anthropic 历史回复计数，含工具循环
PASS 04 Responses 文本块、并行工具调用、reasoning 与工具输出不重复计数
PASS 05 84 不动作、85 压缩；steps/turns/context 永不触发
PASS 06 同一历史重试不累计回复；onResponse 不加数
PASS 07 chat 85 条触发真实 hook 压缩，保留近期工具配对及系统要求
PASS 08 responses 85 条触发真实 hook 压缩，保留近期工具配对及系统要求
PASS 09 anthropic 85 条触发真实 hook 压缩，保留近期工具配对及系统要求
PASS 10 同会话并发请求只压缩一次
PASS 11 累计压缩三次后再次达到 85，自动六节交接落盘
PASS 12 压缩调用重试两次失败后立即交接，无需会话模型写文档
PASS 13 一次摘要失败后重试成功，压缩次数只加一
PASS 14 空摘要重试失败会交接；宿主取消不提交压缩结果
PASS 15 重启进程后摘要投影、压缩次数和永不交接开关仍生效
PASS 16 永不交接：超过三次仍压缩，失败也不自动交接，手动仍可交接
PASS 17 关闭自动压缩只停压缩，不新增交接触发条件；次数上限仍有效
PASS 18 子线程按自身历史独立计数和压缩次数
PASS 19 客户端自行压缩或编辑历史后不误套旧摘要
PASS 20 只监测指定四个模型，缺失 cwd 不谎报已交接
PASS 21 立即交接 HTTP 后端入口真实生成文件；永不交接入口有效
PASS 22 UI 与落盘事件只由回复数分档，压缩前后与北京时间可追溯
all tests passed (22 checks)
证据目录：D:\muse\Orca\magpie-session-handoff\handoff-v05\verification\.runtime\test-GAVbpR
```

`npm run test:service`：

```text
> magpie-session-handoff@0.5.0 test:service
> node tools/smoke-service.mjs

PASS 服务：版本、分页、回复状态、详情、文档路径边界、目录、密钥不回显
[mock-s3] put summaries/smoke-pc.json
PASS R2：读取远程摘要、连接检查、发布 summaries/ 对象（本机 S3 替身）
PASS 动作与设置：永不交接/取消/真实交接落盘/恢复/拒绝旧动作/删除旧字段
PASS 页面安全：CSP、跨站拒绝、Magpie 沙箱 null Origin 的 GET/预检/POST
service smoke passed (4 groups)
证据目录：D:\muse\Orca\magpie-session-handoff\handoff-v05\verification\.runtime\service-Cis4n0
```

UI 实测输出：

```text
PASS UI v05-settings-light 900×540 无页面横向溢出
PASS UI v05-overview-light 900×540 无页面横向溢出
PASS UI v05-never-handoff-light 900×540 无页面横向溢出
PASS UI v05-handedoff-light 900×540 无页面横向溢出
PASS UI v05-never-filter-light 900×540 无页面横向溢出
PASS UI v05-summary-light 900×540 无页面横向溢出
PASS UI v05-docs-light 900×540 无页面横向溢出
PASS UI v05-settings-dark 900×540 无页面横向溢出
PASS UI v05-sessions-dark 900×540 无页面横向溢出
PASS UI v05-sessions-narrow 390×540 无页面横向溢出
PASS UI v05-settings-narrow 390×540 无页面横向溢出
UI acceptance passed: settings save, both session switches, real handoff file, five views, light/dark/narrow
```

文档阅读补充：`verification/ui-doc-v05.txt` 原文 `PASS UI v05-doc-read-light 900×540 无页面横向溢出`。

`verification/final-check.mjs` 收尾检查：版本、默认设置、删除旧字段、四个原始哈希、打包所需模块齐全、四模型限制、R2 实现未改、完整 Key 特征扫描均通过。证据 `verification/final-check.json`、`verification/final-v05.txt`；`npm pack --dry-run --json` 清单 `verification/pack-v05.json`，20 个发布文件，不含测试快照或隔离配置。另已运行相关 Node 语法检查。

暂存全部证据后，未筛选的 `git diff --cached --check` 报出原始日志 CRLF 和 SSE 结束空行。未改写原文或 Git 配置；收尾脚本改为同时检查工作区与暂存区的源码/文档格式，明确排除 `.gitattributes` 指定的原始证据范围，并重新验证暂存区四份请求/响应的 SHA-256 与原始记录一致。功能测试命令、配置和测试输出均未改变。

## 还没验和已知限制

- 本分支没有安装进共享 Magpie 的真实 Bun 宿主，未做插件链里长时工作的全端到端验收。已核对官方异步 hook 合同与 ESM 共用方式，真实摘要经本机网关，页面使用独立夹具服务。升级时旧宿主 options 可能仍需保存一次，以启用 30000ms hook 预算。
- R2 使用本机 S3 替身验证读/写 API；没有动真实桶。未验证真实 R2 网络/权限/多机竞争。
- Responses 工具分组有合成回归；星驰实测门禁是文本 assistant 历史，未把所有工具/供应商组合逐一发给星驰确认。无角色 function/custom tool calls 连续组按一个隐式 assistant 回复；reasoning/工具输出不单独计数。
- 客户端没有稳定 thread_id，且同 session 下多个 subagent 的首任务完全相同时，插件无法可靠区分它们。每个请求的回复数仍独立读取，不能声称开关/累计次数能在缺标识时绝对分离。只带 previous_response_id 或不透明服务端历史也无法从本次请求还原旧回复数。
- 异步 hook 最长 30 秒且不能拒绝请求；摘要两次各最多 12 秒。大历史超模型窗口、网络过慢、磁盘满、超长工具链等会走错误/交接；没有用真实大历史、满盘、断电、并行多个宿主进程做破坏性验收。
- 标已交接不会替客户端开新会话，也不能阻断主人继续旧会话。需要客户端/主人读取交接文档后续开会话。
- 无成功摘要时，六节兜底保留目标、最近原文与完整快照，已完成/剩余/决策需接手者核对；插件不会假装精确知道每项验收结果。已有摘要只覆盖被压缩前缀，最新状态以近期原文为准。
- Impeccable 仍提示原骨架小字号、占位符对比度与动画，原文 `verification/impeccable-v05.json`。本任务未扩展为整套 UI 重设计。

## 提交、推送与交接给维护者

分支：`Dylan-1107/handoff-v05`。本说明与代码一起提交；最终 HEAD 用当前分支的 `git rev-parse HEAD` 核对，并在最终回复和王姐完工信中提供。推送后用 `git ls-remote origin refs/heads/Dylan-1107/handoff-v05` 比对本地 HEAD；原始回执在本地 `verification/.runtime/push-v05.txt`。

任务完工信使用 `D:\muse\zcode-letters\notify.cmd`，结果必须含分支、最终 HEAD、交付说明路径。信件成功/失败回执另存项目运行时目录；不修改发信工具或凭据。

还没合并
