# Changelog

## 0.1.4 — 2026-12-15

- 适配 DSH 0.3.0-rc.2：`engines.dsh` 改为 `>=0.3.0-rc.2 <0.4.0-0`（不再承诺 0.2.x），`engines.node` 对齐为 `^24.22.3 || >=26.13.1`，`@deepseek-ai/schemastery` 升至 `^3.20.0`。
- 系统提示词消费按 0.3.0 的章节增量语义改写：`system/message` 的 `source.sections` 按 `contentIndex`/`noticeIndex` 折叠 active/retired/reset，再与本次装配的 section 摘要比较，替代旧的整条消息全文哈希；装配输出带 0.3 的 `order` 并透传 `complete`/`replacement`/`retire`。
- `ctx.tools.get(name, scope)` 的旧可见性读取改为步骤的 `toolStep.declarations`（无步骤时用 `ctx.tools.getAll(scope)` 兜底）；无根注册表时按不可见处理。
- 边界：未在 DSH 0.3.0 的完整实例中实际加载；仅在隔离安装的 npm 0.3.0-rc.2 组件包上做进程内契约测试。新增 0.3 源码形状的纯函数回归测试。

## 0.1.3 — 2026-11-12

- 声明口径统一：`engines.dsh` 收紧为 `>=0.2.1-rc.2 <0.3.0-0`（原 `>=0.2.0-rc.2`），与两代在用宿主（0.2.1-rc.2 / 0.2.2-rc.1）的实际验证范围一致；上限仍为 `<0.3.0-0`，不对 0.3 作承诺。
- peer 说明：本插件不 import 任何 `@deepseek-ai/dsh-*` 包，宿主能力全部经 `ctx`（`systemPrompt` / `agentPresets` / `tools` / `slots` / `connection` / `locale` / `logger`）注入，故不新增 peerDependencies；版本门禁由 `engines.dsh` 单独决定。
- 行为零变化：本版不含代码改动；0.1.2 的路由修复（`0a8868b`）随本 tag 一并发布。已在 DSH 0.2.2-rc.1 实测加载（`fiberPhase=active`）。

## 0.1.2 — 2026-10-28

- 修复模型层按“Agent 创建时的应用默认模型”而不是会话实际路由匹配：`assemblyFacts` 改为读取 `system-prompt/assemble` waterfall 之后的 `provider`/`model` 变量（会话模型选择已在该 waterfall 内覆写），仅在装配未声明路由时回退 `agent.options`。修掉 `gpt-6.1-sol` 会话命中弱模型段、`deepseek-v4.1-flash` 会话命中 sol 段的镜像错配。详见 `docs/decisions/DSR-008`。

## 0.1.1 — 2026-10-22

- 修复 live 根会话未显式写入 `delegationDepth` 时 `role: main` 条件不命中：按宿主 `delegationDepthOf()` 的 0 语义判定主 Agent，使 `sol-main-delegation` 等主 Agent 模型层恢复插入。

## 0.1.0 — 2026-10-18

- 将版本线从 0.2.0 重置为 0.1.0；旧 0.2.0 开发线未发布、无 tag、无外部版本消费者，按 `knowledge/v0.2.1-rc.2/05-插件工程约定.md` 的版本重置规则冻结为历史。
- 添加原创的 `icon.svg`，通过 `./icon` 导出，供 Plugins 页展示。
- 既有：声明式系统提示词分层、显式模板导入、模型层按声明路由激活、主统筹限定弱模型、PowerShell 工具条件与模板默认锚定。

## 0.2.0 — Unreleased development line (frozen)

- 2026-10-17 开发线；未发布、无 tag、无外部版本消费者，已被 0.1.0 版本线重置取代，仅作历史。
