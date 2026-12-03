# Codex Teammode Swarm

Codex 原生会话侧栏中的多 Agent 协作视图。版本 **1.2.0**。

布局参考 Antigravity Swarm，视觉样式来自 [Disco Elysium UI Skill](https://github.com/Darkshenshen/disco-elysium-ui-skill)：结构纸纹、深浅主题与 24 张原始技能头像。

## 功能

- 概览：目标、验收进度、成员工作流和头像筛选。
- 看板：按时间排列的真实消息记录、搜索、全文详情。
- 成员：职责、最近发言和基于最近记录的活跃提示。
- 关系图：蜂巢布局、定向消息、回放、成员移动和有限动效。
- 支持减少动态效果；不把登记状态冒充宿主实时调度状态。

## 构建与测试

需要 Node.js 24+、npm 和支持插件的 Codex 桌面端/CLI。项目不需要模型 API Key。

```powershell
npm.cmd ci --ignore-scripts --no-fund --no-audit
npm.cmd run build
npm.cmd test
```

构建产物：`dist/teammode.html`、`dist/server.mjs` 和可安装的 `dist/marketplace`。测试临时数据放在项目内 `.tmp/tests`，不上传到仓库。

## 安装

```powershell
./scripts/install.ps1 -Install -SkipBuild
```

插件标识为 `teammode-ui@teammode-local`。安装后刷新或重启 Codex。实际面板宽度与原生入口由宿主控制；插件会在支持时请求 fullscreen 展示。

预构建包也包含安装脚本，可解压后直接执行上述命令；保持解压目录供后续本地市场更新使用。

## 接入 Teammode

需另行安装 Teammode skill。这个项目提供面板和事件桥接，不替代 Agent 调度器。

```powershell
node scripts/event.mjs register --workspace 'C:/absolute/workspace'
node scripts/integrate-skill.mjs apply --skill-root 'C:/Users/you/.codex/skills/teammode'
```

集成脚本保留备份并支持恢复。主协调者完成团队初始化和目录登记后，通过当前会话提供的 `teammode_open` 工具请求打开面板。详见 [安装说明](docs/install.md) 与 [事件集成](docs/event-integration.md)。

## 素材与验证

技能原画版权归原权利人。来源、作者和 SHA-256 保存在 [素材清单](assets/disco/skills/manifest.json)；其授权不由仓库的私有状态或源代码许可推定。保留 [来源许可](assets/disco/SOURCE_LICENSE.md) 和 [第三方说明](assets/disco/THIRD_PARTY.md)。

50 项自动测试覆盖协议、隔离安装包、路径边界、原图、纹理对比度、回放与动效条件。浏览器预览验收不能替代 Codex 原生宿主验收，详见 [验收记录](docs/swarm-acceptance.md)。

此仓库不包含本机团队目录、聊天记录、个人工作目录注册表或依赖缓存。
