# magpie-session-handoff

给 [Magpie](https://github.com/yetone/magpie) 网关的会话交接插件：全程盯着每个经过网关的 Agent 对话，数它的轮数、请求数和上下文占用；赶在上游的会话上限（例如某些中转站的单会话 100 轮）撞上之前，把一段 `<session-pressure>` 提醒塞进当前这一轮，让模型自己在下一个能落盘的检查点写好交接文档、宣布交接，再由人或调度方开新会话接上。

v0.3.0 新增「插件 → 会话交接」页面：总览、会话、汇总、文档、设置五个视图。页面使用 Magpie 官方主题与设置桥接，列表滚动续拉；会话详情显示压力曲线、提醒历史和交接文档。服务只监听 loopback，支持 `magpie web` 的官方令牌代理。

[English summary below](#english-summary)

## 为什么放在网关层

同类工具原本长在单个客户端里（见 [致谢](#致谢)）：只有那个客户端的会话受益。把"盯压力"这件事搬到网关后，凡是走这个网关的客户端——DSH、Codex、Claude Code、ZCode——全都被覆盖，包括用户自己手开的对话，不用每个客户端各装一份。

网关只负责数数和递话。开新会话这一步仍归客户端/调度方：模型写好交接文档并宣布路径之后，用户开个新会话把文档递过去即可；由调度系统托管的会话则由调度方读到文档后在原工作区续开新会话。

## 它怎么工作

1. **数数**：插件的 `onRequest` / `onResponse` 钩子按对话追踪三个指标——用户轮数（turns）、请求数（steps，含工具往返）、上下文占用（最近一次回复报告的输入 token ÷ 当前模型窗口）。
2. **分档**：每个指标各有 watch / soft / urgent 三档阈值，对话等级取三者最差：`low → watch → recommended → urgent`。上下文阈值是**比例**（默认 0.40 / 0.60 / 0.85），按当前模型自己的窗口算，50 万窗口和 100 万窗口的模型各按各的尺寸被提醒，换模型自动跟着换。
3. **递话**：等级不为 low 时，每次请求都把最新的 `<session-pressure>` 块追加到当前用户轮的末尾（按 chat / responses / anthropic / gemini 四种协议各自的形状）。客户端通常重发自己保存的干净历史，因此每次都要重新递话；历史里已有块时不重复塞。
   - `watch`：一句状态提示；
   - `recommended`：提示规划收尾，别再开新的大块工作；
   - `urgent`：明确指令——在下一个能落盘的检查点收尾、提交 WIP、按固定六节（目标 / 已完成 / 剩余 / 关键上下文 / 已定的决策 / 下一步）把交接文档写进 `<cwd>/.magpie/handoffs/`，然后宣布文档路径并停下。
4. **不伤请求**：全部逻辑兜底捕获，任何异常都让请求原样通过；没有工具的零碎调用（起标题、探活）不计数；不在名单里的模型一个字都不塞。

## 安装

```bash
magpie plugin add Dylan-1107/magpie-session-handoff
```

或在 `plugins.json` 里加一条本地路径（指向本仓库目录），重启网关生效。

开发时也可运行 `magpie plugin add ./`。服务默认端口 `3496`，可在本插件的官方 options 中设置 `port`，或通过环境变量 `MAGPIE_HANDOFF_PORT` 覆盖。端口必须与宿主的 `page.service` 配置保持一致。

进入设置后，直接从本机 `/v1/models` 目录选择供应商或模型，窗口自动带入。监测开关、阈值和提醒语言均可点选；点击保存统一使用 `magpie.options.set`。立即提醒会在下一次带工具的受监测请求中追加一次 urgent；忽略与标记接手停止计数及提醒，可恢复监测。

汇总传输默认全空。填入自己的 endpoint、桶名和密钥后，服务使用 S3 SigV4 每分钟向 `summaries/` 写一个计数摘要；远程只读，摘要不含标题、目录、文档或密钥。机器名称直接取系统主机名。密钥输入框不回显，留空保留，清空传输配置按钮可停用。Magpie 的同步会按其自身设置携带远程安装项与 options，并递归过滤秘密字段；本地路径安装不随官方同步传到其他机器，plugin-work 数据也不在该合同内。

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

## 测试

```bash
npm test
npm run verify:service
npm run preview
```

钩子覆盖四种协议、计数升级、原请求不变、标题与客户端、force 一次消费、mute/handled 零计数、采样和异常旁路。服务验收起真实 HTTP listener，验证鉴权、Origin、游标、全文、动作、摘要签名和前缀。所有夹具写入本项目 `verification/runtime/`，不访问付费模型或真实 R2。

预览使用独立夹具：`http://127.0.0.1:3497` 为页面服务，`http://127.0.0.1:3498` 为验收宿主。后者用原样官方 bridge 验证握手、主题与 options 存取，只将设置写入夹具目录，并阻断真实 R2 请求。它不是已安装的 Magpie，不会修改共享实例。直接打开 3497 时设置只读；正式使用仍由 Magpie 官方 options 保存。

真实浏览器验收可运行 `node scripts/verify-browser.mjs <Orca页面ID> matrix` 或 `flows`，只接受上述独立页面；截图保存在 `verification/`。`scripts/stop-preview.ps1` 只停止本项目夹具记录所对应的进程。官方集成出处见 `THIRD_PARTY_NOTICES.md`。

## 致谢

- 本插件的**思路与压力模型**移植自 [dsh-handoff-session](https://github.com/BlueOcean3214/dsh-handoff-session)（作者 BlueOcean3214，MIT）——它在 DeepSeek Harness 里做同样的事：压力分档、模型在检查点自写交接文档、新会话接续、子智能体迁移。本插件把"盯压力"从客户端搬到了网关，并按网关的请求尺度重定了 steps 阈值。
- 钩子语义（轮次开启/结束判定、按协议追加内容、状态键）参考了 Magpie 插件生态的既有实现，包括本机在用的网关通知插件与 [@vshulcz/magpie-deja](https://github.com/vshulcz/deja-vu) 的注入方式。
- 宿主：[Magpie](https://github.com/yetone/magpie) 网关的插件钩子（`onRequest` / `onResponse`）。

## English summary

A pressure-aware session-handoff plugin for the [Magpie](https://github.com/yetone/magpie) gateway. It counts turns, steps (requests) and context usage for every agent conversation routed through the gateway, grades the pressure (`low / watch / recommended / urgent` — context graded as a ratio of the current model's own window), and appends a `<session-pressure>` block to the current user turn so the model writes a structured handoff document at its next durable checkpoint, before the upstream per-session cap (e.g. ~100 requests on some relays) kills the session. Because the watching lives in the gateway, every client — DSH, Codex, Claude Code, ZCode, including hand-driven chats — is covered. Models not on the watch list pass through untouched, and any internal failure leaves the request unchanged. Concept and pressure model ported from [dsh-handoff-session](https://github.com/BlueOcean3214/dsh-handoff-session) (MIT), which implements the same idea inside DeepSeek Harness.

## License

MIT
