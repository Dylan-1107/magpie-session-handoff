# v0.6 用法与设计

2026-12-06 00:43 +08:00（北京时间）。基线 master 1cd5c9e，施工分支 Dylan-1107/handoff-v06。先完成真实门禁，再修改产品；参考实现只借鉴机制，代码独立编写。

## 将来的用法

使用者仍从会话交接页面的设置操作。默认监测四个既有模型，主阈值仍为 85。策略默认“原生优先”：仅对本机门禁证实的客户端与协议发送成功响应用量信号；其他客户端自动沿用网关六节摘要。可选择“始终用网关摘要”。每个客户端还可单独选择网关摘要，不能把未通过门禁的组合强制声明为可用。

例如设置 `{"replyThreshold":85,"outputItemThreshold":null,"compressionStrategy":"native-first"}`：副阈值跟随主阈值。改成 `"outputItemThreshold":120` 后，推理项、文本消息、工具调用逐项计数，先达到任一阈值即触发；改成 0 关闭副触发。网关摘要仍保留近期完整工具配对；工具密集时须同时把副计数压回阈值以下，否则重试后自动交接。立即交接和永不交接保持原有含义。

原生路线达到阈值后，本次请求保持原始历史，完成成功时才修改已证实有效的用量字段。下一次若是客户端自身的摘要请求，完全跳过计数与信号。客户端提交新窗口/摘要边界后，用新窗口历史重新计数，累计压缩次数加一。连续两次信号仍没有新窗口，则这次会话退回网关摘要，避免无限打信号。失败请求仍占用尝试计数；不因重试同一段历史把尝试清零。

## 两种方案与选择

| 方案 | 做法 | 取舍 |
| --- | --- | --- |
| 只扩展 v0.5 Bun hooks | 在 onResponse 返回改后的用量 | 宿主明确是事后观察，无法改变已下发响应，不能满足真实触发 |
| Bun hooks 加纯 JS middleware（采用） | Bun 负责锁、计数、摘要、交接；临时请求标记交给 middleware 剥离并修改完成事件 | 使用宿主公开合同，不改 Magpie；需共同注册两个入口并验真实宿主 |

middleware 的运行时不支持 Node I/O，所有协议识别放入纯 JS `native.mjs`。摘要网络请求仍在异步 hook 的 30 秒预算内，沿用两次各至多 12 秒。

## 核心接口草图

```js
// native.mjs：纯函数，可同时被 Bun 与 moejs 导入。
turnMetadata(body) -> object
isNativeCompaction(body, ctx) -> boolean
nativeWindow(body, protocol) -> { id: string, start: number }
selectStrategy(agent, protocol, options) -> { mode, field, verdict }
countOutputItems(body, protocol) -> number

// state.mjs：状态路径由 statePath 决定，会话键只用 SHA-256 做文件名。
ensureState(options) -> Promise<void>
withSessionLock(options, key, fn) -> Promise<any>
readSession(options, key) -> { record, counters }
writeSession(options, record, counters) -> void
readSessions(options) -> object[]
appendBounded(options, file, entry, limit) -> Promise<void>

// hooks：计数与策略决策、摘要与六节交接。
onRequest(body, ctx) -> Promise<object | undefined>
onResponse(reply, ctx) -> Promise<void>

// middleware：消费后删除临时标记；只在成功完成事件/JSON中改用量。
onRequest(body, ctx) -> object | undefined
onEvent(event, ctx) -> object | undefined
onResponse(reply, ctx) -> object | undefined
```

每会话计数结构只有版本与数字：`version, epoch, attempts, replies, outputAttempts, outputs, compactions, steps, turns, signalAttempts, lifetimeAttempts, lifetimeOutputItems`。`replies = max(持久 attempts, 本次有效窗口历史回复数)`，然后为本次普通请求预留一次 `attempts = replies + 1`，失败也不回滚。压缩请求既不预留 attempts，也不增加 steps/turns。

副指标将请求历史逐项计数与持久输出项数取大。首次接入已有历史时设定输出项基数；每次完成观察把实际输出项累加到 outputAttempts，再与历史读数取大。请求上下文带 epoch，旧窗口的迟到回调只能更新最近响应快照，不能给新窗口加输出项。回调在同一请求上下文内只处理一次。

## 持久化与迁移

`statePath` 根文件改为版本清单；相邻 `counters/<SHA256>.json` 只存上述数字与版本。原有 UI 所需的标题、工作目录、摘要投影和原始请求分别留在 `records/<SHA256>.json` 与 `sessions/<SHA256>.json`，不混入计数文件。它们仍是 v0.5 交接功能所需的本机资料，不传入 R2 汇总。

修改会话时持有同一个跨进程文件锁，读取最新 record/counters，原子写唯一临时文件后 rename；锁含所有者 PID 和随机标识，释放前核对所有者。死进程遗留锁经过短宽限期可回收；仍活着的拥有者不被按时间强抢。v0.5 根数组逐会话迁移为计数与资料文件，原 16 位摘要快照名兼容复制；迁移最终写版本清单，重复执行不覆盖新计数。

samples/events 分别保留最近 5000/2000 条，追加在文件锁内裁剪与原子替换；单条长度也设上限。读取仍兼容 v0.5 数组与既有夹具。保留五视图、四模型、R2 汇总和北京时间日志。

## 真实门禁约束与验收

Codex CLI 0.174.0 / Responses 已证明 total_tokens 信号可用。ZCode CLI 4.0.0-51 / runtime 0.18.0 已证明仅修改成功最终 message_delta 的 input_tokens 能触发自动 pre_request 摘要并继续保留标记。ZCode 桌面版 4.1.2 未被 CLI 实测覆盖。DSH 与 Claude Code 均未查明，走网关摘要，最终映射以 `verification/GATE-v0.6.md` 为准。

保留原 22 个回归场景；其中“同历史无限重试不计数”按本次明确的新规格改为尝试持久累加并触发。新增四家策略、原生请求排除、摘要边界、信号失效回退、副触发、取大对账、重启、跨进程并发、死锁回收、日志有界验证。真实宿主至少再跑产品入口的一次 Codex 信号→原生压缩→继续成功。设置页运行后截图检查浅色、深色、窄屏，并真实保存新配置。
