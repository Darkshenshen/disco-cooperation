# Codex Teammode

Codex 原生会话侧栏中的多 Agent 协作视图与可校验的协作协议。版本 **1.4.0**。

采用《极乐迪斯科》设定集启发的肖像档案卡布局，视觉素材来自 [Disco Elysium UI Skill](https://github.com/Darkshenshen/disco-elysium-ui-skill)。

## 独立 Codex Swarm skill

现在也提供可单独安装的 [`codex-swarm`](skills/codex-swarm/SKILL.md)：复制整个 `skills/codex-swarm` 文件夹到 `~/.codex/skills/codex-swarm`，让 Codex 重新发现技能后，使用 `$codex-swarm` 发起任务。只需要 Node.js 24+ 和宿主提供的 Codex 原生多 agent 工具；无需安装 Teammode、插件、面板或 npm 依赖。

它以公开 Swarm 的协作方式为参考：主 agent 协调，成员按明确边界工作、直接中文交流，交付由其他成员独立验收。技能负责指导调用工具，自带状态脚本校验派工、依赖、文件交付和验收，所有历史写在指定工作目录的 `.codex-swarm`，按当前主会话隔离。详细命令随技能一起分发。

已完成且空闲满 1 小时，或可靠宿主指标达到 80% 时，下次派工采用新身份与干净上下文；这是本项目策略。退役为逻辑调度限制，脚本不会后台计时、调用模型、关闭宿主 agent 或自动归档原生聊天。旧 Teammode 入口仍可独立使用，两者不共享注册表或历史。

### 独立 Codex Swarm UI 1.0.0

现有 Disco 面板也可独立运行：保留大肖像、三行预览与展开全文、低占位团队事件、同会话历史和原生子聊天详情。新面板直接读取 `.codex-swarm`，使用独立 `codex_swarm_*` 工具，不需要 Teammode 技能、注册表或插件。

```powershell
npm.cmd ci --ignore-scripts --no-fund --no-audit
npm.cmd run build:swarm-ui
node --test tests/codex-swarm-ui-package.test.mjs
./scripts/install-swarm-ui.ps1 -Install -SkipBuild
```

独立包位于 `dist/swarm-marketplace`；其中安装脚本可从搬移后的目录运行，已有同名技能会先备份。宿主加载新插件后，`$codex-swarm` 在初始化当前团队时调用 `codex_swarm_open` 打开面板。详见[面板接口与行为](skills/codex-swarm/references/panel.md)。本会话记录为已登记通信；详情使用经校验的宿主聊天链接，宿主决定最终显示内容。

## 1.4.0 更新

- 在既有 Teammode 入口增加 Swarm 模式：公共中文任务说明、直接成员讨论、任务依赖与写入范围校验、独立验收和返工。交付及验收绑定文件内容摘要，详见[协议与恢复](docs/swarm-protocol.md)。
- 派工凭据桥接已有生命周期检查，先真实 native 成功再确认；公共帖子与 UI 镜像只是记录，`send_message` 不唤醒空闲成员，协调者检查后使用 `followup_task`。
- 安装包包含协议 CLI 和可逆技能集成资源；升级保留初始备份，恢复也保护用户修改。仅增强一个已有 Teammode 入口，不安装竞争技能。
- 按宿主实际并发额度安排成员；4 个总槽位时建议主会话 + 2 worker + 1 verifier。没有后台 daemon、自动 native close 或无任务 monitor。可靠上下文不可得时记 unknown，不估算 80%。

## 1.3.4 历史更新

- 「查看详情」与成员卡进入对应成员的原生子对话；通过官方 App Server 元数据接口验证当前父会话与成员路径，再用宿主 `openLink` 打开真实聊天链接。不会猜测 ID 或读取聊天正文。
- 「本会话记录」保留为次级入口。支持失败重试、加载防重复、切换会话后丢弃旧请求；归档状态明确标为「记录已归档」。
- 新增派工前生命周期规则与可逆技能集成：完成并交接后空闲满 1 小时，下次派工换用新身份；可靠宿主用量达到 80% 时也可换代，未知用量不估算。旧记录保留在本会话，新代理用 `fork_turns: none` 接棒。
- 退役是 Teammode 调度约束，不代表宿主关闭代理或释放上下文；没有后台定时器，也不会无任务创建空代理。见[生命周期与派工检查](docs/agent-lifecycle.md)。

## 1.3.2 历史更新

- 采用 Disco UI **1.0.3** 的连续积墨对话栏、磨损边框和真实场景：浅色街景、深色海岸，原始SVG及内嵌截图保持完整，离线可用。长列表背景按宽度缩放并纵向重复。
- 对话肖像宽屏 **64px**、窄栏 **52px**，保留原始比例。长消息默认 **3行**，点击肖像、正文或「展开全文／收起」原位切换；刷新保留展开状态，切换会话范围时清空。
- 消息「查看详情」及成员卡展示该成员在当前对话中的已记录往来与进度，包含完整原文、发件人、收件人、时间、记录类型及职责资料。主协调者同样可查看，生命周期提示仍保留原始记录入口。
- 成员记录按精确ID筛选，保留同一会话旧团队的独立命名空间；不读取其他聊天。头像继续按需加载，不把整套原画嵌入初始HTML。

**1.3.2 历史限制已在 1.3.4 补齐：** 已验证通过公开 App Server 查询 native agentPath 对应的真实子聊天 ID。新入口需本机 Codex 支持祖先过滤与元数据索引查询；不支持时明确报错并保留本会话记录。宿主控制最终导航和可见历史内容。

## 既有能力

- 历史按 Codex 会话独立保存。新会话不显示其他会话的团队；同一会话重新生成团队时保留本会话记录。
- 移除跨会话团队切换下拉框；打开面板必须提供明确的会话、工作目录和团队标识。
- 成员之间的任务下发与回复默认使用中文，历史原文保持不变。
- 生命周期事件改为低对比度的单行提示，点击可展开原始详情，成员对话为主要内容。
- 关系图使用错列肖像档案卡，窄栏切换单列；保留定向消息、键盘筛选和时间线回放。
- 缩小标题、字号和间距，提高信息密度；保留深浅主题与减少动态效果支持。

## 构建与测试

需要 Node.js 24+、npm 和支持插件的 Codex。无需模型 API Key。

```powershell
npm.cmd ci --ignore-scripts --no-fund --no-audit
npm.cmd run build
npm.cmd test
```

构建生成 `dist/teammode.html`、`dist/server.mjs` 和可安装的 `dist/marketplace`。

## 安装与接入

```powershell
./scripts/install.ps1 -Install -SkipBuild
node scripts/event.mjs register --workspace 'C:/absolute/workspace'
node scripts/integrate-skill.mjs apply --skill-root 'C:/Users/you/.codex/skills/teammode'
```

需另行安装基础 Teammode skill；本项目提供面板、状态 CLI 与其 Swarm 模式。集成器将模式写入原技能 references，保留唯一入口。安装后刷新插件或重启 Codex。保留安装目录供后续本地市场更新与 CLI 使用；复制安装包到另一机器后重新 apply，路径由当地安装位置解析。备份恢复见[安装说明](docs/install.md)。

主协调者通过 `teammode_open` 传入 `{conversationId, workspace, teamId}`。`conversationId` 来自主会话的 `CODEX_THREAD_ID`，不能使用子成员标识或其他会话的身份。每次创建或恢复团队都应先通过 `event.mjs bind --input ABS_JSON` 持久绑定，JSON 使用相同三个字段。缺少会话范围时不返回历史。已绑定团队完成后归档并保留记录。

详见 [安装说明](docs/install.md)、[事件集成](docs/event-integration.md) 和 [视觉规范](docs/disco-theme.md)。

## 素材与验证

技能原画与场景截图版权归原权利人，游戏素材不适用原创UI皮肤的MIT许可。来源和 SHA-256 保存在 [肖像素材清单](assets/disco/skills/manifest.json) 与 [场景素材清单](assets/disco/backgrounds/manifest.json)，并保留 [来源许可](assets/disco/SOURCE_LICENSE.md) 和 [第三方说明](assets/disco/THIRD_PARTY.md)。

1.3.2 在2026-12-04最终背景与焦点修正后重新构建成功，完整 **74项测试通过、0失败**，覆盖成员记录、三行展开与刷新状态、素材完整性、协议、会话隔离、历史保留、图布局与回放、中文引导和事件显示。涉及已安装 Teammode skill 的测试依赖本机技能，可通过 `TEAMMODE_SKILL_ROOT` 指定。浏览器QA已检查360/720/1100宽度、深浅主题与详情交互；浏览器预览、构建或安装成功不代替当前版本的原生显示验证。旧版验收记录保留于 [历史验收记录](docs/swarm-acceptance.md)。

仓库不包含本机团队目录、聊天记录、工作目录注册表、依赖缓存或构建缓存。
