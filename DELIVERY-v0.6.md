# magpie-session-handoff v0.6.0 交付

2026-12-06T01:05:42.777+08:00（北京时间）。基线 master 1cd5c9e3d2dba86f6af8e5bc031791a97b111a67；施工分支 Dylan-1107/handoff-v06。产品与验收已完成；最终提交、远端一致性及完工信以交卷回复和 verification/.runtime/ 的收尾回执为准。不合 master，不打 tag。

## 第0步门禁

全部用已安装真实客户端、隔离合成会话，经本机 127.0.0.1:3425；未伪造身份或 User-Agent，未读取用户凭据。参考仓库只借鉴成功响应信号、原生请求排除与摘要边界思路，代码独立编写。参考固定 revision 99b646d5e1e5ff97c77707517e36c209d54c9507，公开来源与源码哈希见 verification/preflight-v06/reference.json。

| 客户端 | 有没有原生压缩 | 成功响应信号结论 | 默认策略 |
|---|---|---|---|
| Codex CLI 0.174.0 / Responses | 实测自动压缩成功 | **信号可用**。只改 response.completed.response.usage.total_tokens=1e9；下次普通采样前 auto/pre_turn 原生压缩；window 0→1，保留记忆标记 | 原生优先 |
| ZCode CLI 4.0.0-51 / runtime 0.18.0 / Anthropic | 实测自动压缩 completed | **信号可用**。独立证明只改最终成功 message_delta.usage.input_tokens=1e9；下次普通采样前 auto/pre_request，继续回答保留标记 | 原生优先，仅实测CLI/协议 |
| DSH 0.2.2-rc.5 / Chat | 原生摘要请求真实出现并成功 | **未查明**。1e9 引发 SDK overflow，随后摘要但会话最终错误；900000 后两次采样成功却未提前压缩。短历史/默认保留区限制判定，不能扩大成所有DSH信号无效 | 网关摘要兜底 |
| Claude Code | 未实测；本机Code CLI未定位 | **未查明**。只定位到Claude桌面版，不能冒充CLI；保护目录和cache排除范围如实留档 | 网关摘要兜底 |

两家有真实可用证据，满足施工门禁；没有把“未查明”写成“信号不可用”。ZCode桌面版4.1.2未测试，不继承CLI结论。详细结论 verification/GATE-v0.6.md / gate-v06-results.json；原始请求、上下游响应、客户端stdout/stderr、北京时间与SHA-256在以下目录：

- verification/gate-native-codex-2026-12-06T00-27-32.906+08-00/（3次）。
- verification/gate-native-zcode-2026-12-06T00-34-33.252+08-00/（短历史 skipped，2次，保留失败证据）。
- verification/gate-native-zcode-2026-12-06T00-36-45.295+08-00/（双事件成功，4次）。
- verification/gate-native-zcode-2026-12-06T00-40-46.108+08-00/（最终单字段成功，4次，产品采用）。
- verification/gate-native-dsh-2026-12-06T00-38-34.668+08-00/、gate-native-dsh-2026-12-06T00-40-46.102+08-00/（各2次）。
- verification/preflight-v06/claude-locator.json、client-gate-research.md、client-research-sources.json（定位范围、客户端源码和离线研究）。

## 产品行为与设计

先写 DESIGN-v0.6.md 的将来用法、两方案比较和函数草图，再实现。宿主Bun的onResponse只能观察已经下发的回复，不能改下游；因此保留Bun hooks管理状态/摘要/交接，新增纯JS middleware修改已验证的成功完成事件。请求临时标记由middleware消费并剥离，不发给供应商。package.json注册两个入口，发布包共23文件。

| 条件 | 动作 | 失败与次数上限 |
|---|---|---|
| Codex Responses / ZCode CLI Anthropic，默认原生优先 | 普通成功响应打对应信号；原生摘要请求不计数/不发信号；新窗口或摘要边界重算 | 连续2个已交付信号没有新窗口，或等待120秒，在下一次请求转网关；成功压缩达上限后再次触发则交接 |
| 未查明组合，或全局/单家选择网关 | 沿用v0.5摘要前缀投影和近期完整工具配对 | 摘要最多2次重试；失败或压不回双阈值则六节交接；永不交接时继续保留监测 |
| 输出项副阈值 | reasoning、消息和工具调用逐项；独立于主阈值，任一到点触发 | 默认null跟随85；正数独立；0关闭。工具结果不算输出项 |
| 每次普通请求 | attempts与本次有效窗口历史回复数取大，再预留一次尝试 | 失败、重试、交接落盘失败都保留尝试；旧epoch回调不加新窗口数；同请求回调幂等 |

状态根文件仅版本，counters/SHA256.json仅版本与数字；资料、投影和原始快照分别在records/与sessions/，供原有UI和交接使用，不传R2。原子替换＋跨进程文件锁；死进程陈旧锁可回收，活PID不按时间抢锁。v0.5数组与16位快照兼容迁移。samples最近5000，events最近2000；单条64KiB、单文件8MiB，截断与并发追加均有回归。

保留：主阈值85、四个模型、中文设置、五视图、立即/永不交接、压缩次数上限、摘要失败重试、六节文档与原始历史、R2汇总传输、北京时间事件。summary.mjs/main.mjs/turn.mjs/history.mjs/handoff.mjs与基线相同；原有未跟踪package-lock.json原字节保留、不提交。

## 真宿主产品验收

2026-12-06 00:57:43—00:58:32 +08:00，真实Magpie0.1.5721，真实Codex CLI0.174.0。临时插件实例加载逐文件哈希相同的产品hooks与middleware，只用一个薄适配器限定真实thread和记录回调，防止低阈值试验影响其他会话。透明记录器不注入、不修改任何响应，网关下发字节与客户端接收字节一致。

2次普通请求 → 成功响应用量信号 → 原生compaction/auto/pre_turn → window0→1 → 新窗口普通采样回答 V06-PRODUCT-MEMORY。产品累计压缩1，attempts重置到1，生命周期普通尝试3；原生摘要请求没有占尝试。该次共4个真实调用。测试插件已通过原CLI移除；用户既有v0.5安装未替换，持久安装v0.6由维护者验收后安排。

证据：verification/gate-native-product-codex-2026-12-06T00-57-43.928+08-00/，含请求/上下游响应、客户端输出、hooks.trace.jsonl、计数和状态、安装/移除回执、源码哈希。独立复验12份请求/响应、6份客户端输出哈希通过；verification/verify-product-native-v06.mjs不调用模型。全任务真实调用共21/已批准32，账本verification/model-call-budget.json。

实测插件的8个产品源码原件另按原字节保存在该目录的product-source/，逐份SHA-256对应result.json.sourceHashes，Git不转换证据换行。复验器先核对原件字节哈希，再将当前源码与原件仅统一CRLF→LF后逐字比较；这样换平台检出不会因行尾产生假失败，也不放宽其他源码差异。原始请求、响应、输出和原哈希未改写。

收尾时对产品和验证脚本执行Git格式检查；原始SSE、日志、3份含CRLF的预检原件不按代码格式重写，另核对工作区与暂存区的原始SHA-256。最终读数见verification/final-check-v06.json。

## 回归与页面验收

npm test：原22场景一个未删；旧的“同历史重试不累计”根据本次明确新要求改成“失败与重试持久累计”。新增16组原生/副阈值回归和7组持久化/锁回归，共45组通过。包括四个真实子进程80次计数及80条日志不丢失、死锁回收竞争、活锁不抢、异常释放、迁移与日志有界。服务原4组全保留通过，R2/S3读写在本机替身验证。

独立审查复现三个计数问题，已修复并用同一脚本7例复验；结果verification/review-core-v06-results.json。另外修正压缩上限跨阈值误信号、失败消耗信号次数、旧回调覆盖新快照。

页面实际运行：3轮连续保存（gateway/custom120/四家覆盖→native-first/off0→follow null并恢复85/3/自动），两会话开关、真实六节落盘、五视图、17张浅/深色900×540和窄屏390×540截图，console为空。另补2张合成原生等待/正常/回退与输出项状态截图；主要截图已亲眼检查，无横向溢出或控件遮挡。证据verification/ui-acceptance-v06.json、ui-native-status-v06.json、screenshots/v06-*。

Impeccable静态检测仍报12项：旧骨架小字号、占位符对比度、状态点与流线动画。未改配置隐藏检测；本次保留五视图范围内未重设计这些旧样式，原文verification/impeccable-v06.json。

### npm test 原文

```text
> magpie-session-handoff@0.6.0 test
> node test.mjs && node verification/test-native-v06.mjs && node verification/test-state-v06.mjs

PASS 01 chat 历史回复计数，含工具循环
PASS 02 responses 历史回复计数，含工具循环
PASS 03 anthropic 历史回复计数，含工具循环
PASS 04 Responses 文本块、并行工具调用、reasoning 与工具输出不重复计数
PASS 05 84 不动作、85 压缩；steps/turns/context 永不触发
PASS 06 同一历史失败重试持久累计；onResponse 不重复增加回复尝试
PASS 07 chat 85 条触发真实 hook 压缩，保留近期工具配对及系统要求
PASS 08 responses 85 条触发真实 hook 压缩，保留近期工具配对及系统要求
PASS 09 anthropic 85 条触发真实 hook 压缩，保留近期工具配对及系统要求
PASS 10 同会话并发请求只压缩一次
PASS 11 累计压缩三次后再次达到 85，自动六节交接落盘
PASS 12 压缩调用重试两次失败后立即交接，无需会话模型写文档
PASS 13 一次摘要失败后重试成功，压缩次数只加一
PASS 14 空摘要重试失败会交接；宿主取消不提交压缩结果
PASS 15 重启进程后摘要投影、压缩次数和永不交接开关仍生效
PASS 16 永不交接：超过三次仍压缩，失败也不自动交接，手动仍可交接
PASS 17 关闭自动压缩只停压缩，不新增交接触发条件；次数上限仍有效
PASS 18 子线程按自身历史独立计数和压缩次数
PASS 19 客户端自行压缩或编辑历史后不误套旧摘要
PASS 20 只监测指定四个模型，缺失 cwd 不谎报已交接
PASS 21 立即交接 HTTP 后端入口真实生成文件；永不交接入口有效
PASS 22 UI 与落盘事件只由回复数分档，压缩前后与北京时间可追溯
all tests passed (22 checks)
证据目录：D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\.runtime\test-ocvzQN
PASS 01 四家按客户端与协议选择：Codex/ZCode原生，Claude/DSH兜底
PASS 02 副阈值独立、默认跟随、0关闭；输出项不等于回复数
PASS 03 完成响应跨主阈值只改total_tokens，正文与计费用量不变
PASS 04 Anthropic仅成功最终message_delta的input_tokens可发信号
PASS 05 错误、不完整响应和失败采样不打信号、不消耗信号重试
PASS 06 持久计数与本次历史取大，失败重试继续占尝试
PASS 07 原生压缩请求不计数、不发信号、不覆盖普通快照
PASS 08 原生新窗口重算一次，重复提交与迟到回调不重复压缩
PASS 09 摘要前缀切窗口，不把摘要前旧回复重复计入
PASS 10 两次有效信号仍无新窗口，第三次转网关摘要
PASS 11 等待超时转网关；上限后不在完成响应偷发信号
PASS 12 网关副触发会真正压低输出项；不可安全压回时自动交接
PASS 13 同请求回调幂等，同窗口旧回调不覆盖最新请求快照
PASS 14 计数文件只有版本与数字，文件名SHA256，根文件不夹历史
PASS 15 历史输出项对账不会回退；交接落盘失败仍持久计入尝试
PASS 16 稳定原生窗口内仅修订前缀，不清空持久尝试或伪造压缩完成
native v0.6 tests passed (16 groups)
PASS 默认计数与64位哈希文件名，counter只有版本和数字
PASS 旧数组可读，迁移补缺不覆盖新计数/资料，旧16位快照原字节复制
PASS 四个真实子进程并发修改同会话，80次尝试无丢失
PASS 死PID陈旧锁和回收者遗留守卫锁均可回收，竞争后计数正确
PASS 活PID的旧锁不能按时间抢占，释放后等待者才进入
PASS 异常释放自己的锁；token被替换时绝不删除别人的锁
PASS 四进程并发日志无丢失，旧日志裁剪，超长条目有界
全部通过 7 项；真实模型调用 0 次；结束 2026-12-06T00:57:47.377+08:00
```

### npm run test:service 原文

```text
> magpie-session-handoff@0.6.0 test:service
> node tools/smoke-service.mjs

PASS 服务：版本、分页、回复状态、详情、文档路径边界、目录、密钥不回显
[mock-s3] put summaries/smoke-pc.json
PASS R2：读取远程摘要、连接检查、发布 summaries/ 对象（本机 S3 替身）
PASS 动作与设置：永不交接/取消/真实交接落盘/恢复/拒绝旧动作/删除旧字段
PASS 页面安全：CSP、跨站拒绝、Magpie 沙箱 null Origin 的 GET/预检/POST
service smoke passed (4 groups)
证据目录：D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\.runtime\service-My9soS
```

### 实际页面交互原文

```text
PASS UI 连续保存 gateway-custom: {"replyThreshold":86,"maxCompactions":4,"autoCompact":false,"compressionStrategy":"gateway","outputItemThreshold":120,"clientStrategies":{"codex":"gateway","claude":"gateway","zcode":"gateway","dsh":"gateway"}}
PASS UI v06-settings-custom-light 900×540 无页面横向溢出 · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\screenshots\v06-settings-custom-light.png
PASS UI 连续保存 native-first-off: {"replyThreshold":86,"maxCompactions":4,"autoCompact":false,"compressionStrategy":"native-first","outputItemThreshold":0,"clientStrategies":{"codex":"auto","claude":"auto","zcode":"auto","dsh":"auto"}}
PASS UI v06-settings-off-light 900×540 无页面横向溢出 · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\screenshots\v06-settings-off-light.png
PASS UI 连续保存 native-first-follow: {"replyThreshold":85,"maxCompactions":3,"autoCompact":true,"compressionStrategy":"native-first","outputItemThreshold":null,"clientStrategies":{"codex":"auto","claude":"auto","zcode":"auto","dsh":"auto"}}
PASS UI v06-settings-light 900×540 无页面横向溢出 · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\screenshots\v06-settings-light.png
PASS UI v06-settings-clients-light 900×540 无页面横向溢出 · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\screenshots\v06-settings-clients-light.png
PASS UI v06-overview-light 900×540 无页面横向溢出 · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\screenshots\v06-overview-light.png
PASS UI v06-never-handoff-light 900×540 无页面横向溢出 · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\screenshots\v06-never-handoff-light.png
PASS UI v06-handedoff-light 900×540 无页面横向溢出 · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\screenshots\v06-handedoff-light.png
PASS UI v06-never-filter-light 900×540 无页面横向溢出 · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\screenshots\v06-never-filter-light.png
PASS UI v06-summary-light 900×540 无页面横向溢出 · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\screenshots\v06-summary-light.png
PASS UI v06-docs-light 900×540 无页面横向溢出 · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\screenshots\v06-docs-light.png
PASS UI v06-doc-read-light 900×540 无页面横向溢出 · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\screenshots\v06-doc-read-light.png
PASS UI v06-settings-dark 900×540 无页面横向溢出 · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\screenshots\v06-settings-dark.png
PASS UI v06-settings-clients-dark 900×540 无页面横向溢出 · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\screenshots\v06-settings-clients-dark.png
PASS UI v06-sessions-dark 900×540 无页面横向溢出 · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\screenshots\v06-sessions-dark.png
PASS UI v06-sessions-narrow 390×540 无页面横向溢出 · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\screenshots\v06-sessions-narrow.png
PASS UI v06-settings-narrow 390×540 无页面横向溢出 · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\screenshots\v06-settings-narrow.png
PASS UI v06-settings-clients-narrow 390×540 无页面横向溢出 · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\screenshots\v06-settings-clients-narrow.png
UI v06 acceptance passed: three consecutive settings saves, both session switches, real handoff file, five views, light/dark/narrow · D:\muse\Orca\magpie-session-handoff\handoff-v06\verification\ui-acceptance-v06.json
PASS 独立夹具已加入3种明确标记为合成的v0.6策略状态
PASS UI v06-native-status-dark 原生状态与输出项可见，无横向溢出
PASS UI v06-native-status-narrow 原生状态与输出项可见，无横向溢出
```

## 已知边界

- Claude Code、DSH信号未查明；只能声明网关兜底，不能替未测客户端背书。ZCode桌面版未测，其他未来版本需重测；宿主目前只给客户端名，无法可靠按版本自动阻断。
- 原生识别依赖实测元数据和摘要前缀，若客户端更改协议语义，需要更新门禁；没有稳定窗口ID的旧客户端历史实际缩短时保留v0.5兼容重置。
- 完成通知为宿主尽力交付，重启或容量限制可能丢失；失败请求预留已先持久化，后续完整历史再取大对账。没有历史的previous_response_id或加密历史仍无法恢复未观察到的旧回复；同标识同首任务子线程无法可靠区分。
- 网关摘要依赖本机已配置模型的额度和12秒单次预算。v0.6本轮真实验收只验证原生产品链路；网关摘要真实模型85→6的v0.5原证据仍保留，当前回归用HTTP替身覆盖网关路径。压缩后计数仍不低于阈值会交接，不声称必能续命。
- 标记已交接不会替客户端开新会话；客户端坚持旧会话仍可能遇到上游限制。六节摘要的事实需接手者核对，不视为人工验收。
- 本轮产品R2汇总只跑S3替身，summary.mjs原样保留；给王姐的R2完工信另按LETTER.md真实发送，以收尾回执为准。没有合并master、没有创建tag。
