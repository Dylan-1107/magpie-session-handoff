# v0.5 验收证据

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
