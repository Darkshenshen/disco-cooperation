# 独立 Disco Cooperation 面板

本技能可配合独立 `codex-swarm-ui` MCP App，在 Codex 原生会话侧栏显示既有 Disco UI。运行不需要 Teammode 技能、插件、注册表或 `.omo` 历史。CLI 仍可在没有面板的环境单独使用。

## 打开当前会话

协调者完成 init 后，发现宿主提供的 `codex_swarm_open` 工具（工具完整命名由宿主决定），直接传入 init 返回的三个字段：

```json
{"workspace":"C:/work/project","conversationId":"真实主聊天ID","teamId":"init返回的teamId"}
```

open 只读取并校验已有会话绑定，不初始化、导入或重新绑定团队。不要使用成员自己的聊天 ID，也不要从旧面板借用 token。每次打开返回独立 token，后续列表、快照、详情请求由面板携带这个范围；切换会话后旧的异步结果被丢弃。

## 对话与成员详情

- 面板读取 `.codex-swarm` 的持久记录；同一主会话换代保留历史，其他主会话不显示。
- 中文交流依旧执行 post → 原生消息 → post-result。仅确认送达的消息进入对话，多个收件人合并显示；pending/unknown 不伪装成已送达。未通过协议记录的原生交流不会自动出现在面板。
- 大肖像、三行预览、点击展开全文与轻量团队事件保持原布局。`本会话记录` 显示此成员的已登记往来；`查看详情` 通过元数据校验父子关系后，请求宿主打开该成员真实原生聊天。
- 完整历史和宿主允许展示的内容由原生聊天窗口负责；面板不抓取聊天正文，不生成或推测隐藏思考。退役仅为逻辑调度状态，不宣称聊天已在宿主自动归档。

## 安装与故障

独立发行包包含 `disco-cooperation` 主技能、`codex-swarm` 兼容入口、原画与许可、已打包服务器、内嵌 HTML 和安装脚本。保留解压目录，执行 `./install-swarm-ui.ps1 -Install -SkipBuild` 安装面板及两个技能入口。使用 `$disco-cooperation` 发起协作，旧 `$codex-swarm` 读取同一主技能。已有两个技能目录先备份后替换，不复制或迁移工作区的聊天状态；不覆盖或卸载 Teammode。技术标识 `codex-swarm-local`、`codex-swarm-ui` 和 `codex_swarm_*` 保持兼容。

安装完成不等于当前宿主已加载新工具。若 `codex_swarm_open` 不在可用工具中，刷新插件或重新打开聊天后重试；不要宣称已经展示。UI断线、scope过期或写入期间读取冲突时可重试打开/刷新，不删除状态。

详情依赖本机 Codex 的子聊天元数据查询能力。默认调用 `codex`，需要显式指定CLI路径时使用 `CODEX_SWARM_CODEX_CLI`；独立入口忽略旧的 `TEAMMODE_CODEX_CLI`。身份不明确或宿主拒绝导航时显示明确错误，保留本会话记录入口，不猜测聊天链接。
