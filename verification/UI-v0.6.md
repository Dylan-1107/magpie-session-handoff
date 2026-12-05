# v0.6 页面改动留档

2026-12-06 00:50 +08:00（北京时间）。分支 `Dylan-1107/handoff-v06`。

已改 `page/ui.js`、`page/ui.css`、`store.mjs`：沿用原五视图与视觉；设置新增全局压缩策略、四客户端独立策略、输出项副阈值的跟随/关闭/独立三种模式。会话、详情、曲线和汇总展示输出项与策略，详情显示原生信号次数、等待或回退状态及最近错误。原生压缩完成事件计入压缩统计。页面从 `state.readSessions()` 读取新版计数与资料分离的状态，同时兼容旧状态。

已验：`node --check page/ui.js`、`node --check store.mjs`；`node verification/verify-ui-data-v06.mjs` 两组通过，覆盖配置往返、输出项排序、策略状态、原生事件统计、曲线数据与汇总不包含错误/完整路径。原文见 `ui-v06-check.txt`。

2026-12-06 00:55 +08:00：核心 hooks 就绪后运行 `npm run test:service`，原服务冒烟四组全部通过，原文见 `service-v06-ui-agent.txt`。已启动独立夹具服务 3493，健康接口确认版本 0.6.0、machine=fixture-pc，PID 31460；进程与读数见 `fixture-service-v06-process.json`、`fixture-service-v06-health.json`。

新增 `ui-acceptance-v06.mjs`，沿用 Orca 专用验收页操作，覆盖三次连续保存（gateway/custom/四家 gateway → native-first/off/四家 auto → follow null 默认恢复）、永不交接、立即交接、六节文档、五视图与浅色/深色/窄屏。新版状态使用 `readSessions()`，产物全部 v06 命名，控制台与失败上下文也落盘。语法检查通过；本子任务未操作浏览器。

尚未验：真实页面保存、二次保存、浅色/深色/窄屏截图；由主任务统一运行 `node verification/ui-acceptance-v06.mjs <专用 browserPageId>` 并亲眼检查截图。不能据本文件宣称 UI 已完成真实验收。

2026-12-06 01:02 +08:00：主任务已用专用Orca页运行完整脚本，3轮设置保存与恢复默认、两开关、六节文档与五视图全部通过。17张浅色/深色900×540及窄屏390×540截图，布局断言无横向溢出，console entries为空；已亲眼查看设置浅/深/窄屏、会话深色/交接状态、总览、汇总和文档正文。证据 ui-v06.txt、ui-acceptance-v06.json、screenshots/v06-*。静态Impeccable检测12项，原有小字号/占位符对比度/状态点及流线动画提示，未规避检测；保留既有五视图的范围内未重设计这些样式。
