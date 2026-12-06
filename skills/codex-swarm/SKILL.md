---
name: codex-swarm
description: Compatibility entry for explicit requests to use $codex-swarm or the former codex-swarm skill. Delegates to disco-cooperation.
---

# Codex Swarm 兼容入口

`$codex-swarm` 是 `$disco-cooperation` 的旧名称。读取相邻主技能 [disco-cooperation/SKILL.md](../disco-cooperation/SKILL.md)，按其协调者或成员流程执行；脚本和参考路径相对于主技能目录解析，不另外维护协作规则。

两入口使用同一工作区、当前主聊天 scope 和 `.codex-swarm` 状态。继续已有会话时沿用原 scope，不因入口更名新建团队或导入其他聊天。旧 `scripts/*.mjs` 仅转发到主技能实现。

若主技能缺失，先从同一发行包安装相邻的 `disco-cooperation` 目录，再继续；不要调用 Teammode 替代。新任务推荐使用 `$disco-cooperation`。
