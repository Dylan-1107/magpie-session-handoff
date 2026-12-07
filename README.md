# magpie-session-handoff

Magpie 网关会话续命与交接插件，v0.6.0。默认阈值仍为 **85**，优先让已验证的客户端完成原生压缩；没有可用信号的客户端沿用网关六节摘要。推理项、消息和工具调用另设输出项副阈值，任一到点即可触发。失败重试持久计数，压缩失败或次数用尽时自动写六节交接文档。

主计数取「持久请求尝试」与「本次窗口历史回复数」的较大值；失败与重试也占尝试。用户轮数和上下文占用只展示。本插件不要求会话模型自行写交接文档。

## 使用

按原方式从 Codex、Claude Code、ZCode 等客户端请求四个受监测模型即可：`gpt-6.1-sol`、`gpt-6.2-sol`、`gpt-6.2-astra`、`gpt-6.1-astra`。供应商前缀不限，但任何配置都不能扩大到这四个之外。

- 每次普通请求都预留并持久保存一次尝试。子线程有独立 thread_id 时完全分开；只有宿主 subagent 标志时按首任务指纹区分。
- 原生路线只修改成功完成响应的已验证用量字段；客户端在下一次普通采样前自行压缩。原生摘要请求不计数、不发信号、不覆盖普通快照。新窗口或摘要边界出现后重算计数，并只记一次压缩。
- 网关路线在请求送上游之前，把旧历史换成「摘要＋近期完整工具配对」。验证前缀 SHA-256 后复用已有投影，避免重复压缩。副阈值较小时可减少近期保留量；工具配对无法安全压回阈值时自动交接。
- 成功信号连续两次仍无新窗口，或等待超过 120 秒，本会话改走网关摘要；同窗口仅修改前缀不会清空持久计数。
- 成功压缩记一次，事件记录会话、北京时间、压前/压后回复数。同一会话可多次压缩。
- 会话行的「立即交接」直接走后端写文件；「永不交接」关闭该会话的自动交接，自动压缩仍可继续，超过次数上限也继续尝试。手动交接始终可用。
- 关闭自动压缩只停自动摘要，不额外增加交接条件；已达累计次数上限的自动交接、手动交接仍有效。

交接产物在该会话绝对工作目录下：

```text
.magpie/handoffs/handoff-<时间>-<会话指纹>.md
.magpie/handoffs/handoff-<时间>-<会话指纹>.history.json
```

Markdown 固定六节：目标、已完成、剩余、关键上下文、已定的决策、下一步。成功摘要填入对应章节，附最近原文及最后完成的回复。没有成功摘要时，用原始记录生成诚实的六节兜底文件，明确未确认项；不编造完成结果。只有文件确实写完，页面才标「已交接」。缺工作目录、目录越界、磁盘错误均记录失败，不假报成功。

## 安装与迁移

```powershell
magpie plugin add Dylan-1107/magpie-session-handoff
```

验收 v0.6 分支时，用本地路径指向本工作树；正式 master 合并和版本 tag 由维护者验收后操作。需要同时支持异步 Bun gateway hooks、JS middleware 和最长 30 秒 `gatewayTimeoutMs` 的 Magpie；本次真实宿主使用 Magpie 0.1.5721。宿主内置 middleware 必须开启。

v0.5 状态首次写入时自动迁移：根 state.json 只留版本，counters/ 下 SHA-256 文件仅保存计数与版本，records/ 保存原页面资料与摘要投影，sessions/ 保存交接所需的原始快照。原子写、跨进程文件锁与死进程陈旧锁回收保护计数；samples/events 分别保留最近 5000/2000 条，另有单条/文件大小上限。v0.6.1 起，已经启动的网关摘要脱离宿主钩子的取消信号，用独立超时完成并保存；当前钩子若先超时，下一次请求应用压缩后的历史。

| 客户端与实测版本 | 协议 | 默认策略与结论 |
|---|---|---|
| Codex CLI 0.174.0 | Responses | 信号可用；仅改成功 `usage.total_tokens` |
| ZCode CLI 4.0.0-51 / runtime 0.18.0 | Anthropic | 信号可用；仅改最终成功 `message_delta.usage.input_tokens` |
| DSH 0.2.2-rc.5 | Chat Completions | 未查明，网关摘要兜底 |
| Claude Code | Anthropic | 真 CLI 未定位，未查明，网关摘要兜底 |

ZCode 桌面版 4.1.2 未实测，不能套用 CLI 结论。当前宿主身份只有客户端名，没有可靠版本字段；默认映射是以上实测组合，其他版本有疑问时可在设置里逐家选网关摘要。详细请求、响应、时间与哈希见 verification/GATE-v0.6.md。

## 设置

| 选项 | 默认值 | 用途 |
|---|---|---|
| `enabled` | `true` | 总监测开关 |
| `models` | 上述四个 bare model | 可缩小监测范围；不能扩大四模型范围 |
| `replyThreshold` | `85` | 回复阈值，整数 2–99 |
| `outputItemThreshold` | `null` | 输出项副阈值：null 跟主阈值，正整数独立，0 关闭 |
| `compressionStrategy` | `native-first` | 原生优先；`gateway` 始终网关摘要 |
| `clientStrategies` | 四家 `auto` | 每家可选 `auto` 或 `gateway`；未验证组合始终兜底 |
| `nativeSignalAttempts` | `2` | 无新窗口时成功信号重试上限，1–3 |
| `nativeSignalTimeoutMs` | `120000` | 等待新窗口上限；到下次请求时检查 |
| `autoCompact` | `true` | 自动压缩开关 |
| `maxCompactions` | `3` | 单会话成功压缩次数上限 |
| `keepRecent` | `6` | 网关摘要通常保留的近期回复数；副阈值要求更小时逐步减少，工具链保持完整 |
| `compactModel` | `auto/deepseek-v4.1-flash-1017` | 摘要模型，可改成本机已配置的便宜模型；摘要调用会用该模型额度 |
| `compactTimeoutMs` | `60000` | 独立摘要每次最长 60 秒，固定最多尝试 2 次；尊重已有更短配置 |
| `gatewayTimeoutMs` | `30000` | 宿主等待当前 hook 的预算；不再决定已启动摘要的生命周期 |
| `handoffDir` | `.magpie/handoffs` | 必须位于该会话 cwd 内 |
| `modelWindows` | 见 package.json | 只用于展示上下文占用 |
| `statePath` | `~/.config/magpie/plugin-work/session-handoff/state.json` | 私有状态位置；旁边保存事件、采样和请求快照 |
| `port` | `3491` | 本地页面服务，只监听 127.0.0.1 |
| `language` | `zh` | 界面默认中文，保留英文切换 |
| `summaryEndpoint/Bucket/AccessKey/SecretKey` | 空 | 沿用 R2/S3 `summaries/` 汇总传输；不是会话摘要模型配置 |
| `publishMinutes` | `0` | 汇总自动发布间隔，0 为手动 |

摘要模型仅通过本机网关 `127.0.0.1:3425` 调用。开发验收可用 `MSH_GATEWAY` 改到另一本机端口，禁止外部主机。摘要请求有内部标记，避免本插件递归监测。R2 仍只传汇总数据，不传交接全文或请求快照。

## 五视图

- 总览：会话数量、压缩与交接统计、客户端流线、回复状态、最近交接。
- 会话：回复/尝试、输出项与各自阈值、累计压缩、策略与等待/回退状态；立即交接、永不交接、恢复监测；两项压力曲线和事件原文。
- 汇总：本机置顶，从 R2/S3 `summaries/` 读取其他机器的统计卡片。
- 文档：各工作目录 `.magpie/handoffs/` 的 Markdown 列表与全文。
- 设置：四模型范围、新压缩选项、通用设置、原有汇总传输。

## 验证

```powershell
npm test
npm run test:service
node tools/fixture.mjs
node tools/serve-fixture.mjs
node tools/simulate-traffic.mjs
```

前两条使用真实 hooks 与本机 HTTP 替身，不花模型额度。夹具页面 `http://127.0.0.1:3493/`、假模型目录 4390、假 S3 4391；仅重建本项目 `.fixture`，不动共享 Magpie。`tools/bridge-harness.mjs` 保留沙箱宿主模拟。

`npm test` 包含原22场景、新专项16组、状态与锁7组；服务仍有4组。真实门禁与产品验收脚本会消耗模型额度，重跑前需获得允许。第0步与实际宿主证据见 [DELIVERY-v0.6.md](DELIVERY-v0.6.md)。

## 已知边界

无历史的 `previous_response_id`、加密/不透明服务端历史无法从本次请求数出旧回复；已观察到的请求尝试仍持久保存。主回复计数中，Responses reasoning 和工具结果不加数，连续 function/custom tool calls 按一组隐式 assistant 回复处理；副计数另算 reasoning、消息和每个调用，工具结果不加数。工具分组已做合成回归，未对每种供应商组合逐一实测。

没有稳定 thread_id、同 session 下同首任务的多个子线程无法可靠区分。原生窗口识别依赖实测元数据与摘要前缀，未来客户端更改语义需要重测。宿主完成通知是尽力交付，丢失时后续历史会取大对账，信号失效也会转网关；没有稳定窗口标识的旧客户端历史明显缩短时保留v0.5重置兼容。已交接后客户端坚持继续旧会话，仍可能撞上上游限制。摘要超出模型窗口或预算会走失败交接；自动摘要质量不等于逐项人工验收。

## 致谢与许可

早期思路来自 [dsh-handoff-session](https://github.com/BlueOcean3214/dsh-handoff-session)（BlueOcean3214，MIT），钩子合同参考 [Magpie](https://github.com/yetone/magpie) 与 [magpie-deja](https://github.com/vshulcz/deja-vu)。v0.6 的成功响应用量信号、原生请求排除与摘要窗口切分思路参考 [magpie-session-turn-limit](https://github.com/xiangyu5230/magpie-session-turn-limit)，固定 revision `99b646d5e1e5ff97c77707517e36c209d54c9507`，代码独立编写。保留原 MIT 许可和 THIRD_PARTY_NOTICES。
