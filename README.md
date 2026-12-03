# Codex Teammode

Codex 原生会话侧栏中的多 Agent 协作视图。版本 **1.3.0**。

采用《极乐迪斯科》设定集启发的肖像档案卡布局，视觉素材来自 [Disco Elysium UI Skill](https://github.com/Darkshenshen/disco-elysium-ui-skill)。

## 本次更新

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

需另行安装 Teammode skill；本项目提供面板和事件桥接，不替代 Agent 调度器。安装后刷新插件或重启 Codex。保留安装目录供后续本地市场更新使用。

主协调者通过 `teammode_open` 传入 `{conversationId, workspace, teamId}`。`conversationId` 来自主会话的 `CODEX_THREAD_ID`，不能使用子成员标识或其他会话的身份。每次创建或恢复团队都应先通过 `event.mjs bind --input ABS_JSON` 持久绑定，JSON 使用相同三个字段。缺少会话范围时不返回历史。已绑定团队完成后归档并保留记录。

详见 [安装说明](docs/install.md)、[事件集成](docs/event-integration.md) 和 [视觉规范](docs/disco-theme.md)。

## 素材与验证

技能原画版权归原权利人。来源和 SHA-256 保存在 [素材清单](assets/disco/skills/manifest.json)，并保留 [来源许可](assets/disco/SOURCE_LICENSE.md) 和 [第三方说明](assets/disco/THIRD_PARTY.md)。

1.3.0 在开发环境通过 60 项测试，覆盖协议、会话隔离、历史保留、图布局与回放、中文引导和事件显示。涉及已安装 Teammode skill 的测试依赖本机技能，可通过 `TEAMMODE_SKILL_ROOT` 指定。原生宿主中已验证加载新版；浏览器预览不代替原生显示验证。旧版验收记录保留于 [历史验收记录](docs/swarm-acceptance.md)。

仓库不包含本机团队目录、聊天记录、工作目录注册表、依赖缓存或构建缓存。
