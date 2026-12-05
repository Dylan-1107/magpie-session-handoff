# magpie-session-handoff

Magpie 网关会话续命与交接插件，v0.5.0。只数当前请求携带历史中的 **assistant 回复条数**：默认到 85 条，网关调用摘要模型，将旧历史替换成「摘要＋最近 6 条回复及完整工具结果」，继续原会话。压缩重试仍失败，或累计压缩 3 次后又达到 85 条，插件自动写六节交接文档。

请求数、用户轮数、上下文占用均为只读数据，永不触发任何动作。上下文压缩由客户端自己负责。本插件不再注入 `<session-pressure>`，也不要求会话里的模型自行写交接文档。

## 使用

按原方式从 Codex、Claude Code、ZCode 等客户端请求四个受监测模型即可：`gpt-6.1-sol`、`gpt-6.2-sol`、`gpt-6.2-astra`、`gpt-6.1-astra`。供应商前缀不限，但任何配置都不能扩大到这四个之外。

- 每个请求重新读取自身历史；同一历史重试不会增加回复数。子线程有独立 thread_id 时完全分开；只有宿主 subagent 标志时按首任务指纹区分。
- 压缩仅在下一次请求送上游之前生效，完整回复不会在中途被改写。客户端仍重发旧历史时，插件验证前缀 SHA-256 后复用摘要，不重复压缩。客户端自行压缩或编辑历史时，旧投影失效；累计压缩次数保留。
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

验收 v0.5 分支时，用本地路径指向本工作树；正式 master 合并和版本 tag 由维护者验收后操作。需要支持异步 Bun gateway hooks 及最长 30 秒 `gatewayTimeoutMs` 的 Magpie；本次本机门禁使用 Magpie 0.1.5721。

升级后删除旧的 steps / turns / context 九个档位字段，设置页保存也会清掉它们。旧 `force`、`muted`、`handled` 不再驱动动作；旧状态行第一次收到请求后重新读数。建议在设置页保存一次，确保宿主 options 的 `gatewayTimeoutMs=30000` 生效。

## 设置

| 选项 | 默认值 | 用途 |
|---|---|---|
| `enabled` | `true` | 总监测开关 |
| `models` | 上述四个 bare model | 可缩小监测范围；不能扩大四模型范围 |
| `replyThreshold` | `85` | 回复阈值，整数 2–99 |
| `autoCompact` | `true` | 自动压缩开关 |
| `maxCompactions` | `3` | 单会话成功压缩次数上限 |
| `keepRecent` | `6` | 至少保留的近期 assistant 回复条数；完整工具链可能多保留几条 |
| `compactModel` | `auto/deepseek-v4.1-flash-1017` | 摘要模型，可改成本机已配置的便宜模型；摘要调用会用该模型额度 |
| `compactTimeoutMs` | `12000` | 每次摘要最长 12 秒，固定最多尝试 2 次 |
| `gatewayTimeoutMs` | `30000` | 宿主异步 hook 预算，给两次调用和落盘留余量 |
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
- 会话：回复数/阈值、累计压缩、只读请求数；立即交接、永不交接、恢复监测；单一回复曲线和事件原文。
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

真实计数门禁和真实摘要脚本会消耗模型额度，重跑前需获得允许。第 0 步证据与所有验收输出见 [verification/README.md](verification/README.md)，交付范围及未验边界见 [DELIVERY-v0.5.md](DELIVERY-v0.5.md)。

## 已知边界

无历史的 `previous_response_id`、加密/不透明服务端历史无法从本次请求数出旧回复。Responses 的 reasoning 和工具结果不加数；assistant message 一条算一条；连续无 role 的 function/custom tool calls 按一组隐式 assistant 回复处理。工具分组已做合成回归，未对每种供应商组合逐一实测。

没有稳定 thread_id、同 session 下同首任务的多个子线程无法可靠区分；不会用服务端累计器猜回复数。异步 hook 只能改请求，不能拒绝或替客户端开新会话；标记已交接后，客户端若坚持继续旧会话，仍可能撞上上游限制。摘要超出模型窗口或预算会走失败交接；自动摘要的质量不等于逐项人工验收。

## 致谢与许可

早期思路来自 [dsh-handoff-session](https://github.com/BlueOcean3214/dsh-handoff-session)（BlueOcean3214，MIT），钩子协议读取参考 [Magpie](https://github.com/yetone/magpie) 与 [magpie-deja](https://github.com/vshulcz/deja-vu)。v0.5 按历史 assistant 回复数重做压缩与插件落盘。保留原 MIT 许可和 THIRD_PARTY_NOTICES。
