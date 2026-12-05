# v0.6 验收证据

2026-12-06，北京时间。v0.6 的门禁与交付以以下证据为准，v0.5 原文继续保留。

| 证据 | 结果与复核方法 |
|---|---|
| `GATE-v0.6.md` / `gate-v06-results.json` | 四家逐项结论；Codex、ZCode CLI信号可用，DSH、Claude Code未查明兜底 |
| `gate-native-*` | 真实客户端请求、上游/下发响应、客户端stdout/stderr、北京时间与SHA-256；包括失败/skipped尝试 |
| `gate-native-product-codex-2026-12-06T00-57-43.928+08-00/` | 真Magpie装载产品hooks+middleware；透明记录器不修改响应；普通请求→原生压缩→新窗口保留记忆。测试插件已移除 |
| `test-v06.txt` | 原22场景、新专项16组、状态/锁7组全部通过 |
| `service-v06-ui-agent.txt` | 原服务冒烟4组通过；R2汇总使用本机S3替身 |
| `review-core-v06.md` / `review-core-v06-results.json` | 独立复现三个计数缺陷，修复后同法7例通过 |
| `ui-v06.txt` / `ui-acceptance-v06.json` | 设置连续3次保存，真点两个会话开关、六节文档、五视图；17张900px/390px浅深色截图，console为空 |
| `screenshots/v06-*` | 页面实际截图，主要布局已经亲眼检查 |
| `model-call-budget.json` | 用户批准32次，已使用21次，未超额 |

离线复验：`npm test`、`npm run test:service`、`node verification/verify-native-gates.mjs`、`node verification/verify-product-native-v06.mjs`。真实重跑工具必须显式 `--live-approved` 并有额度授权：`run-product-native-v06.mjs`、`probe-native-*-v06.mjs`，默认不调用模型。完整交付说明在根目录 DELIVERY-v0.6.md。

真宿主证据目录的 `product-source/` 保存8个实测产品源码原件。`source-proof-v06.mjs` 先按原始SHA-256核验，再仅统一CRLF/LF比较当前源码，支持Git换行转换后的离线复验；请求、响应、客户端输出始终按原始字节核验。

`checkout-recheck-v06.json` 记录从Git暂存区独立检出后的真宿主证据复验；`final-check-v06.json` 记录原始证据、源码、预检文件的暂存字节核对和交付检查。UI专用夹具已在验收后停止并冻结日志，回执 `fixture-service-v06-stop.json`；不影响共享网关3425。

## v0.5 验收证据

2026-12-05，北京时间。当前机制的证据均以 `v05` 或下列实测目录为准。

| 证据 | 结果与复核方法 |
|---|---|
| `gate-codex-2026-12-05T18-58-57/result.json` | 第 0 步 PASS：真实 Codex、同会话，101 条 assistant 被上游 400 / session_turn_limit_exceeded 拒绝；摘要＋2 条成功 OK。外层均 HTTP 200，错误在 SSE response.failed 内。请求、响应、客户端输出与 SHA-256 同目录 |
| `gate-2026-12-05T18-56-05/` | 先前裸脚本得到 client_not_allowed；保留原文，不作为星驰计数结论 |
| `live-compact-2026-12-05T19-23-58-160-08-00/result.json` | 真实默认摘要模型经本机 3425：85 → 6，7470ms，首次成功；调用请求/响应、原始/替换历史和事件同目录 |
| `test-v05.txt` | `npm test` 输出原文，22 项通过 |
| `service-v05.txt` | `npm run test:service` 输出原文，4 组通过，含 R2/S3 替身及沙箱接口 |
| `traffic-v05.txt` | 合成流量经真实 hook 得到 85 → 6，未调用付费模型 |
| `ui-v05.txt` / `ui-acceptance.json` | Orca 真点两个会话开关、两次保存设置、浅/深/窄屏，页面无横向溢出，console 为空 |
| `ui-doc-v05.txt` / `ui-doc-acceptance.json` | 实际打开交接文档，页面六个二级标题与固定六节一致 |
| `ui-click-handoff.md` / `.history.json` | 实点立即交接后从会话工作目录复制的真实产物；文件内原始路径保留，快照副本在本目录 |
| `impeccable-v05.json` | 旧骨架的小字号、占位符对比度和动画提示；不是无问题报告 |

12 张新截图在 `screenshots/v05-*.png`：总览、两个开关与筛选、汇总、文档列表/阅读、新设置浅/深色、会话深色及 390px 窄屏。均已实际打开检查。900px 宽采用无拼片的 Orca 桌面截图；最初 1280px 捕获有重复拼片，已废弃并覆盖，不作为证据。

可重复运行的工具：

```powershell
npm test
npm run test:service
node tools/fixture.mjs
node tools/serve-fixture.mjs
node verification/ui-acceptance.mjs <专用浏览器页ID>
node verification/ui-acceptance.mjs <专用浏览器页ID> docs-only
```

`probe-xingchi-codex.mjs` 是真实计数门禁脚本，真实重跑需额度许可及 `HANDOFF_PROBE_CODEX_JS` 指向官方 Codex CLI。只复核现有原文、不重新调用模型：

```powershell
$env:HANDOFF_PROBE_RECHECK = 'verification/gate-codex-2026-12-05T18-58-57'
node verification/probe-xingchi-codex.mjs
Remove-Item Env:HANDOFF_PROBE_RECHECK
```

`verify-live-compaction.mjs` 会调用真实摘要模型并消耗额度，不能当普通单元测试反复跑。请求快照仅为合成数据；本目录不包含真实 API Key。测试运行时文件在 `.runtime/`，不随仓库发布；原始结果和摘要调用证据已单独保留。

## 历史截图（v0.3 / v0.4）

以下是旧版本历史记录，不代表 v0.5 的触发机制、阈值设置或当前验收结果。

全部由 `node tools/fixture.mjs` + `node tools/serve-fixture.mjs` 的独立服务在 3493 端口渲染，浏览器直接打开服务页；不含共享 Magpie 的安装或配置。

| 图 | 内容 |
|---|---|
| 01-overview-light / 09-overview-dark | 总览：大数字、流线图、等级分布、压力最高、最近交接 |
| 02-sessions-light / 10-sessions-dark | 会话列表：压力降序、进度条、等级、行内动作 |
| 03-session-detail-light / 15-session-detail-dark | 会话详情：三条压力曲线、提醒记录、交接文档全文入口 |
| 04-summary-light / 11-summary-dark | 汇总：本机置顶 + 两台远程摘要，远程只读 |
| 05-docs-light / 12-docs-dark | 文档：列表 + Markdown 全文 |
| 06-settings-light / 13-settings-dark | 设置：模型目录点选、供应商整家开关 |
| 07-settings-thresholds-light | 阈值三档步进器（请求数 / 轮数 / 上下文比例） |
| 08-settings-bottom-light / 14-settings-bottom-dark | 通用、汇总传输、保存栏 |
| 16-overview-phone-light | 430px 宽的总览 |
| 17-settings-phone-light | 430px 宽的设置 |
| 18-docs-phone-light | 430px 宽的文档阅读（返回列表） |
| 19-summary-phone-light | 430px 宽的汇总 |
| 20-overview-en-light / 21-settings-en-light / 22-*-en-light | 英文界面 |
| 23-realtime-overview-light / 24-realtime-sessions-light | 用真实钩子把一条会话刷到 96 次请求后的实时变化 |
| 25-narrow-sessions-light / 26-phone-sessions-light | 760px / 430px 的会话列表 |
| 27-bridge-sandbox-dark / 28-bridge-options-sandbox-dark | 沙箱 iframe 里的 Magpie 宿主模拟：bridge 主题、官方 options、CORS |
| 29-settings-graft-light / 30-settings-graft-dark | 嫁接后设置页（当前）：监测范围 → 汇总传输成组表单 → 阈值 3×3 下拉矩阵 → 通用 |
| 31-settings-graft-empty-light | 汇总传输默认空态：Endpoint / 桶名 / Access Key 为空，显示占位示例 |

29–31 是 2026-12-05 嫁接改造后的截图。06–08、13、14、17、21 是嫁接前的 v0.3.0 截图（阈值步进器、汇总传输在页面底部），保留作当时版本的证据；供应商点选器两版一致。

夹具机器名是 `fixture-pc`，工作目录显示为 `~/work/...`；没有真实主机名、本机路径或凭据。
