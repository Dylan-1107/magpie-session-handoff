# DSH 隔离启动与 Claude Code 定位研究

2026-12-06 00:36 +08:00（北京时间）。只读源码研究和本机 HTTP 替身验证；没有发送真实模型请求，没有读取用户凭据或真实会话，没有修改产品，没有发信。

## DSH 隔离启动：已验

对象是已安装的 DSH `0.2.2-rc.5`，执行入口：`D:\muse\dsh-cli\node_modules\@deepseek-ai\dsh\lib\bin.js`。依赖源码根目录：`D:\muse\dsh-cli\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai`。

`DSH_HOME` 设置为本项目 `verification/.runtime/` 下的新目录即可隔离 profile 和 session。外层 `src/profile-boot.ts:68` 定义 home 补丁层；嵌套 `dsh-base/cordis.patch.yml:138` 将会话持久化根指向 `dshHomePath('sessions')`。headless 补丁第 39–46 行明确禁用 credentials、authorization 和 deepseek-account，使用本次进程环境，不能误用交互式用户凭据。

可复用离线验证：`node verification/preflight-v06/dsh-offline-probe.mjs`。该脚本只启动本进程 localhost 替身，绝不转发网关或模型；清除继承的 KEY/TOKEN/SECRET/AUTH/PASSWORD 环境变量，设置独立 DSH_HOME，使用进程内无秘密的 dummy key 满足 pi-ai OpenAI SDK。脚本没有构造 User-Agent。

2026-12-06 00:34:42 +08:00 已跑：exit 0，本机替身请求 1 次，真实模型请求 0 次。`dsh-offline/stdout.jsonl` 原样输出 `session`、`status`、`text`、`final`，最终 `OK`。真实请求的 UA 为 `deepseek-harness/0.2.2-rc.5 (+https://github.com/deepseek-ai/deepseek-harness) dsh-profile/headless`，协议是 `/v1/chat/completions`。请求、stdout、stderr 和哈希在 `dsh-offline/`。

配置结构已用 `--dump-config` 离线验证（exit 0）：`dsh-gate-isolated.patch.yml`、`dsh-isolated-config.txt`、`dsh-isolated-config.stderr.txt`。实际运行版本的完整 patch 由离线脚本生成在项目 `.runtime` 隔离目录。

核心 patch 用法如下。端口由记录器运行时赋值；dummy key 只为本机免认证记录器，不能代换或读取用户 API key。

```yaml
- id: agent-default-model
  config:
    provider: native-gate
    model: xingchiapi/gpt-6.1-sol
- id: llm-pi-ai
  config:
    providers:
      native-gate:
        api: openai-completions
        apiKeyEnv: V06_OFFLINE_GATE_KEY
        baseURL: http://127.0.0.1:记录器端口/v1
        models:
          - id: xingchiapi/gpt-6.1-sol
            contextWindow: 1050000
            maxTokens: 4096
- id: llm-deepseek
  disabled: true
- id: session-title-llm
  disabled: true
```

启动命令：`node ...\dsh\lib\bin.js headless --patch <patch路径> --json "合成任务"`。stdout 首个 `type=session` 的 `sessionId` 是精确续接 ID；`dsh-headless/src/json-stream.ts:320`。续接形式为 `headless --patch <同一patch> --json --session-id <sessionId> "继续任务"`。源码确认支持精确续接；本子任务只实跑了首轮，未实跑续接。

## DSH 原生压缩与信号：源码明确，真实门禁未验

- `dsh-compaction-basic/src/index.ts:342` 在下一次 `agent/pre-step` 测量压力，对 `measurement.totalTokens` 比较阈值。
- 关键区别：`dsh-token-meter/src/index.ts:57` 的 `usageTokens` **不读取 `usage.totalTokens`**，计算 `inputTokens + cacheReadTokens + cacheWriteTokens + outputTokens`。`usage-projection.ts:78` 中用于 UI 的压力还会排除 output；自动压缩依赖前者的 measure，不能把 UI projection 当作真实触发器。
- pi-ai 的 `dist/api/openai-completions.js:1160–1183` 把 wire `prompt_tokens` 减去缓存分量后映射 input，自行求总，不采信 wire `total_tokens`。因此 Chat 协议应试 `prompt_tokens`；只改 `total_tokens` 预期无效，但真实可用/不可用仍必须由父任务实测。
- `dsh-llm-pi-ai/src/stream.ts:23` 把 pi-ai input/output/cache 分量映射为 DSH usage。
- 原生摘要请求把最后 user 消息设为固定前缀 `You are now acting as a compaction engine for this AI coding assistant.`，并带 purpose `compaction`。来源 `dsh-compaction-basic/src/summarizer.ts:32,149,160`。
- 摘要边界是 `<compacted-summary>`，前导文本以 `This is an automatically generated checkpoint condensing an earlier span of the conversation to free up context.` 开头；来源同文件第 22、70、190 行。
- 默认 `auto=true`、thresholdRatio=0.8、headroomTokens=65536、retainRatio=0.16、额外压缩重试 1 次；来源 `types.ts:17–32` 与 `config.ts:75–100`。
- 短合成会话的重要边界：`region.ts:117–153` 按真实 surface tokens 保留最近 tail。默认 1,050,000 上下文下 tail 约 16 万 tokens；全部历史都落在 tail 内时直接返回 null，即使 signal 很高也没有可压缩区间。不能把这种现象扩大为 DSH 所有会话的信号都不可用。可以记录默认配置下该现象并列未查明，或另设 supported `compaction-basic: {retainTokens: 0}` 检验机制，但必须披露该配置偏离默认，不能伪报默认门禁通过。

源码 SHA-256 与读取时间在 `client-research-sources.json`。本子任务没有做真实信号试验，结论仍为“未查明”，不能把源码或替身当成信号可用证据。

## Claude Code 定位：未定位到可运行 CLI

已继续扫描便携目录、D 盘、用户 AppData Local/Roaming、`.local`、`.claude` 与 Program Files，只搜索 `*claude*.exe`、`claude.cmd`、`claude.ps1`、`@anthropic-ai` 下的 `cli.js` 文件名，不读取凭据或会话内容。可复验工具是 `locate-claude-readonly.ps1`，结果在 `claude-locator.json`。

找到 Microsoft Store Claude 桌面版 `C:\Program Files\WindowsApps\Claude_2.31226.1.0_x64__pzs8sxrjxfjjc\app\claude.exe` 及其 SSH 辅助程序；没有把它冒充为 Claude Code CLI，也没有启动桌面程序。还找到 Orca 和 ego 的 Claude 适配器文件，它们是启动辅助模块，不是可直接执行的 Claude Code。

结合父任务已完成的 PATH、安装列表、Orca agent 列表和两个 WSL 发行版定位，目前不能在不安装新客户端的前提下给出 Claude Code 真门禁。部分受保护目录不可读，且扫描排除了 cache，结论只是“尚未定位”；不能断言电脑没有，更不能判信号不可用。
