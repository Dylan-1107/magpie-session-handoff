# 验收截图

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
