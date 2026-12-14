# Disco Cooperation

独立的 Codex 多智能体协作工具，配合《极乐迪斯科》风格的原生侧栏。项目版本 **1.0.8**。

主协调者固定使用哈利·杜博阿在游戏左下角的默认头像（The Expression）。子智能体从 24 张技能原画中按聊天和成员标识伪随机选取，同一聊天中刷新或重开面板会保留原头像。

技能指导主 agent 分工与协调，状态脚本校验任务、交付和退役，面板呈现本会话内的成员对话。**不依赖 Teammode 运行**；另提供可选 [Teammode 兼容适配](docs/teammode-compatibility.md)。本项目不是 Teammode 或游戏的官方产品。

## 独立使用

主技能为 [`disco-cooperation`](skills/disco-cooperation/SKILL.md)。在仓库根目录安装技能及旧名称兼容入口（无需安装面板或 npm 依赖）：

```powershell
node scripts/install-cooperation-skills.mjs
```

默认安装到 `CODEX_HOME/skills`，未设置 `CODEX_HOME` 时使用 `~/.codex/skills`。安装器先备份已有的两个技能，再替换；输出中包含备份路径。重新发现技能后使用：

```text
$disco-cooperation 你的任务
```

`$codex-swarm` 保留为兼容入口，读取同一主技能；旧脚本路径转发到同一实现。现有 `.codex-swarm` 会话历史和 `codex_swarm_*` 面板接口继续有效，无需迁移。切换入口继续当前会话，不另建一套历史。

手动安装时，复制整个 `skills/disco-cooperation` 到 `~/.codex/skills/disco-cooperation` 即可独立使用；若需兼容旧调用，再将 `skills/codex-swarm` 复制到其相邻目录。兼容入口依赖主技能，不能仅复制旧目录。升级推荐使用上述安装器，以备份旧文件并清理过时的技能副本。

技能只需要 Node.js 24+ 和宿主原生多 agent 工具；无需模型 API Key，也可不安装面板单独使用。

## 原生侧栏

- 大肖像、三行摘要与原位展开；团队事件使用低对比度单行提示。
- 场景与墨色阅读窗固定，对话在内部滚动；可视高度随窗口调整，历史消息仍可加载、展开。统一使用主菜单天际线壁纸，没有场景选择器；背景不轮播。
- 每个主聊天独立保存历史，同一聊天的成员换代保留记录，其他聊天互不混用。
- 进入成员页默认显示全部成员；人数统一包含主协调者，筛选和搜索后显示“显示人数 / 总人数”，并可一键显示全部成员。
- 派工、进展和验证保留为单行提示。新派工提交前检查本轮直发回执，并行成员应互相沟通，无法联系时要留下原因。成员直接问答按 `post → send_message → post-result` 登记，送达、待确认、未知和失败分别标注。旧版未登记的原生消息无法回填。
- “查看详情”打开对应原生子聊天，“本会话记录”查看登记往来。只有真实报错才显示“重试打开”。
- 关系图采用肖像档案卡，包含深浅主题和游戏场景取景。

```powershell
npm.cmd ci --ignore-scripts --no-fund --no-audit
npm.cmd run build:swarm-ui
node --test tests/codex-swarm-ui-package.test.mjs
./scripts/install-swarm-ui.ps1 -Install -SkipBuild
```

独立安装包在 `dist/swarm-marketplace`，可整体搬移；在包根目录执行 `./install-swarm-ui.ps1 -Install -SkipBuild`。它会安装面板、`disco-cooperation` 主技能与 `codex-swarm` 兼容入口，并备份已有技能。插件标识 `codex-swarm-ui@codex-swarm-local` 保持兼容。若当前聊天未加载新工具，可在宿主设置中重新启用本插件。详见 [面板接口](skills/disco-cooperation/references/panel.md) 与 [原生验收记录](docs/codex-swarm-ui-acceptance.md)。

## 协作和生命周期

主 agent 协调目标与依赖，成员按唯一负责人和明确写入范围执行，交付由其他成员独立验收。完成且空闲满一小时，或宿主可靠上下文用量达 80%，在下一次派工时换用新身份和精简交接。没有可靠上下文指标时记为 unknown。

退役是逻辑调度规则，不代表自动关闭原生 agent、释放槽位或归档聊天；没有后台计时器。原生聊天展示的历史和过程内容由宿主控制。详见 [独立技能](skills/disco-cooperation/SKILL.md)。

## 开发与兼容

`npm start` 启动独立服务；`npm run build` 构建独立包及兼容包；`npm test` 运行回归。Teammode 用户可使用旧适配入口 `npm run start:teammode` 和 `scripts/install.ps1`，两种状态不共享注册表、不互相导入历史。

仓库：[Darkshenshen/disco-cooperation](https://github.com/Darkshenshen/disco-cooperation)。

## 素材与许可

视觉设计参考 [Disco Elysium UI Skill](https://github.com/Darkshenshen/disco-elysium-ui-skill)。游戏肖像、截图、商标及含截图的背景素材归原权利人所有，不属于来源 UI 代码的 MIT 授权范围。来源与各自条款见 [第三方说明](assets/disco/THIRD_PARTY.md) 和 [来源许可](assets/disco/SOURCE_LICENSE.md)。
