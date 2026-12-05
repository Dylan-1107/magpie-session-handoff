# v0.6 核心独立审查

北京时间 2026-12-06 00:56 +08:00。本审查只读产品代码；只在 verification/ 新建复现脚本和证据，没有调用模型、GUI、读取凭据、改产品代码或发信。

依据：DESIGN-v0.6.md、verification/preflight-v06/gateway-request-hooks.md 与 gateway-middleware.md。后两份公开宿主合同确认 Bun 的 onResponse 只能事后观察，middleware 才能改下发响应；两类 ctx.state 不共享；请求尝试失败时 hook 必须保留原请求继续。

复验命令：`node verification/review-core-v06.mjs`。

可复用脚本：review-core-v06.mjs；机器原文：review-core-v06-results.json。每次结果记录当次产品四个文件 SHA-256、北京时间和 .runtime 隔离目录。所有尝试都在真实磁盘上调用产品 hook/middleware，不使用网关或付费模型。

## 发现与修法

### P1：同窗口摘要投影失配会清除持久尝试

位置：session-handoff.hooks.mjs，`if (st.projection && !effective)` 分支（初审行108—110）。

触发：同一 thread、同一明确 window_id；已有80次 attempts、epoch1、一次成功摘要投影。客户端只把旧前缀文本修订一个字，前缀哈希就不再匹配。原生窗口并没有变化。

00:56 实测：epoch1→2、attempts80→2、compactions仍1。错误分支把 projection 哈希不匹配当作已完成压缩，清除了持久尝试；重试或客户端裁剪/修订历史可逃过主阈值。

最小修法：失配只废弃 projection 并记录诊断，保留当前 epoch 的持久 attempts/outputAttempts，再与当前原始历史取大。原生窗口变更已有独立分支负责合法重置；不能用任意文本变化冒充新窗口。

### P1：副计数取大后未保存高水位（已在施工中修复并复验）

位置：请求对账分支，初审行115—116。

00:55 实测：持久 outputAttempts1，本次历史输出项100，outputs变100但outputAttempts仍1；观察一个新输出后，下次同epoch历史只有1项，outputs降为2。这让独立副触发失效。

修法：`outputAttempts = max(outputAttempts, observedOutputs)`，再令 outputs 取该持久高水位。00:56 使用同一脚本实测已为100→101，没有下降。

### P1：交接失败时普通尝试未持久增加（已在施工中修复并复验）

位置：初审的 action处理（125行）在 attempts预留（136行）之前。

00:55 实测：attempts85、compactions3触发自动交接；会话缺少绝对cwd导致writeHandoff抛错。hook按合同放行普通请求，但两次请求后attempts仍85、lifetimeAttempts仍0。

修法：可失败的摘要/交接动作之前先预留并落盘普通尝试；成功压缩重置后，在新epoch再预留本次普通请求，生命周期尝试只加一次。00:56同一场景实测两次请求85→86→87，lifetimeAttempts0→1→2。

## 已确认通过的边界

- 原生压缩次数达到3次上限、replies84、阈值85：当前hook不发marker，完成响应不能跨阈值再偷偷打第4次信号。
- 原生阈值已到，但下游失败：attempts85→86，signalAttempts仍0，没有把未交付的信号算成尝试。
- 同epoch并发请求A、B，先收到B再收到A：快照保留请求B及response-B；requestNumber阻止迟到A覆盖。
- middleware对于HTTP500 JSON、status=failed的completed事件均不改用量。
- 双协议完成位置符合门禁：Responses只在成功completed改total_tokens；Anthropic只在终止message_delta或成功完整JSON改input_tokens。流式副项按content_block_start计数，计数本身不提前写入开始事件。

## 仍需由主施工验收覆盖

本审查不替代真实宿主验收。独立注入器的客户端门禁和产品 hooks+middleware 的实际宿主运行是两件事；后者仍须由主代理留档。Claude Code与DSH的“未查明”不能扩大成“信号不可用”，ZCode桌面版不能套用CLI的结论。

nativeWindow把明确窗口ID变化视作新窗口，若客户端未来版本改变ID语义，需要新增真实客户端门禁，不能只根据函数测试宣布该版本可用。

## 2026-12-06 00:59 +08:00 复验

主施工已修复稳定窗口前缀失配重置问题：只废弃投影并保留持久尝试；无稳定ID的旧客户端仅在历史实际缩短时保留 v0.5 兼容重置。使用同一个 review-core-v06.mjs 重跑，7例全部通过；原文、北京时间和当次代码哈希见 review-core-v06-results.json。真实产品宿主也已另行通过，见 gate-native-product-codex-2026-12-06T00-57-43.928+08-00/result.json。
