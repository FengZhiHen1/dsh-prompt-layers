# 未完成事项

- 0.2.0 已知边界：同 `order` 的原生 tie group 内不能插显式锚点（只支持组前/组后）；batch `session/event` 的宿主 projection 折叠时序未验证（观测逐事件 digest 可能到批尾）；`when.capabilities.delegation` 的 PTC 根边界未验证。
- 0.2.0 新体系实机验证：9 个全局 + 3 个条件 Section 的新模板与 #13–#17 装配契约尚未在真实 DSH 0.3.0-rc.2 实例上做配置迁移与完整装配验证。未验证：默认槽位与原生 `order` 保留的实际序列、`when.capabilities.delegation` 的命中与工具名可配置、`position.optional` 缺失锚点回落、已接纳旧段的 retire 撤销、`request/header` 路由核对。以上以合成 fixture 与进程内契约测试为限，不代表实例已生效。
- 请求证据：`request/header` 的 provider/model 是发出前可读的路由记录，wire 请求 body 不可读、未观测；`agent.model.select` 后下一步装配、主/子不同模型、同名不同 provider、重试与压缩恢复仍缺实例级证据。
- 模型行为 A/B：本轮只做装配与请求证据，未做真实模型行为 A/B。固定任务、路由、工具与仓库状态下的任务完成率、无理由拒绝、命令错误、脚本残留、合成秘密暴露与成本，待单独评估。
- 旧配置迁移：旧 `custom:` ID（`evidence-discipline`、`research-and-verification`、`mid-turn-user-messages`、`flash-execution-core`、`irreversible-op-gate`、`flash-main-coordination`）的撤销依赖通用 retire 语义，未在真实会话中验证；模板更新不等于已导入用户配置更新。
- 界面走查：模板弹层、模型层推荐警告、PowerShell 条件标签、范围确认、保存/删除行与明暗主题等用户页面走查与 Console 证据仍未完成；`client.js` 的自动化测试不能替代用户实际页面验收。模板正文与当前模板的差异比较不记录导入版本。
- 其他：未在稳定实例上应用本轮改动；本地全局 AGENTS.md 不在本轮范围；云主机声明未实际应用，需单独授权。
