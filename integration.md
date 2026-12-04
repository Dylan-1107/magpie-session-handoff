# Magpie 集成合同（v0.3.0）

本包同时声明 `magpie.hooks`、原生 `magpie.page` 与 `main: service.mjs`。默认导出的 `{id, server}` 在插件宿主启动本地服务，钩子继续使用独立 `onRequest/onResponse` 模块。默认端口 3491，`page.service.option` 为 `servicePort`，无依赖、无构建。

## 启动与权限

`page/index.html` 先载入宿主 `_magpie/bridge.js`，等待 `hello` 和 `options.get` 完成，再导航到 `magpie.service`。未提供代理时只允许本机 loopback 回退。服务页再次握手，接收宿主实时 `theme` 消息；资源与 API 全用相对路径，适配 Magpie web 的令牌代理前缀。

服务仅绑定 127.0.0.1。Host 限制本机端口，Origin 只接受本机页面及 sandbox 的 `null`。API 必须带服务生成的随机 bearer，启动页面以 nonce 脚本注入令牌，不写 URL 或日志。CSP 在每个资源指令中同时写入本机 origin 与经过验证的 `uiOrigin`，避免不透明 sandbox 下仅 `'self'` 导致空白。页面不访问父窗口 DOM，不加载宿主私有脚本。

同版本同配置的多个 Magpie 宿主可以共用服务；用插件工作目录中随机 `service.key` 的 HMAC 配置摘要比对，不能接管其他应用或不同配置。拥有者退出后另一个宿主按 2 秒间隔接管。

## 工作目录与 API

默认 `~/.config/magpie/plugin-work/session-handoff/`，`MAGPIE_HANDOFF_WORKDIR` 可用于隔离测试；已有 `statePath` 自定义路径继续兼容。

| 路径 | 返回 / 写入 |
|---|---|
| GET /api/overview | 今日数字、四档分布、最近交接、压力最高 3 会话、机器名 |
| GET /api/sessions | `{sessions, fetchedAt}`，行带 handoffs |
| GET /api/session?key= | `{session, events, samples}` |
| GET /api/handoffs | `{handoffs}` |
| GET /api/handoff?path= | 文档元数据与 content；只读已扫描的 handoff-*.md，realpath 校验拒绝越界链接 |
| GET /api/settings | `{options, overrides, summary}`，从不返回凭据内容 |
| POST /api/settings | 校验后原子写 overrides.json；同名键覆盖宿主 options |
| POST /api/command | `{key,action}`；force/mute/unmute/handled，原子写 commands.json |
| GET /api/summary-all | `{machines,fetchedAt,localOnly,summaryEnabled}`；本机优先，5 分钟过期 |

今日按 Asia/Shanghai 日期计；活跃定义为近 30 分钟有活动且未忽略/接手。等级分布统计 state 全部会话；交接文档以 mtime 晚于 createdAt 关联，重叠会话共享同文档时总览按真实路径去重。

每 30 秒记录 `samples.jsonl` 并清掉超过 7 天的点。每次实际注入追加 `events.jsonl`。commands 行保留最新命令与时间，force 注入成功后保留行并加 consumedAt。mute/handled 不计数不注入；unmute 恢复监测。

## 汇总

`summaryCredPath` 指向现成 R2 JSON，服务仅读 endpoint/bucket/access_key_id/secret_access_key 结构。每 60 秒 SigV4 PUT `summaries/<machineName>.json`；列表只请求 summaries/ 前缀，不触达 letters/。仅发布精简会话行和数字，不发布文档全文、提醒正文、凭据或令牌。凭据缺失或格式错误关闭发布，汇总明确返回 localOnly。远端读取失败显示本机并提示错误，缓存不伪装为新数据。

## 验证

`npm test` 覆盖原有钩子、配置覆盖、commands、events、标题、四协议、真实子服务 curl 接口、鉴权/路径/CSP、SigV4 前缀隔离和清单资源。测试夹具在仓库 `verification/tmp/`。真实 Magpie 浏览器验收记录在 `DELIVERY-ui.md`。
