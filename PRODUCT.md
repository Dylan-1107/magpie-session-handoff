# Product

<!-- impeccable:product-schema 1 -->

## Platform

web，嵌入 Magpie 页面插件。

## Stack

用户任务单指定原生 HTML/CSS/JS、无构建、无外部资源；本地服务使用零依赖 ESM，兼容 Node 与 Bun。

## Users

通过 Magpie 使用多个 Agent 的用户，需要及时接手长会话、阅读交接文档、查看多机器压力。

## Product Purpose

从现有网关钩子的真实 state、events、samples 和交接文档展示会话压力，并提供即时提醒、忽略、接手和阈值设置。

## Capabilities and Constraints

固定五视图：总览、会话、汇总、文档、设置。远程机器只读。任何钩子异常不得阻断网关请求。名单外模型和无工具请求零影响。凭据不进入页面或日志；R2 摘要仅写 summaries/。

## Brand Commitments

任务单指定中文、干净克制、Linear 式层级、列表有主次，深浅色自动跟随 Magpie；不放标语和说明性废话。

## Evidence on Hand

原始钩子与测试、本机 state.json、本机 page-agent-office 和 page-fingerprint 实现及 integration.md。无预制 UI 截图，后续生成真实浏览器验收截图。
