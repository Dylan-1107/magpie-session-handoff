# 使用与实现草图

2026-12-04 17:39 +08:00。依据已批准任务单直接确定，用户明确要求中途不再征询。

## 未来用法

使用者在 Magpie 插件菜单打开「会话交接」，在总览看今日提醒、交接和压力；会话按压力排序，点一行看曲线、提醒与全文，也可立即提醒、忽略、恢复或标记接手。汇总显示本机和 R2 已发布机器，远程只读。文档集中阅读本机交接。设置保存到插件工作目录，即时生效。

独立运行（Node 与 Bun 通用）：

```powershell
node service.mjs
```

插件宿主通过 package.json 的 `main: service.mjs` 调用默认导出的 `server(_, options)`；钩子入口仍为 `session-handoff.hooks.mjs`。

```js
const service = await startService({ servicePort: 0 });
// service.port 为实际监听端口；service.close() 关闭服务及定时器。
```

API 以随机 bearer 保护，页面从服务注入的启动数据获得令牌；令牌不放 URL、不记录日志。JSON 返回使用明确的 `sessions`、`handoffs`、`events`、`samples`、`machines` 数组字段。

## 两版方案取舍

| 方案 | 形态 | 取舍 |
|---|---|---|
| A（采用） | 独立零依赖服务 + 宿主 boot + 原生五视图 | 直接遵循 fingerprint 合同，支持令牌代理、文件读写和跨机摘要；不需要构建 |
| B | office 式 hook 生成静态 live.js | 只读快照简单，但写设置、读全文、commands 和 R2 都还需另建服务，增加重复路径 |

## 核心接口

- `storage.mjs`: `workDir(options)`, `effectiveOptions(options)`, `readJSON(path, fallback)`, `atomicJSON(path, value)`, `updateCommands(options, update)`。共享磁盘协议，overrides 按 mtime/size 缓存，失败回退无覆盖。
- `service.mjs`: `startService(options) -> {port, close, sample, publish}`；默认导出 Magpie server 插件。固定静态文件白名单；文档扫描和读取都以已知 cwd/handoffDir 的 realpath 为边界。
- `summary.mjs`: `publishSummary(credPath, summary)`, `fetchSummaries(credPath)`；Node crypto 实现 S3 SigV4，写键固定在 summaries/，不复用信件通道。
- 钩子保留 `onRequest(body, ctx)` / `onResponse(reply, ctx)`；新增 title/agent、events、磁盘 commands、配置覆盖；所有异常继续 fail-open。
- 页面 boot 负责首次握手和导航；`page/app.html`、`app.js`、`style.css` 为服务页面；自带轻量桥接使用 Magpie 的 hello/theme/options 消息合同。

## 视觉与验收

沿用 Magpie 宿主主题与原生字体，横向五项导航，不重复增加侧栏或宿主标题。浅色以明亮底色和细边界分层；深色使用明确前景色。数字使用等宽数字；等级点和压力条有文字对应；全文按纯文本安全呈现。窄屏列表在自身容器横向滚动，详情改为上下排列。

验收覆盖五视图×深浅色、详情曲线和全文、设置保存及 commands、真实工作目录下合成会话跨 watch 档并对照 state/events。测试和临时材料全在当前工作区 `verification/`，不触达真实模型付费调用。
