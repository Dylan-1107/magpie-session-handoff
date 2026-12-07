# 更新留档

## 2026-12-07 20:50 +08:00 — v0.6.1 修复宿主取消掐断网关摘要

- 事故定位：[实测] 安装配置未显式设置宿主钩子预算，宿主使用1000毫秒默认值；同宿主代码隔离复现确认取消会掐断摘要。[推断] 两条事故轨道约1.1秒后失败、同秒有宿主超时告警，符合该触发链；历史未记录signal.reason，无法逐个排除其他合成信号。
- 已启动摘要改由自身超时管理；仍持有会话锁，完成后保存原有投影。当前钩子已超时的请求保持原历史，下一次请求应用投影。启动前已取消仍不调用摘要。
- 首轮真Claude会话证实：解除宿主取消后，两次摘要仍撞原12秒上限。将产品默认/上限改为独立60秒、最多两次；已有更短显式配置仍尊重。同会话锁等待对齐127秒，只改等待预算，避免长摘要期间提前放弃串行计数。此失败原文与后续复验均留在本单证据。
- 主副阈值、三次上限、计数结构与六节交接格式保持原有口径；本次仅修插件，不改网关或生产数据。
- 最终验收：原45组、新取消专项5组、服务4组全部通过。真实Claude一次性会话compactions 0→1，下一请求历史86→7条、18183→4285字节，测试标记保留；生产测试key前后均不存在，隔离会话已清理。
- 复现与验收入口：`verification/test-compact-abort.mjs`；审阅摘要见`verification/compactfix-1207.json`。完整证据在本单交付报告指向的`evidence-handoff-compactfix-1207/`。

## 2026-12-06 01:13 +08:00 — 暂存区与独立检出复验通过

- 暂存收尾检查通过：12份真宿主请求/响应、8份实测源码原件、25份预检文件的工作区/暂存区字节一致；未暂存package-lock或运行目录。读数见verification/final-check-v06.json。
- 从Git暂存区独立检出到verification/.runtime/checkout-v06/，使用检出后的源码和原始证据再次运行verify-product-native-v06.mjs通过；证明Git换行转换后仍可复验，不新增模型调用。回执verification/checkout-recheck-v06.json。
- 核对进程和监听端口归属后，已停止本任务独立UI夹具PID31460/3493并冻结日志，不触碰共享网关3425；停止回执verification/fixture-service-v06-stop.json。
- 下一步提交并推送Dylan-1107/handoff-v06，核对远端HEAD/master与tag状态，再按原LETTER.md发R2完工信；结果回执落verification/.runtime/，不合master、不打tag。

## 2026-12-06 01:10 +08:00 — v0.6 界面验收与交付复核

- 01:11暂存后首次格式检查发现UI验证脚本末尾一个多余空白行，已删除；不修改测试配置或产品代码，按同一检查复验。预检证据目录补入Git原字节保护，避免检出时转换原文换行。
- 原字节重新暂存后，Git将3份预检原件的CRLF判成尾随空白；保留原件，不改写证据。收尾器仅把这3份明确原件改用字节核验，另核对全部预检文件的工作区/暂存区SHA256；产品与验证脚本的格式检查规则保持。
- 页面验收完成：连续3轮保存、两个会话开关、六节落盘、五视图及浅/深/窄屏，17张交互截图；另2张明确合成的原生等待/正常/回退与输出项状态截图，共19张。主要截图已亲眼检查，console为空；见 verification/UI-v0.6.md、ui-acceptance-v06.json、ui-native-status-v06.json 和 screenshots/v06-*。
- 产品核心45组、服务原4组均通过，完整测试原文已嵌入 DELIVERY-v0.6.md。Impeccable旧骨架12项提示如实保留；R2汇总本轮使用S3替身，没有冒充真实云端产品传输验证。
- 为避免跨平台检出后CRLF/LF造成源码哈希假失败，将真宿主实测插件的8份源码按原字节存入 verification/gate-native-product-codex-2026-12-06T00-57-43.928+08-00/product-source/；全部原始SHA256与result.json一致。共用复验器先查原件字节哈希，再仅统一行尾比较当前源码，不改原始请求/响应/输出或哈希。
- 01:10离线重验四家门禁与真宿主产品链路通过，未新增模型调用；收尾检查通过：版本0.6.0、发布23文件、调用21/32、无完整密钥特征、源码格式正确。证据 verification/final-check-v06.json；暂存后继续核对Git内原始证据哈希。
- 已补PREFLIGHT-v0.6.md最新续接入口和verification/README.md，避免接手者重复准备或申请额度。原有未跟踪package-lock.json原字节保留且不提交。接下来仅暂存提交、推送本分支、核对远端并发送原单R2完工信；不合master、不打tag。

## 2026-12-06 00:59 +08:00 — v0.6 产品链路与核心回归

- 已实现原生优先/网关兜底、独立输出项副触发、取大对账、失败重试计数、摘要请求排除和窗口重置；新增纯 JS middleware，Bun hooks 负责落盘与摘要。版本已升 0.6.0，发布清单加入三个新模块。
- 保留原 22 个场景全部通过；新专项 16 组通过；持久化 7 组通过，含四个真实子进程的 80 次计数/日志并发与陈旧锁回收。原文 verification/test-v06.txt；服务原 4 组通过，见 verification/service-v06-ui-agent.txt。
- 独立代码审查复现并修复：输出对账高水位丢失、交接落盘失败不计尝试、同稳定窗口编辑前缀误重置。另修正压缩上限跨阈值误信号、失败消耗信号次数、旧回调覆盖新快照。7例同法复验通过，见 verification/review-core-v06-results.json。
- 真 Magpie 0.1.5721 上安装临时、限定真实 Codex thread 的验收插件；产品源码逐文件哈希保存，记录器不改响应。2次普通请求→原生 compaction/auto/pre_turn→新窗口正常续接，返回 V06-PRODUCT-MEMORY，产品计数重置、累计压缩1次。证据 verification/gate-native-product-codex-2026-12-06T00-57-43.928+08-00/；测试插件已通过原CLI移除，未替换用户原插件。
- 全任务真实调用 21/32，预算账本 verification/model-call-budget.json。本次没有新增额度请求。设置三轮真实保存已通过，五视图截图验收仍在执行。

## 2026-12-05 21:04 +08:00 — v0.6 门禁准备，真实额度待批准

- 任务分支 `Dylan-1107/handoff-v06`，HEAD `1cd5c9e3d2dba86f6af8e5bc031791a97b111a67`。已读取 v0.5 完整交付与设计、现有 hooks/history/store/pressure；原有未跟踪 package-lock.json 保持原字节，哈希留在准备结果里。
- 真实本机网关 `/api/hello` 为 Magpie `0.1.5721`；只读模型目录确认星驰目标模型与摘要模型存在。未发送模型请求，未读取凭据，未改共享配置。
- 找到 Codex CLI 0.174.0、ZCode CLI 4.0.0-51/runtime 0.18.0、DSH 0.2.2-rc.5。ZCode 桌面版另为 4.1.2，不把两者混为同一版本。Claude Code 经 PATH、常用 bin、安装列表、Orca 列表及两个 WSL 发行版只读定位仍未找到，不能据此说不存在。
- 参考仓库主线 `99b646d5e1e5ff97c77707517e36c209d54c9507`，只记录公开源码 SHA-256 和思路定位，不复制实现。证据 `verification/preflight-v06/reference.json`。
- 已按项目原有命令执行：npm test 22 项通过、npm run test:service 4 组通过；原文、时间、哈希在 `verification/preflight-v06/`。复验入口 `verification/preflight-v06.mjs`。
- 新增独立 Codex 门禁记录器 `verification/probe-native-codex-v06.mjs`，默认离线自检，只有显式 `--live-approved` 才转发真实请求；已验证成功 SSE 只改 total_tokens，其余事件、错误与正文保持原样。真实调用模式未验，不能声称门禁通过。
- 用户规则第 8 条要求付费接口先点头。拟申请整个任务最多 32 次真实调用（含客户端摘要），第一轮 Codex 本地记录器最多 8 次。批准前四家都只能列“未查明”，不提前改产品代码、升级版本或提交推送。
- 续接入口、实测步骤与已知限制：`verification/PREFLIGHT-v0.6.md`。下一步先获额度批准，再继续第 0 步；通过后才定稿 v0.6 用法/草图并施工。

## 2026-12-05 18:57 +08:00 — v0.5.0 第 0 步准备

- 任务：按主人 2026-12-05 新规格重做触发与交接机制。工作分支 `Dylan-1107/handoff-v05`，基线 `f33cda8`（v0.4.0）。禁止合并 master、打 tag 或改 Magpie 本体。
- 已核对：本机 `127.0.0.1:3425/api/hello` 返回 Magpie `0.1.5721`，模型目录有 `xingchiapi/gpt-6.1-sol`。
- 仓库现状：开始时有未跟踪的 `package-lock.json`（v0.4.0，325 字节），保留，不将其误认成本任务产物。
- 使用方法：在本工作树运行 `node verification/probe-xingchi-history.mjs`。它先发送 101 条 assistant 历史，再用同一个 `X-Magpie-Session` 发送摘要加 2 条近期回复。只读本机网关，不保存凭据。
- 验收标准：第一组必须得到 HTTP 400 / `session_turn_limit_exceeded`，第二组必须得到 2xx 和非空模型回复；否则停止后续功能施工。
- 证据：脚本 `verification/probe-xingchi-history.mjs`；每次实测的请求、响应原文、时间、SHA-256 和判定会写入 `verification/gate-*/`。
- 尚未执行实测，尚未修改插件功能或版本。

## 2026-12-05 19:05 +08:00 — 第 0 步通过，设计落盘

- 裸脚本两组均被 `403/client_not_allowed` 拒绝，证据 `verification/gate-2026-12-05T18-56-05/`，它不能验证计数。
- 改用真实 Codex CLI 0.174.0、项目内隔离配置、透明记录器原样转发：101 条 assistant 命中上游 HTTP 400 / `session_turn_limit_exceeded`；相同会话标识下摘要＋2 条回复成功 `OK`。证据 `verification/gate-codex-2026-12-05T18-58-57/`。
- 流式请求的外层 HTTP 200 与内层 `response.failed` 已区分；修正解析器后只重读原始证据，没有重复付费请求。
- 已写用法、两种设计比较、接口草图与边界：`DESIGN-v0.5.md`。继续沿用异步 Bun hook（最长 30 秒），不改 Magpie。

## 2026-12-05 19:22 +08:00 — 核心实现与第一轮回归

- 版本升为 0.5.0。三协议历史计数、85 条摘要投影、失败交接、次数上限、会话开关和页面后端已实现。R2 传输保留。
- 首轮 npm test：20 项全绿，原文 `verification/test-v05.txt`。摘要使用本机 HTTP 替身，不能作为真实模型可用性的证明。
- 本机 `/v1/models` 真实返回默认摘要模型 `auto/deepseek-v4.1-flash-1017`，上下文 1048576、最大输出 393216。
- 复查修正：关闭自动压缩不能凭空增加交接条件；仍只有压缩失败、次数上限和手动按钮触发交接。缺 thread_id 的 subagent 按首任务分开，无法区分完全相同首任务且同标识的线程，需如实交代。
- 服务冒烟与夹具尚使用旧数据，正在更新；界面尚未截图验收。

## 2026-12-05 19:34 +08:00 — 真实摘要与服务冒烟通过

- 真实默认摘要模型经本机网关首次成功：85 → 6，7470 ms，压缩次数 1，仍监测中。请求、响应、输出历史和状态：`verification/live-compact-2026-12-05T19-23-58-160-08-00/`。
- `npm test` 20 项通过；`npm run test:service` 4 组通过；输出原文分别在 `verification/test-v05.txt`、`verification/service-v05.txt`。
- 夹具、流量演示与冒烟已改用新机制。演示 hook 得到 85 → 6，证据 `verification/traffic-v05.txt`。夹具重建仅允许本项目 `.fixture`，临时证据留项目 `verification/.runtime/`。
- 交接文档将已有六节摘要填入对应章节，追加最近用户/模型原文及最后回复；无成功摘要时保留原文证据，明确未确认项。
- 后台独立夹具服务 PID 32204，验收页面 3493，不改共享 Magpie。开始实际截图检查五视图。

## 2026-12-05 19:56 +08:00 — 界面复现修复与最终验收

- 真实两次保存复现：首次保存替换草稿对象后，表单监听器仍捕获旧对象，第二次保存丢改动。保存后重建表单已修复；用同样的 86/4/关闭 → 85/3/开启操作复验通过。
- 修正「永不交接」筛选仍查旧 muted 状态、已交接会话仍显示立即交接字样、Responses 内联 developer/system 指令需原样保留等问题。
- 最终核心回归已扩到 22 项全通过；服务 4 组通过。证据 `verification/test-v05.txt`、`verification/service-v05.txt`。
- Orca 专用页真实点击两个开关，六节文档和原始快照已复制 `verification/ui-click-handoff.*`。浅/深色 900×540、窄屏 390×540 无页面横向溢出；console 为空。脚本、读数、输出和截图：`verification/ui-acceptance.mjs`、`verification/ui-acceptance.json`、`verification/ui-v05.txt`、`verification/screenshots/v05-*`。
- 首轮 1280 截图被 Orca 桌面捕获重复拼片，不能作为视觉证据；已用无拼片的 900px 重新截图并亲眼核对。复跑脚本中的布尔值与过期 keep-alive 问题已修正，没有改产品配置规避验证。
- Impeccable 检测保留的旧小字号、占位符对比度、状态点/骨架动画提示见 `verification/impeccable-v05.json`；本任务保留五视图骨架，没有扩大为界面重设计。

## 2026-12-05 20:01:39 +08:00 — 收尾证据与交付说明

- 最终 npm test 22 项全绿、服务 4 组通过，原文已嵌入 DELIVERY-v0.5.md。
- 第 0 步四个原始请求/响应 SHA-256 核对通过；打包 20 文件、无旧 options、无疑似完整 Key 特征；verification/final-check.json 为证。
- .gitattributes 固定实测字节，不做 CRLF 转换。交付说明列明真实宿主安装、真实 R2、无稳定线程标识等未验边界。
- 下一步仅提交并推送本分支、核对远端 HEAD、给王姐发一封完工信；不合 master、不打 tag。


## 2026-12-05 20:05:50 +08:00 — 提交前复核

- 已完整读取 DELIVERY-v0.5.md，22 项核心回归、4 组服务冒烟和 UI 原文齐全。
- 再跑 verification/final-check.mjs 通过：四份原始门禁哈希一致，版本/默认设置/发布文件/四模型/R2 保留项正确，完整密钥特征无匹配。
- 重新查看已交接截图，状态与落盘提示一致。原有 package-lock.json 保留在提交之外。
- 余下动作：只提交并推送 Dylan-1107/handoff-v05、核对远端 HEAD、发最终完工信；回执留 verification/.runtime/，不合 master、不打 tag。

## 2026-12-05 20:07:07 +08:00 — 暂存证据的格式复核

- 未筛选的 git diff --cached --check 将保真日志中的 CRLF、SSE 结束空行报为格式问题；这是原始证据格式，不是功能测试失败。
- 保留所有原始字节和现有 Git 配置，收尾脚本分别检查工作区/暂存区源码格式，并核对暂存区四份门禁原文哈希；交付说明已如实补充。
- 补入被原有 state.json 忽略规则挡住的真实摘要状态证据，仅强制暂存这个明确文件。未触碰原有 package-lock.json。

## 2026-12-05 21:06:17 +08:00 — v0.6 待决信发送失败

- 已按 LETTER.md 调用原有 R2 通道发送额度求决信，并按要求原样重试一次；两次都失败，未收到 HTTP 200。
- 原因：发信工具把包含中文“从”的任务标题放入请求 URL，Python 抛出 UnicodeEncodeError（请求 URL 不能按 ASCII 编码）。没有修改发信工具、凭据，也没有改走其他发送路径。
- 原始回执：verification/preflight-v06/letter-pending.txt 与 letter-pending-retry.txt。这是待决信失败，不是 v0.6 完工信；任务尚未完成。
- 离线信号自检原文：verification/preflight-v06/probe-selfcheck.txt。原有 package-lock.json SHA-256 再次核对一致，产品代码和版本未改。

## 2026-12-06 00:35 +08:00 — v0.6 Codex 原生压缩门禁通过

- 用户已批准整个任务最多 32 次真实模型调用，已完成 Codex 3 次：普通成功响应注入 total_tokens → 同线程自动 pre_turn 原生压缩 → 新窗口普通采样保留 V06-NATIVE-MEMORY。
- 独立复验脚本 verification/verify-native-gates.mjs 核对了 9 份请求/响应和 4 份客户端输出哈希，window 0→1、context_window_id 更换；压缩响应未修改。结论：Codex CLI 0.174.0 / Responses 信号可用。
- 原始证据与正式复验结论：verification/gate-native-codex-2026-12-06T00-27-32.906+08-00/verified.json。全任务调用预算由 verification/model-call-budget.json 续记。
- ZCode CLI 使用项目内隔离配置和数据库实测中；不读真实凭据、不更改共享配置、不伪造身份。产品代码仍未修改。

## 2026-12-06 00:44 +08:00 — 四家门禁结论与设计落盘

- Codex Responses 与 ZCode CLI Anthropic：信号可用。ZCode 单改最终 message_delta.usage.input_tokens 已真实触发 auto/pre_request 压缩 completed 并继续保留标记；初次短历史 skipped 如实保留。
- DSH：未查明，走网关摘要。1e9 导致 SDK overflow 后出现原生摘要但最终错误；900000 后续接成功却无提前压缩，不将其扩大为全场景不可用。
- Claude Code：未查明，走网关摘要。文件名深扫只找到桌面版和适配辅助模块，未冒充真 CLI。证据 verification/preflight-v06/claude-locator.json。
- 请求、上下游响应、客户端输出、时间与哈希齐全。正式表 verification/GATE-v0.6.md，机器结论 verification/gate-v06-results.json，独立复验 verification/verify-native-gates.mjs。
- DESIGN-v0.6.md 已先写将来用法、两方案取舍、接口草图、计数与文件锁设计，再进入产品施工；保留 v0.5 的 22 个行为场景，新规格覆盖的重试语义明确更新。
