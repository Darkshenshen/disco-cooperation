# Swarm 协作协议实施计划

> **For agentic workers:** Use superpowers:subagent-driven-development to implement the assigned slice. 用户已明确要求直接实施、测试后推送，无需再次请求方案审批。

**Goal:** 在 Teammode 1.3.4 上增加 skill 与可校验的任务状态协议，贴近 Swarm 的公开协作行为。
**Architecture:** Codex 原生工具负责运行和消息；既有团队名册与会话绑定继续作为身份来源；新增 Node 状态模块负责任务依赖、派工凭据、交付版本与独立验收。所有持久化保留会话边界，不引入独立模型运行时。
**Tech Stack:** Node.js 24、ES modules、node:test、现有 Teammode skill 集成器。
**Spec:** `../specs/2026-12-05-swarm-protocol.txt`（用户已批准的研究和方案）。

## Global Constraints

- 保留会话隔离、中文成员通信、1 小时／可靠上下文 80% 的逻辑退役机制。
- 当前主会话加活跃子成员最多 4 个。新身份 fork_turns:none；不复用先前已结束的历史团队身份。
- 不把事件镜像当消息发送、不把逻辑退役当原生关闭、不伪造自动唤醒。
- 主协调者拥有整合与发布，成员不得提交、推送或修改不属于自己的文件。
- 不新增依赖；按实际原生调用结果登记，外部调用结果未知时禁止重复派工。

## Review Focus

1. 并发派工和失败恢复不能重复领取；任务凭据不按时间偷偷释放。
2. 依赖验收失效后，下游不能沿用旧成果；审批绑定交付版本与实际文件内容。
3. Windows 路径大小写、目录前缀、软链接、路径穿越与损坏状态需拒绝或准确处理。
4. 分离任务状态与成员真实运行状态；旧身份、运行中和退役成员不得错误复用。
5. 安装升级保留原备份、会话归属和旧记录；说明与实际 CLI 参数一致。

## Task A — 状态协议与 CLI

**Files:** 新增 `src/swarm-state.mjs`、`scripts/swarm.mjs`、`tests/swarm-state.test.mjs`、`docs/swarm-protocol.md`，必要的新增帮助模块及测试。
**Interface:** `createSwarmState({registryPath,now}).run(command,input)`；CLI `node scripts/swarm.mjs COMMAND --registry ABS --input ABS_JSON`。输入带 workspace/teamId/conversationId 和 actorId；沿用 createStore 的归属检查。先写清 CLI 契约并通知 B，再实施。

- [ ] 先写并运行失败测试：跨会话、重复派工、未满足依赖、自验收、陈旧交付、退休成员、消息确认与恢复。
- [ ] 实现计划创建／任务添加、只读状态、派工资格保留、原生发送确认／确定未发送取消、提交、独立验收／退回、任务阻塞与取消；命令命名由 A 确定并固化在协议文档。
- [ ] 每任务唯一负责人和明确可写范围，检查依赖与并发写入重叠；依据实际内容摘要绑定交付和验收。
- [ ] 集成生命周期 check/start/complete（明确事务恢复策略），或使用可验证凭据桥接现有脚本，不能只在提示词中声称已检查。
- [ ] 公共帖子留存、明确投递状态；不从脚本调用不存在的 native API。至少提供落盘与已投递确认协议，原生通信仍走协作工具。
- [ ] 运行定向测试，提交交接，列明真实限制。不提交 git。

## Task B — 技能、可逆安装和发布元数据

**Files:** `skills/teammode-swarm/`（作为集成器读取的模式资源，不安装第二个竞争入口）、`scripts/swarm-guidance.mjs`、`scripts/integrate-skill.mjs`、`scripts/team-language.mjs`、相关集成测试、README、package/version 元数据。
**Interface:** 消费 A 的 CLI 契约与既有 lifecycle，保留唯一现有 Teammode 技能入口。不修改 A 文件。

- [ ] 建立不加载新协议时的行为基线，记录至少一个真实缺口，再编写技能。
- [ ] 以短 SKILL.md 和必要参考文件说明任务分工、直接公开协作、独立验证、停滞恢复和宿主差异；不得简单重复已有全局规则。
- [ ] 可逆集成到现有 skill 与中文成员 bootstrap，保持完整原始备份与重新 apply 幂等；资源路径正确，跨机器安装无需开发机路径。
- [ ] 用集成测试验证新流程存在且可引用真实 CLI，恢复旧版本、用户修改保护、跨会话规则不回退。
- [ ] 版本升级 1.4.0，仅修改真实版本字段；不全局替换锁文件中的依赖版本。
- [ ] 完成 README 和安装说明，交接，不提交 git。

## Task C — 独立评审与实际验证

- [ ] 独立审查 A/B 全部改动及五类边界，向负责成员直接报告问题并复验。
- [ ] 隔离测试目录中运行真实原生成员协作：任务依赖、中文消息、一次退回再交付、真实验收与换代检查；测试数据标记，不混入真实生产历史。
- [ ] 运行 npm test、npm run build、skill 结构验证、干净 npm ci 后回归。
- [ ] 根协调者在测试通过后同步本地产品源及已安装集成，保存可逆备份；Git 提交、合并到 main、push 并核对远程 hash。

## 进度记录

- 2026-12-05：用户批准直接实施。复用干净检出，新功能分支按文件隔离；不创建新 worktree。
- A/B 实现完成；C 独立评审及其 13 条新增回归完成。当前分支与隔离干净安装环境完整测试均为 145/145，构建和技能校验通过。
- 真实原生协作演练完成：候选退回、修复复验通过、依赖放行、后续说明独立验收，两个任务 accepted；8 条确认中文消息无重复投影。
- 本机产品源和 1.4.0 插件已同步，现有技能已可逆升级，原始备份保留。Git 提交与远程同步由主协调者在验证完成后执行。
