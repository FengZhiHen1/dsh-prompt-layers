# 内置提示词模板

随 `dsh-prompt-layers` 发行的十二份可选 System Prompt 模板正文，采用 9 个全局 Section + 3 个条件 Section 的 9+3 结构。**安装插件不会自动导入或启用**任何一份：正文只有被显式导入到 `$DSH_HOME/prompt-layers/` 的声明式 YAML/Markdown 后才生效，导入后由该配置（不是本目录）成为运行时权威。

装配流程与硬约束见同目录 `AGENTS.md`；模板以机器可读的 `catalog.json` 为索引，正文文件是本目录下的 `*.md`。

## 模板一览

下表按 2026-12-22 #1 集成审查的推荐相对注入顺序排列。

| 顺序 | 文件 | Section ID | 推荐作用域 | 条件 | 版本 | 批准来源 |
|---:|---|---|---|---|---|---|
| 1 | `task-control.md` | `custom:task-control` | global | 无 | 0.17 | #1 集成审查（2026-12-22）；正文 #2 |
| 2 | `state-protection.md` | `custom:state-protection` | global | 无 | 0.3 | #1 集成审查（2026-12-22）；正文 #3 |
| 3 | `credential-aware-automation.md` | `custom:credential-aware-automation` | global | 无 | 0.2 | #1 集成审查（2026-12-22）；正文 #4 |
| 4 | `evidence-and-research.md` | `custom:evidence-and-research` | global | 无 | 0.4 | #1 集成审查（2026-12-22）；正文 #5 |
| 5 | `anti-unwarranted-defense.md` | `custom:anti-unwarranted-defense` | global | 无 | 0.4 | #1 集成审查（2026-12-22）；正文 #6 |
| 6 | `workload-discipline.md` | `custom:workload-discipline` | global | 无 | 0.3 | #1 集成审查（2026-12-22）；正文 #7 |
| 7 | `engineering-quality.md` | `custom:engineering-quality` | global | 无 | 0.4 | #1 集成审查（2026-12-22）；正文 #8 |
| 8 | `engineering-execution.md` | `custom:engineering-execution` | global | 无 | 0.4 | #1 集成审查（2026-12-22）；正文 #10 |
| 9 | `technical-communication.md` | `custom:technical-communication` | global | 无 | 0.5 | #1 集成审查（2026-12-22）；正文 #9 |
| 10 | `pwsh-guidance.md` | `custom:pwsh-guidance` | global | `when.tools.powershell: true` | 0.2 | #1 集成审查（2026-12-22）；正文 #11 |
| 11 | `agent-collaboration.md` | `custom:agent-collaboration` | global | `when.agent.role: main` 且 `when.capabilities.delegation: true` | 0.3 | #1 集成审查（2026-12-22）；正文 #12 |
| 12 | `technical-communication-examples.md` | `custom:technical-communication-examples` | model | 选定精确 provider/model 的模型层声明（无 `when`） | 0.5 | #1 集成审查（2026-12-22）；正文 #9 |

条件语义：`custom:pwsh-guidance` 只在 PowerShell 工具实际可用时匹配（`when.tools.powershell: true`）；`custom:agent-collaboration` 只对具备实际委派能力的主 Agent 匹配（`when.agent.role: main` 与 `when.capabilities.delegation: true` 合取，无实际委派能力的主 Agent 及所有受托 Agent 都不注入）；`custom:technical-communication-examples` 不使用 `when`，由选定精确 provider/model 的模型层声明启用（`recommendedScope: model`）；其余 9 个全局 Section 无条件，可在不同模型与角色中使用。`when` 的各字段是合取关系，未知的能力事实不匹配。

`position` 是导入布局默认值，不是条件。`pwsh-guidance` 默认 `position: after: tool:pwsh` 且 `optional: true`：原生工具段存在时邻接，锚点不可用时回到默认槽位且不报错。`technical-communication-examples` 默认 `after: custom:technical-communication`。`agent-collaboration` 默认 `position: after: custom:workload-discipline` 且 `optional: true`：锚点存在时位于 `workload-discipline` 之后、`engineering-quality` 之前，锚点缺失时回落默认槽位且不报错。其余 9 个全局 Section 的推荐相对顺序由上表顺序的全局 `sections` 数组给出。宿主校验从该次 assembly 的实际 `tool:pwsh` 推导 PowerShell 能力，缺少该工具的 preset 不会再用伪造的 `powershell: true` 拒绝锚点。

`catalog.json` 的 `title` 与 `description` 保持原有含义（英文标题、中文说明）；`titleZh` 与 `descriptionEn` 是 Web UI 的双语显示元数据，只影响模板选择器与预览标题，不参与正文批准，也不改变 `*.md` 正文。正文始终是批准的英文原文，不随界面语言翻译。`title` 取正文 H1 原文（如 `Avoid unwarranted defense`、`PowerShell execution`、`Technical communication examples` 与 sectionId 后缀不机械同名）。

## 批准状态

- **正文**：十二份均由用户在 2026-12-22 #1 集成审查中锁定，本目录内容与锁定正文逐字一致（逐字复核通过）。文件本身无任何新增规则、无前后解释性文字。
- **已实现**：0.2.0 按 9+3 新体系实现装配契约：保留原生 Section 的元数据与顺序（`order`/`complete`/`replacement`/`retire` 透传），默认全局自定义段落在身份/persona 之后、原生运行机制之前；`when` 支持 `when.agent` / `when.tools` / `when.capabilities`（`delegation`）合取匹配；`position` 支持 `optional: true` 可选锚点；已接纳而不再生效的 custom 段显式撤销；观察采用宿主 `systemSections` 状态并核对 `request/header` 路由。`prompt-layers.schema.json` 已含这些字段。
- **仍未验证**：真实请求注入与模型行为 A/B 尚未执行；声明路由与 `request/header` 实际路由的一致性只有可用的结构证据，不能当作完整 V1 验收。`agent.model.select` 在下一次装配生效；本轮不做模型行为 A/B。
- `catalog.json` 的 `sectionId`、`version`、`recommendedScope`、`when`、`position` 是**导入元数据与推荐值**，不属于正文批准范围；`titleZh`、`descriptionEn` 是**界面显示元数据**，同样不属于正文批准范围。`id` 与 `sectionId` 按 `builtin:<slug>` / `custom:<slug>` 规则由 Section 后缀派生；`version` 是各 Section 锁定稿的版本（如 `0.17`），不是包版本。

## 旧模板退役

0.2.0 按 9+3 新体系整体换版，旧 7 份模板不再随目录发行：删除退役 `evidence-discipline.md`（`custom:evidence-discipline`，职责由 `custom:evidence-and-research` 承接）、`flash-execution-core.md`（`custom:flash-execution-core`，以 `custom:engineering-execution` 的模型层增强为首选）与 `flash-main-coordination.md`（`custom:flash-main-coordination`，由 `custom:agent-collaboration` 替代）；`anti-unwarranted-defense.md`、`credential-aware-automation.md`、`pwsh-guidance.md`、`technical-communication.md` 同名换版，旧正文与旧批准来源作废。旧配置中的旧 `custom:` ID 不再适用时，按宿主的显式撤销（retire）语义处理；本目录不修改用户已导入的配置。

## 不作为发行正文的历史材料

旧模板的 785 词 PowerShell 长版、Flash 单段早期初稿、凭证段的禁令式与早期候选等历史材料仅供对照与 A/B，不随本目录发行。旧模板的批准记录随 0.2.0 退役，不再作为发行正文来源。

## 与其他插件的关系

与 `dsh-guardrails` 及任何安全插件均无依赖：本目录的模板不要求其存在，不读取其状态，也不声称提供强制拦截。`pwsh-guidance.md` 的条件只按目标 Agent 可见的 `pwsh` 工具判定，不看是否装有其他插件；自定义 shell 后端若未暴露该工具则不匹配。
