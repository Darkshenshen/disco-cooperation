# Disco Cooperation

独立的 Codex 多智能体协作工具，配合《极乐迪斯科》风格的原生侧栏。项目版本 **1.0.1**。

技能指导主 agent 分工与协调，状态脚本校验任务、交付和退役，面板呈现本会话内的成员对话。**不依赖 Teammode 运行**；另提供可选 [Teammode 兼容适配](docs/teammode-compatibility.md)。本项目不是 Teammode 或游戏的官方产品。

## 独立使用

将整个 [`skills/codex-swarm`](skills/codex-swarm/SKILL.md) 目录复制到 `~/.codex/skills/codex-swarm`，重新发现技能后使用：

```text
$codex-swarm 你的任务
```

`codex-swarm` 是保留的兼容调用名；现有 `.codex-swarm` 会话历史和 `codex_swarm_*` 接口继续有效，无需迁移。项目和面板统一显示为 Disco Cooperation。

技能只需要 Node.js 24+ 和宿主原生多 agent 工具；无需模型 API Key，也可不安装面板单独使用。

## 原生侧栏

- 大肖像、三行摘要与原位展开；团队事件使用低对比度单行提示。
- 每个主聊天独立保存历史，同一聊天的成员换代保留记录，其他聊天互不混用。
- 成员用中文分派与回复；面板只显示实际登记并确认送达的通信。
- “查看详情”打开对应原生子聊天，“本会话记录”查看登记往来。只有真实报错才显示“重试打开”。
- 关系图采用肖像档案卡，包含深浅主题和游戏场景取景。

```powershell
npm.cmd ci --ignore-scripts --no-fund --no-audit
npm.cmd run build:swarm-ui
node --test tests/codex-swarm-ui-package.test.mjs
./scripts/install-swarm-ui.ps1 -Install -SkipBuild
```

独立安装包在 `dist/swarm-marketplace`。安装会备份已有技能；插件标识 `codex-swarm-ui@codex-swarm-local` 保持兼容。若当前聊天未加载新工具，可在宿主设置中重新启用本插件。详见 [面板接口](skills/codex-swarm/references/panel.md) 与 [原生验收记录](docs/codex-swarm-ui-acceptance.md)。

## 协作和生命周期

主 agent 协调目标与依赖，成员按唯一负责人和明确写入范围执行，交付由其他成员独立验收。完成且空闲满一小时，或宿主可靠上下文用量达 80%，在下一次派工时换用新身份和精简交接。没有可靠上下文指标时记为 unknown。

退役是逻辑调度规则，不代表自动关闭原生 agent、释放槽位或归档聊天；没有后台计时器。原生聊天展示的历史和过程内容由宿主控制。详见 [独立技能](skills/codex-swarm/SKILL.md)。

## 开发与兼容

`npm start` 启动独立服务；`npm run build` 构建独立包及兼容包；`npm test` 运行回归。Teammode 用户可使用旧适配入口 `npm run start:teammode` 和 `scripts/install.ps1`，两种状态不共享注册表、不互相导入历史。

仓库：[Darkshenshen/disco-cooperation](https://github.com/Darkshenshen/disco-cooperation)。

## 素材与许可

视觉设计参考 [Disco Elysium UI Skill](https://github.com/Darkshenshen/disco-elysium-ui-skill)。游戏肖像、截图、商标及含截图的背景素材归原权利人所有，不属于来源 UI 代码的 MIT 授权范围。来源与各自条款见 [第三方说明](assets/disco/THIRD_PARTY.md) 和 [来源许可](assets/disco/SOURCE_LICENSE.md)。
