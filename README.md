# magpie-session-handoff

给 [Magpie](https://github.com/yetone/magpie) 网关的会话交接插件：全程盯着每个经过网关的 Agent 对话，数它的轮数、请求数和上下文占用；赶在上游的会话上限（例如某些中转站的单会话 100 轮）撞上之前，把一段 `<session-pressure>` 提醒塞进当前这一轮，让模型自己在下一个能落盘的检查点写好交接文档、宣布交接，再由人或调度方开新会话接上。

[English summary below](#english-summary)

## 为什么放在网关层

同类工具原本长在单个客户端里（见 [致谢](#致谢)）：只有那个客户端的会话受益。把"盯压力"这件事搬到网关后，凡是走这个网关的客户端——DSH、Codex、Claude Code、ZCode——全都被覆盖，包括用户自己手开的对话，不用每个客户端各装一份。

网关只负责数数和递话。开新会话这一步仍归客户端/调度方：模型写好交接文档并宣布路径之后，用户开个新会话把文档递过去即可；由调度系统托管的会话则由调度方读到文档后在原工作区续开新会话。

## 它怎么工作

1. **数数**：插件的 `onRequest` / `onResponse` 钩子按对话追踪三个指标——用户轮数（turns）、请求数（steps，含工具往返）、上下文占用（最近一次回复报告的输入 token ÷ 当前模型窗口）。
2. **分档**：每个指标各有 watch / soft / urgent 三档阈值，对话等级取三者最差：`low → watch → recommended → urgent`。上下文阈值是**比例**（默认 0.40 / 0.60 / 0.85），按当前模型自己的窗口算，50 万窗口和 100 万窗口的模型各按各的尺寸被提醒，换模型自动跟着换。
3. **递话**：等级不为 low 时，把 `<session-pressure>` 块追加到当前用户轮的末尾（按 chat / responses / anthropic / gemini 四种协议各自的形状）。客户端每次都会重发自己的干净历史，所以 watch 以上每一轮请求都会重新附上带最新数字的块；历史里已经带着块时不重复塞。
   - `watch`：一句状态提示；
   - `recommended`：提示规划收尾，别再开新的大块工作；
   - `urgent`：明确指令——在下一个能落盘的检查点收尾、提交 WIP、按固定六节（目标 / 已完成 / 剩余 / 关键上下文 / 已定的决策 / 下一步）把交接文档写进 `<cwd>/.magpie/handoffs/`，然后宣布文档路径并停下。
4. **不伤请求**：全部逻辑兜底捕获，任何异常都让请求原样通过；没有工具的零碎调用（起标题、探活）不计数；不在名单里的模型一个字都不塞。
5. **页面**：随插件装一个本地页面服务（默认 `127.0.0.1:3491`），在 Magpie 侧边栏的插件分组里打开「会话交接」。五个视图：总览、会话、汇总、文档、设置。页面读写 `state.json` / `events.jsonl` / `samples.jsonl` 和各工作目录下的 `.magpie/handoffs/*.md`；动作按钮走同一个插件宿主的强制提醒 / 忽略 / 已接手命令。

## 页面

- **总览**：大数字（活跃会话、今日提醒、今日交接）、客户端 → 本机 Magpie → 四个压力等级的流线图、等级分布、压力最高的会话、最近一次交接。
- **会话**：按压力降序，一行一个会话（客户端、模型、目录、标题、轮数、请求数、上下文进度条、等级、最后活动、状态），行内动作：立即提醒 / 忽略 / 标记已接手。详情有按各自「立即交接」阈值归一的三条压力曲线、提醒记录和该目录最新交接文档全文。
- **汇总**：本机置顶，其余机器从 S3 / R2 桶的 `summaries/` 前缀读取，只读。
- **文档**：本机全部交接文档的列表与 Markdown 全文，可搜索。
- **设置**：从网关 `/v1/models` 目录点选监测范围（整家供应商或单个模型）、阈值步进器、语言、总开关、汇总传输。设置在 Magpie 里走插件官方 options；独立打开时写 `ui-options.json`。

页面用 Magpie 本体的设计变量与控件形状（主题跟随 `--magpie-*`，深色浅色各一套），不引入前端框架。

## 安装

```bash
magpie plugin add Dylan-1107/magpie-session-handoff
```

或在 `plugins.json` 里加一条本地路径（指向本仓库目录），重启网关生效。

## 配置

选项写在 `plugins.json` 该插件的 `options` 里，默认值见 `package.json` 的 `magpie.options`。主要项：

| 选项 | 默认 | 说明 |
|---|---|---|
| `models` | `["gpt-6.1-sol", "gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-astra"]` | 只盯这些模型；条目以 `*` 结尾表示前缀匹配。名单外零影响 |
| `stepsWatch/Soft/Urgent` | 60 / 80 / 92 | 请求数三档。按 ~100 的会话上限留了交接余量 |
| `turnsWatch/Soft/Urgent` | 30 / 50 / 70 | 用户轮数三档 |
| `contextWatch/Soft/Urgent` | 0.40 / 0.60 / 0.85 | 上下文占用比例三档 |
| `modelWindows` | 见 `package.json` | 各模型的上下文窗口；没登记的模型不算上下文档 |
| `handoffDir` | `.magpie/handoffs` | 交接文档目录（相对会话工作目录） |
| `language` | `zh` | 提醒文字语言，`zh` 或 `en` |
| `statePath` | `~/.config/magpie/plugin-work/session-handoff/state.json` | 计数状态落盘位置（网关重启不丢数） |
| `debugLog` | 空 | 设了路径就把每次注入记一行 JSONL |
| `port` | `3491` | 页面服务端口（只绑 127.0.0.1）；改端口后重启插件 |
| `summaryEndpoint` / `summaryBucket` / `summaryAccessKey` / `summarySecretKey` | 空 | 三台机器交换 `summaries/` 摘要用的 S3 / R2 配置。默认全空，密钥不会被页面回显；代码与仓库里没有任何真实凭据 |
| `publishMinutes` | `0` | 自动发布间隔（分钟）；0 为手动 |

`events.jsonl`、`samples.jsonl` 与 `ui-options.json` 和 `state.json` 放在同一目录。`state.json` 每行在原有计数外多记 `title`（首条用户消息摘要，≤80 字）、`agent`、`modelId`、`level`、`ratio`、`status`（`active` / `muted` / `handled`）与 `force`。

## 测试

```bash
node test.mjs              # 钩子与命令的合成对话测试
node tools/smoke-service.mjs   # 页面服务逐个接口冒烟（临时目录 + 假 S3 / 模型目录）
```

本机验收页面时可以完全不动共享 Magpie：

```bash
node tools/fixture.mjs         # 生成 .fixture 夹具（54 个会话、6 份交接文档）
node tools/serve-fixture.mjs   # 在 3493 起页面服务，4390 假模型目录，4391 假 S3
# 浏览器打开 http://127.0.0.1:3493/?theme=dark 或 ?theme=light
node tools/simulate-traffic.mjs  # 用真实钩子把一条会话刷过 watch 档，观察页面实时变化
node tools/bridge-harness.mjs 3493 4399  # 用沙箱 iframe 模拟 Magpie 宿主，验 bridge/主题/官方 options 与 CORS
```

`tools/` 与 `.fixture/` 只服务于本机验收；`.fixture/` 不进仓库。

## 致谢

- 本插件的**思路与压力模型**移植自 [dsh-handoff-session](https://github.com/BlueOcean3214/dsh-handoff-session)（作者 BlueOcean3214，MIT）——它在 DeepSeek Harness 里做同样的事：压力分档、模型在检查点自写交接文档、新会话接续、子智能体迁移。本插件把"盯压力"从客户端搬到了网关，并按网关的请求尺度重定了 steps 阈值。
- 钩子语义（轮次开启/结束判定、按协议追加内容、状态键）参考了 Magpie 插件生态的既有实现，包括本机在用的网关通知插件与 [@vshulcz/magpie-deja](https://github.com/vshulcz/deja-vu) 的注入方式。
- 宿主：[Magpie](https://github.com/yetone/magpie) 网关的插件钩子（`onRequest` / `onResponse`）。

## English summary

A pressure-aware session-handoff plugin for the [Magpie](https://github.com/yetone/magpie) gateway. It counts turns, steps (requests) and context usage for every agent conversation routed through the gateway, grades the pressure (`low / watch / recommended / urgent` — context graded as a ratio of the current model's own window), and appends a `<session-pressure>` block to the current user turn so the model writes a structured handoff document at its next durable checkpoint, before the upstream per-session cap (e.g. ~100 requests on some relays) kills the session. Because the watching lives in the gateway, every client — DSH, Codex, Claude Code, ZCode, including hand-driven chats — is covered. Models not on the watch list pass through untouched, and any internal failure leaves the request unchanged. Concept and pressure model ported from [dsh-handoff-session](https://github.com/BlueOcean3214/dsh-handoff-session) (MIT), which implements the same idea inside DeepSeek Harness.

## License

MIT
