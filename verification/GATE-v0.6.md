# v0.6 真实门禁

2026-12-06 00:44 +08:00（北京时间）。所有模型请求都由已安装的真实客户端发出，隔离会话与配置，透明记录器仅转发到 127.0.0.1:3425；没有读用户凭据、构造身份或 User-Agent。最多 32 次真实调用的授权继续有效，使用量见 model-call-budget.json。

| 客户端 | 原生压缩 | 成功响应用量信号结论 | v0.6 策略 |
| --- | --- | --- | --- |
| Codex CLI 0.174.0 / Responses | 已实测成功 | **信号可用**：只改 response.completed.response.usage.total_tokens；下一次普通采样前自动 pre_turn compaction，新 window 0→1，保留标记继续成功 | 原生优先 |
| ZCode CLI 4.0.0-51 / runtime 0.18.0 / Anthropic | 已实测成功 | **信号可用**：单独只改成功 message_delta.usage.input_tokens，下一次普通采样前自动 pre_request 压缩 completed，继续返回 V06-ZCODE-MEMORY | 原生优先，仅此协议；桌面版 4.1.2 未实测 |
| DSH 0.2.2-rc.5 / Chat Completions | 原生摘要请求真实出现，客户端源码也有明确实现 | **未查明**：prompt_tokens=1e9 触发 SDK 溢出，随后原生摘要成功但会话最终报错；改为 900000 后两次采样均成功，却未提前压缩。默认保留区与短合成历史限制了判定 | 网关摘要兜底；不能推广为 DSH 所有会话的信号都不可用 |
| Claude Code | 本机 Code CLI 未定位到，原生压缩未实测 | **未查明**：扫描只定位到 Claude 桌面版，不能冒充 CLI 或擅自安装替代；受保护目录和 cache 排除范围见定位证据 | 网关摘要兜底 |

独立复验：`node verification/verify-native-gates.mjs`。它重读所有试验的 request/upstream/downstream 哈希，并针对 Codex 核验同 thread 自动压缩与窗口推进，针对 ZCode 核验只改最终单个 input_tokens、原生压缩 completed 与后续标记正确。机器可读结论在 gate-v06-results.json。

证据目录：

- Codex：gate-native-codex-2026-12-06T00-27-32.906+08-00/（3 次）。
- ZCode 短历史：gate-native-zcode-2026-12-06T00-34-33.252+08-00/（2 次，skipped，未冒充成功）。
- ZCode 双事件信号：gate-native-zcode-2026-12-06T00-36-45.295+08-00/（4 次）。
- ZCode 最终单字段信号：gate-native-zcode-2026-12-06T00-40-46.108+08-00/（4 次，产品采用的信号）。
- DSH 两种幅度：gate-native-dsh-2026-12-06T00-38-34.668+08-00/ 与 gate-native-dsh-2026-12-06T00-40-46.102+08-00/（各 2 次）。
- Claude 定位与 DSH 源码/离线研究：preflight-v06/client-gate-research.md、claude-locator.json、client-research-sources.json。

至少 Codex 与 ZCode 已有真实可用证据，符合进入产品施工条件。尚须用产品 hooks+middleware 在真实网关再完成一次信号→原生压缩→继续，独立注入器不能代替产品验收。
