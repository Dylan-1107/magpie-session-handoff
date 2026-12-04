# v0.3.0 施工留档

时间均为北京时间（Asia/Shanghai）。工作分支：`feat/handoff-ui`，原始提交：`f93f163`。

## 2026-12-04 17:39 +08:00 — 规范与基线

- 已通读 `D:\muse\BRIEF-handoffui.md`、用户 AGENTS 指令及 `C:\Users\11829\.codex\RTK.md`。
- 已精读本机 page-agent-office 的清单、页面组织、hook 启动与 options 读取方式，以及 page-fingerprint 的清单、`integration.md`、`page/boot.js`、服务入口、Host/Origin/bearer 校验、CSP 与跨宿主共用服务方式。
- 规范结论：`page/index.html` 用宿主 `_magpie/bridge.js` 完成 hello/options 握手，导航到 `magpie.service`；无代理时仅在本机回退 loopback。服务页面重新握手并使用相对 API/资源路径；服务只监听 127.0.0.1，API 使用随机 bearer，接受本机及 sandbox 的 Origin:null。
- v0.2.0 到 watch 档后逐请求注入，保留现有计数与注入行为，不按旧 README 中的“仅新轮次”误改。
- 原有测试已亲跑通过。证据：`verification/logs/baseline-test.txt`。
- 凭据仅读取字段结构，未输出值；R2 摘要仅使用 `summaries/`，完工信使用现成工具。
- 未进行外网搜索。未修改其他插件、网关配置或主线。

后续每个可验收结果在本文件追加，最终交付汇总到 `DELIVERY-ui.md`。

## 2026-12-04 17:56 +08:00 — 实现与首轮验证

- 服务、五视图、钩子配套已实现；新增共享存储、SigV4 摘要模块、零构建页面。原有模型名单、无工具不计数、逐请求注入、异常放行保留。
- Node 完整测试已通过，Bun 1.4.5 的钩子与真实服务测试也通过。证据：`verification/logs/tests-node.txt`、`tests-bun.txt`、`tests-service-bun.txt`。
- 安全边界亲测：无 bearer 拒绝、伪造 Host 拒绝、无关 Origin 拒绝、Origin:null 可用、CSP 带代理 origin、目录穿越与文件符号链接越界拒绝。服务接口逐个 curl 验证。
- 第一轮 Host 测试因 Node fetch 未发送指定 Host 而失败，已改为 curl 原始头重验，通过；Bun 测试首次受开发启动脚本遗留环境影响占用开发端口，已修复脚本环境恢复并隔离子进程 options，再跑通过；未修改配置绕过失败。
- Orca 真浏览器已查看独立服务五个视图，深色截图 `verification/dev-*-dark.png`。发现并修复设置保存栏遮挡字段、会话状态与时间相连两处问题，待重新验收。
- 本机生产 state 原有 3 行；开发夹具和日志均在 `verification/`，未调用付费模型。

## 2026-12-04 18:04:21 +08:00 — 浏览器交互与安装前保护

- Node 全套再次通过；开发页实际跑过 9 项按钮/详情/全文/设置/远程禁用检查。证据：verification/logs/browser-interactions.json；远程分支明确为隔离夹具，未调用真实远程模型。
- 已亲看详情曲线与全文截图，修复详情状态行对齐。
- 本插件原 options 与生产 state 已备份在忽略提交的 verification/private/；其他插件条目与 settings 只记录 SHA256，待安装后核对。
- 下一步提交工作分支并安装；不擅自合 master。

- 2026-12-04 18:04:58 +08:00：首次 git commit 因仓库未配置作者身份失败，首次 push 只建立了旧基线分支；改用单次命令指定 codex-home 与 GitHub noreply 身份重提，不改全局 Git 配置。
