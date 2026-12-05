# v0.5 用法与设计

2026-12-05 19:05 +08:00。范围已由任务八条规格确定，沿用现有插件与五视图，不另起工程。

## 将来的用法

用户继续用 Codex、Claude Code 或其他客户端工作。每个请求带来自己的历史，插件重新读取 assistant 回复条数。重试同一份历史，读数不变；请求数、用户轮数、token 只展示。

默认 85 条时，在 `onRequest` 里调用本机网关的可配置便宜模型生成摘要，完成后才把本次送上游的历史改成「摘要＋最近 6 条 assistant 及其工具结果」。当前正在流出的回复不受改写。下次客户端仍带原历史时，插件验证已覆盖前缀的 SHA-256 后重新应用摘要；客户端自行压缩或改写历史导致前缀不匹配时，不复用旧摘要。累计压缩次数仍属于原会话。

设置页可改 `replyThreshold=85`、`autoCompact=true`、`maxCompactions=3`、`compactModel`。会话行上点「立即交接」，直接调用后端并落盘六节文档；点「永不交接」，该会话继续压缩但不自动交接。手动立即交接仍有效。

压缩调用共两次尝试，仍失败或已压缩 3 次再次达到阈值，就由插件生成六节文档。模型不可用时，以保存的摘要和原始请求证据生成完整六节兜底文档，明确哪些内容尚未确认，不伪造已完成事项。只有文件确实落盘才标为「已交接」。缺失 cwd 或写盘失败显示错误，不能谎报交接成功。

## 方案对照

| 方案 | 代价与限制 | 决定 |
|---|---|---|
| 在现有 Bun `magpie.hooks` 中等待摘要，再返回替换后的请求 | 不改 Magpie，天然处于请求边界；受宿主最长 30 秒预算约束 | 采用。声明 `gatewayTimeoutMs=30000`，摘要两次各至多 12 秒，并尊重宿主 AbortSignal |
| 自建长期后台代理阻塞/重放请求 | 会新增请求转发、失败恢复、代理配置，且异步 hook 不能拒绝请求 | 不采用，超出本任务范围 |

官方合同已核对：`docs/subsystems/gateway-request-hooks.md`，异步 Bun hook 可改历史，不可改 model/stream/tools；默认超时 1 秒，可配置至 30 秒。它与 250ms 的 JS middleware 是不同入口，本插件使用前者。主服务与 hooks 共用 ESM 单例。

## 核心接口草图

```js
countAssistantReplies(body, protocol) -> number
historyParts(body, protocol) -> { instructions, items }
planCompaction(body, protocol, keepRecent) -> { prefix, tail }
applyCompaction(body, protocol, projection) -> body | null
decideAction({ replies, compactions, neverHandoff }, options) -> "none" | "compact" | "handoff"
requestSummary(prefix, options, signal) -> Promise<string>
writeHandoff(session, snapshot, reason, options) -> Promise<{ path, fallback }>
adminAction(key, "handoff" | "never" | "allow" | "resume", options) -> Promise<result>
```

回复计数：Chat/Anthropic 每个 `role=assistant` 消息计一条（文本、工具调用均算）；Responses 的 assistant message 计一条，无 role 的 function/custom tool call 连续组按一个隐式 assistant 消息计，reasoning 和工具输出不单独算。摘要使用 user/context 文本，不额外占 assistant 条数。

状态保留现有 key、steps、turns、ratio 和文件布局，新增 `replies`（有效呈上历史）、`rawReplies`、`compactions`、`neverHandoff`、`projection`、`handoffPath`、`lastError`。会话标识优先客户端 thread_id，其次 ctx.session；没有稳定标识时退回原来的客户端/目录/首用户消息指纹，不能声称可完美区分无标识的同目录同提示词线程。

并发同会话请求和手动交接按 key 串行；成功前不提交摘要与计数，失败重试不增加压缩次数；已覆盖历史重试只重用投影，不再次压缩。事件记会话、北京时间、压前/压后回复数和累计次数。请求快照留在插件私有状态目录，R2 仍只传统计摘要。

## 第 0 步结果

`verification/gate-codex-2026-12-05T18-58-57/result.json`：PASS。真实 Codex CLI、同一会话标识；101 条回复返回 `response.failed`，错误原文内上游 HTTP 400 / `session_turn_limit_exceeded`；摘要＋2 条回复返回 `response.completed` / `OK`。第一轮裸脚本得到 403，另行保留，不混入计数结论。
