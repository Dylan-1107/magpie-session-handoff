# 第三方来源

`page/bridge.js` 来自 Magpie 官方 `internal/gui/pagebridge.js`，固定提交 `ff3a1002d65367315d7963fbcc1ed512d24d618c`，保持原文件。MIT 许可原文随包保存在 `page/MAGPIE-LICENSE`。官方仓库为 `yetone/magpie`。

页面的主题变量、基础字号、列表、分段控件与弹出菜单形态按该提交的 `internal/gui/assets/app.css`、`internal/gui/assets/plugins/redact/redact.css` 与本机真实渲染实现。未使用第三方设计模板。

集成合同参照本机 `@magpie-community/page-agent-office` 和 `@magpie-community/page-fingerprint` 的官方 bridge、boot 与 `integration.md`，业务代码为本插件独立实现。

原有钩子的压力模型来源与许可沿用 README 的致谢。
