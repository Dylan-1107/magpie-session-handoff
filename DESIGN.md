# 实现设计与使用说明

更新时间：2026-12-04 18:31 +08:00

## 先确定使用方式

用户从 Magpie「插件 → 会话交接」进入。总览直接显示活跃数、今日提醒与交接数，流图连通客户端、Magpie、四档压力。会话按压力排序，滚动自动续拉；点标题展开曲线、记录、交接全文。三个行内动作分别排队下一次 urgent 提醒、忽略、标记接手。汇总只允许操作本机；文档直接看全文。

设置从官方目录选供应商或模型，窗口自动带入。三档阈值、语言、总开关全为点选；R2 字段按任务单允许输入，密钥使用密码框且不回显。最后一次保存通过 `magpie.options.set` 一次提交。

## 两个方案

| 方案 | 官方服务合同 + bridge（采用） | 钩子生成静态快照文件 |
|---|---|---|
| 设置 | 官方 options.get/set | 仍需 bridge |
| 数据与操作 | 服务接口、按游标续拉、实时刷新 | 全量文件反复读取，命令需旁路 |
| 远程浏览器 | 官方 magpie.service 代理 | 只适合读快照 |
| 决定 | 与本单接口、文档全文、传输相符 | 不适合本单的数据和操作边界 |

## 核心接口草图

- `startService(options, dependencies?) -> Promise<{port, close}>`：仅 loopback；依赖注入用于离线夹具。
- `snapshot(options) -> {stats, distribution, agents, highest, latestDocument}`：同一 state.json 计算。
- `listSessions({cursor, limit, query, level}) -> {items, nextCursor, total}`：稳定压力排序、无限续拉。
- `detail(key) -> {session, samples, events, documents}`：真实采样曲线与本机文档。
- `writeCommand(key, force|mute|handled|resume)`：分离命令文件，钩子逐次消费，不覆盖计数状态。
- `catalog() -> {models, providers}`：只读 loopback `/v1/models`，无模型推理调用。
- `syncSummaries(config) -> {machines, updatedAt, state}`：S3 SigV4；PUT 仅 summaries/；远程数据白名单投影。

## 官方面与缺口

官方来源固定提交见 WORKLOG-ui.md。直接复用 `internal/gui/pagebridge.js`；主题使用官方 `--magpie-*`；boot 页面先握手，再跳服务；代理用 `magpie.service`；options 用宿主保存。P1 的 `magpie.ui` 是宿主同域内置插件用，社区 iframe 不可访问，故在 bridge 底层样式上实现等价分段、开关和弹出菜单。

宿主没有本插件 state/events/commands/documents/采样与 R2 摘要协议，因此这些归插件自己的 loopback 服务。Magpie 官方同步带插件安装项/options，不承诺 plugin-work 会话数据同步，摘要使用 summaries/。

## 独立验收边界

2026-12-04 王姐纠偏后，停止共享 Magpie 的安装、options 写入与重启。`npm run preview` 启动夹具服务和验收宿主，前者供数据与页面，后者只按官方 bridge 协议应答主题与 options，在夹具文件中保存后重启自己的服务。脚本不连接共享实例，不向真实 R2 或模型发请求。正式宿主里的最终装配验收由王姐排队进行。

## 视觉合同

Operate。使用本体系统字体、13px/1.45，标题 15/20px，52px/600 大数字，-.035em 数字字距，6px 控件圆角、12–14px 容器圆角。轻色背景 #f4f4f6、卡片 #fff；深色 #1a1a1e、#232327。默认色来自官方 #4f46e5 / #a5b4fc，嵌入时以宿主实时 token 为准。行高、色板与 `.seg`、`.list`、`.msk-*` 读数对齐本体；动效仅流图、数字更新和短视图切换，尊重减少动态效果。
