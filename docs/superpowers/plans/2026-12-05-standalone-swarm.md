# 独立 Codex Swarm skill 实施计划

用户纠正：要自己的 skill，脱离 Teammode；保留此前确认的协作行为，改为可独立安装的技能。此更正直接授权实施，不重复设计审批。

## 设计

在 skills/codex-swarm 中交付独立 SKILL.md、必要 references、agents/openai.yaml 和 Node 内置模块脚本。直接使用当前 Codex collaboration 工具；不读取 Teammode 技能、注册表、插件、MCP、UI 或仓库外运行代码。保留会话隔离、中文通信、任务依赖、独立验收、真实投递确认以及一小时／可靠80%的逻辑换代。可复用本仓库原创已验证算法，必须复制为本技能自己拥有的模块，不能以相对导入暗依赖父项目。

状态只写已指定 workspace 下 .codex-swarm，按 conversationId 绑定；不用全局工作区注册表。状态目录不得混入旧 .omo 数据。入口示例 $codex-swarm。旧 Teammode 不删除、不覆盖，新入口不自动启动其面板。

## 实施分工

1. A：skills/codex-swarm/scripts/**。统一 CLI scripts/swarm.mjs COMMAND --input ABS_JSON；自主 init、add-member、bind-agent，任务与 lifecycle 命令也由此入口调用。尽早与B固定字段。session内部帮助模块提供已验证的会话范围；现有算法在自身目录内保留。未知原生结果不重发，不宣称后台调度/nativeclose。
2. B：skills/codex-swarm/SKILL.md、references/**、agents/openai.yaml 及 tests/codex-swarm-standalone.test.mjs。以新用户空目录为场景，先证明旧模式缺独立bootstrap，再写新技能；创建不需要Teammode的中文启动流程和所有可执行命令。测试复制整个技能到独立临时目录，独立初始化、成员登记、任务依赖、验收、换代、会话隔离；测试不能导入父仓库运行模块。
3. 主协调者：独立审查、全量回归、安装到 ~/.codex/skills/codex-swarm 并校验无外部运行依赖，给出可复制安装包与准确使用说明。本轮仓库保存独立源，沿用用户此前授权的测试后GitHub同步，不修改旧插件发布版本。

## 验收

- 不安装 Teammode、不提供其任何路径仍可运行所有命令；只要求Codex原生协作工具和Node。
- 会话A不能读取或修改B的数据，独立本地状态无global registry。
- task依赖／唯一派工／独立验收／旧版本失效，成员中文公开交流，未知原生结果保持待核实。
- 已完成空闲满一小时或可靠80%才换代；运行中和未知派工不退役，缺失指标unknown。
- 新技能可独立发现和调用；现有145项回归保持通过；打包仅包含本技能自身文件。
