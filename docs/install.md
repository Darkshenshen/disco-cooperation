# Teammode 原生侧栏安装

此插件向 Codex 会话内容侧栏注册 **Teammode** 入口。它显示明确登记工作目录中的团队记录，不读取私有聊天数据库、不替代宿主调度器。运行需要 Node.js 24 或更新版本；无需模型 API key、后台 HTTP 服务或独立网页。

## 构建与验证

在项目目录运行：

```powershell
npm.cmd ci --ignore-scripts --no-fund --no-audit
npm.cmd run build
npm.cmd test
```

构建会生成 `dist/teammode.html`（完全内联的 UI）、`dist/server.mjs`（包含依赖的 stdio MCP 服务）和 `dist/marketplace`（仅含运行文件的本地插件市场）。1.4.0 的安装包还包含 event/lifecycle/Swarm CLI、可逆技能集成器、所需本地模块与参考文档。安装包不含工作目录数据、注册表、聊天日志或 node_modules。

协议测试分别启动源码服务和复制到隔离临时目录、没有 node_modules 的安装包服务，验证初始化、工具清单、`thread` 入口元数据、HTML 资源、真实临时团队快照，以及数据缺失和未登记路径错误。此测试不等同于桌面实际渲染验收。

## 安装

仅检查现有构建产物，不改变用户配置：

```powershell
./scripts/install.ps1 -SkipBuild
```

安装已审阅的构建产物：

```powershell
./scripts/install.ps1 -Install -SkipBuild
```

安装脚本调用官方 `codex plugin marketplace add` 和 `codex plugin add teammode-ui@teammode-local`；不覆盖现有 `config.toml`，不添加重复的独立 MCP 服务、不更改并发额度。Codex 将插件复制到自己的插件缓存。构建输出路径必须保留，后续更新仍需使用该市场目录。

Node 必须能由桌面宿主的 PATH 找到。如果 Node 是在启动桌面应用后安装的，重启应用以更新环境。更换机器时须重新安装 Node 和插件。

## 登记数据并打开侧栏

```powershell
node scripts/event.mjs register --workspace 'C:/absolute/workspace'
```

详细事件镜像方法见 `event-integration.md`。默认注册表位于当前 Codex 配置目录的 `teammode-ui/workspaces.json`，或未设置 `CODEX_HOME` 时的 `~/.codex/teammode-ui/workspaces.json`。服务可通过 `--registry PATH` 或 `TEAMMODE_UI_REGISTRY` 显式指定注册表。

启用 Teammode 时，主 agent 在创建团队并登记工作目录之后，应调用一次 `teammode_open({conversationId, workspace, teamId})`，请求宿主打开原生协作面板。1.0.1 在 UI 资源上声明官方 `availableDisplayModes: ["fullscreen"]` 和 `preferredDisplayMode: "fullscreen"`，让模型调用也请求独立内容面板展示。此调用应使用当前会话的真实 MCP 工具；命令行协议测试不会打开桌面面板。

安装后刷新插件；若当前会话没有 `teammode_open` 工具或入口，重启 Codex 并回到当前会话。仍可在会话内容侧栏的可用标签中手动打开 **Teammode**。`thread` 入口继续保留；最终是否展开、具体显示位置由宿主决定。协议元数据通过测试不等于本机自动展开已实测，应记录实际加载结果后再报告桌面展示通过。

## 更新与移除

### Swarm 模式集成与恢复（1.4.0）

先安装基础 Teammode skill。模式仍通过它的唯一入口使用，安装器把资源写入其 `references/teammode-swarm.md` 与 `references/swarm-protocol.md`，同时更新原 `SKILL.md` 和中文成员 bootstrap。安装包的 `resources/teammode-swarm/SKILL.md` 仅是集成素材，不是额外注册的技能。

从保留的源码目录运行以下命令；仅有发布安装包时，在包根目录运行相同命令，无需 node_modules：

```powershell
node scripts/integrate-skill.mjs apply --skill-root 'C:/Users/you/.codex/skills/teammode'
node scripts/integrate-skill.mjs status --skill-root 'C:/Users/you/.codex/skills/teammode'
node scripts/integrate-skill.mjs restore --skill-root 'C:/Users/you/.codex/skills/teammode'
```

`--registry ABS` 可显式指定现有注册表。CLI 路径从当前运行的安装目录解析，未写死开发机；apply 后保留该目录。复制到另一机器时重新集成当地技能。已集成路径发生变化会拒绝升级，应先用原配置 restore、检查备份，再从新安装目录 apply。

首次原文件保存到技能的 `.teammode-ui-backup`，旧版 v1 清单升级至 v2 时保留最初原件。重复 apply 幂等；restore 恢复原有资源，对本次新建资源仅移除该文件，保留备份和目录。若原文件或新资源在安装后被本地修改，apply/restore 均拒绝覆盖；先保存并人工合并修改，不能删除备份或篡改哈希绕过检查。一次失败后重试仅接受内容一致的未登记备份；内容不同需人工检查。

Swarm 公共 post 由快照直接投影，native 成功后只登记 post-result delivered，不再对同文调用 event.mjs record。非 Swarm 通信继续原有单次镜像流程。派工必须经过生命周期及任务凭据检查，见[Swarm 协议](swarm-protocol.md)和[生命周期](agent-lifecycle.md)。

重新构建并运行安装脚本，然后刷新或重启桌面应用。使用 `codex plugin list --json` 检查安装状态。若 CLI 提示已安装并未刷新缓存，先运行 `codex plugin remove teammode-ui@teammode-local`，再运行安装脚本。

```powershell
codex plugin remove teammode-ui@teammode-local
codex plugin marketplace remove teammode-local
```

这不会删除原有团队状态、事件日志或工作目录登记。技能集成如曾应用，应使用它自己的备份恢复流程。

## 官方协议依据

- [MCP App thread entrypoint](https://github.com/openai/mcp-extensions/blob/main/docs/spec.md#thread-entrypoint)
- [MCP App display modes](https://github.com/openai/mcp-extensions/blob/main/docs/spec.md#display-modes)
- [插件扩展](https://developers.openai.com/plugins/build/extensions)
- [插件打包和本地市场](https://developers.openai.com/plugins/build/plugins)

依赖精确锁定于 `package-lock.json`。使用 SDK 1.32.2 与 MCP Apps 1.7.5，是因为该 Apps 版本的官方 peer dependency 支持 SDK 1.x。入口通过正式 `_meta["openai/ui"].entrypoints` 声明，不依赖未公开的桌面内部接口。

## 会话隔离（1.3.0）

每次创建或恢复团队都先通过 event.mjs bind --input ABS_JSON 持久绑定。JSON 包含 conversationId（主会话 CODEX_THREAD_ID）、已登记的绝对 workspace 和 teamId。同一会话重新生成团队时沿用 conversationId；新会话使用自己的标识。缺少范围时不显示历史。归档已绑定团队时保留记录。
