# 代理生命周期、上下文与换代

核对日期：2026-12-04。本文区分当前native协作工具、teammode本地记录和Codex宿主聊天；能力以执行时实际可用的工具schema为准，不把其他产品面的接口当作当前能力。

## 当前机制

当前native工具为`spawn_agent`、`send_message`、`followup_task`、`wait_agent`、`interrupt_agent`和`list_agents`。没有可调用的`retire`、`close_agent`或指定代理的context reset/compact工具。官方Responses Multi-agent说明列出同样的六个动作；其中`followup_task`向已有代理继续派工，`interrupt_agent`中断当前运行且保留上下文。[官方Multi-agent说明](https://developers.openai.com/api/docs/guides/responses-multi-agent)

| 操作或状态 | 代表什么 | 不代表什么 |
|---|---|---|
| 任务完成、返回final | 该轮任务已结束，结果可交给主协调者 | 代理上下文已清空、永久不可继续 |
| `followup_task` | 原代理继续工作，使用其已有上下文；较早内容可能已压缩 | 创建新的任务上下文 |
| `interrupt_agent` | 打断运行中的turn，代理仍可继续接收工作 | 删除代理、清空上下文、运行时退役 |
| teammode记录`archived` | 成员或团队的本地登记状态已归档 | native代理已经关闭或释放上下文 |
| 生命周期`retired` | 已授权派工策略禁止再次复用该身份 | native runtime已经关闭、宿主聊天已归档 |
| 宿主聊天归档 | 对有真实thread身份的聊天执行宿主归档操作 | 把agentPath转换为threadId，或重置native代理 |
| 自动上下文压缩 | 保留关键状态，缩短后续推理使用的上下文 | 清空记忆、创建新代理、保证全部旧细节逐字保留 |
| 新task_name、`fork_turns:none` | 新代理不继承父对话历史，以明确任务与交接开始 | 不受基础指令约束，或自动删除旧记录 |

`scripts/team.mjs archive`经团队锁修改`team.json`、日志和生成手册；`team-state.mjs`的V2归档分支明确记为“team state only”。它没有调用native关闭接口。`set-status`也只是写记录。技能要求主协调者在收尾时归档，是一个执行流程；当前脚本没有按时长、token数或归档状态自动刷新上下文的后台服务。侧栏自动刷新只读取记录，不唤醒、不压缩、不替换代理。

官方Codex文档和Agents API另有关闭子代理线程的说明。这些能力属于相应宿主，必须在当前schema出现且操作成功后才能宣称“运行时已关闭”；不能拿`team.json`中的archived或普通聊天归档作为证据。[Codex子代理](https://learn.chatgpt.com/docs/agent-configuration/subagents)、[Agents API事件参考](https://developers.openai.com/api/reference/resources/beta/subresources/agents/subresources/sessions/subresources/events/methods/stream)

## 自动压缩的边界

官方Responses Multi-agent模式默认启用服务端自动压缩，并独立处理主代理与各子代理上下文。压缩按上下文token阈值触发，不等同于完成一次任务就更换代理；该模式也不支持直接调用`/responses/compact`。[官方Multi-agent限制](https://developers.openai.com/api/docs/guides/responses-multi-agent#limitations)

本会话没有暴露代理当前上下文用量、实际阈值或压缩次数的工具，因此不能准确显示“达到80%”“已压缩三次”或保证某轮已清空。Codex配置参考虽然列出自动压缩阈值和可选的回合结束压缩设置，不能据此推断当前宿主的配置，也不应为本任务擅改全局设置。[配置参考](https://learn.chatgpt.com/docs/config-file/config-reference)

压缩仍可能丢失次要细节。应把已确认要求、决策、文件与验证证据保存为精简交接，按需读取原文件。长对话本身不是某代理已经失效的证据；官方说明指出无关中间输出累积可能降低可靠性，建议有边界的子任务和摘要回传。[Codex子代理](https://learn.chatgpt.com/docs/agent-configuration/subagents)

## 保留本会话历史的可执行换代流程

本产品已按用户授权增加派工前换代策略：**真实final且交接完成后空闲满1小时，或宿主明确提供的可靠上下文used/limit达到80%，下一次派工使用新身份。**没有任务时不创建空闲代理；运行中不退役。不满足换代条件的同一任务续做仍可通过检查后followup。逻辑退役是本地派工规则，不关闭native runtime、不归档宿主聊天，也不更改用户全局设置。

1. 在当前团队`artifacts/`写简短交接：当前目标与约束、已确认决定、完成的文件和验证、未完成项、下一步、禁止重复或覆盖的事项。保留原始日志及文件，避免把全部工具输出重新灌入新上下文。
2. 收到真实final后记录complete；到期check或明确换代retire将旧身份标记为logical retired，不再派工。运行中或派工尚未确认时不得retire；单独的interrupt不等于final或交接完成。是否归档本地记录是独立动作。没有runtime close证据就只写“逻辑退役（不再派工）”，不能声称运行时已关闭。保留旧team目录、ui-events和artifacts，不执行delete。
3. 优先在当前团队用正式 `add-member` 追加全新 memberId 与 task_name，保留旧名册和所有历史。Swarm 的未完成任务满足 `reassign` 条件后交给同团队新成员，原 taskId 与交付历史保留。新的独立任务也可以在同一已登记 workspace 建新团队代次；本轮没有跨团队任务迁移，`reassign` 只能使用当前团队名册。**新 teamId 不是 conversationId**，主聊天的 conversationId 始终不变。团队保持有实际任务的成员，不虚构队友。
4. 登记新成员并生成启动提示。新`task_name`必须与本主线程树中旧代理不同，例如`review_phase2`，不能把旧代理路径重新绑定给新人。使用`spawn_agent`的`fork_turns:"none"`，给出精简任务、交接文件及手册路径；不要用followup代替这一步。按当前并发上限安排，不能通过改全局并发绕过限制。
5. 将spawn实际返回的agentPath通过`team.mjs bind-agent`绑定到新名册，记录真实cwd。身份必须以工具结果为准，不能预先伪造成功绑定或成员送达事件。
6. 同团队追加成员沿用原绑定；仅在新建团队代次时，用**同一个主聊天 conversationId**显式绑定新 teamId。新旧团队目录均保留，不能把别的聊天历史迁入。即使用户关闭了面板也执行历史绑定，但不因此重新打开面板。
7. 核对新快照中既有新成员也有本会话旧历史。当前store按sourceTeamId区分旧成员、按teamId区分事件；原文与历史身份保持不变。只在用户要求打开或现行已授权启动规则适用时请求原生面板；工具请求成功不等同于宿主显示已验收。

创建团队时，在该团队workspace执行现有脚本；省略`--session`会生成新的团队sessionId，后续使用命令返回的真实值：

```powershell
node '<skill-root>/scripts/team.mjs' init --name '下一阶段团队' --session-name '阶段二' --transport multi_agent_v2
node '<skill-root>/scripts/team.mjs' add-member --team '<new-teamId>' --id A2 --name '阶段二实现' --task-name implement_phase2 --focus '本阶段实现范围' --lens ownership --deliverable '具体交付与验证'
node '<skill-root>/scripts/team.mjs' add-member --team '<new-teamId>' --id B2 --name '阶段二审查' --task-name review_phase2 --focus '本阶段独立审查范围' --lens perspective --deliverable '具体审查结论与证据'
```

spawn是native工具调用，不是shell命令。成功后再逐一`bind-agent`。把以下内容用文件写入工具保存为任务目录中的UTF-8 JSON，字段必须来自本主聊天和当前登记结果：

```json
{
  "workspace": "<registered absolute workspace>",
  "teamId": "<new-teamId>",
  "conversationId": "<same leader conversationId>"
}
```

```powershell
node '<teammode-ui-root>/scripts/event.mjs' bind --registry '<same absolute registry>' --input '<absolute binding.json>'
```

当前脚本的成员 ID、名称、taskName 与 focus 唯一性检查包含已归档成员；同团队换代须为追加成员提供新的具体名称与职责描述，不能覆盖或重复旧身份。现有 `add-member` 加 Swarm `reassign` 可保留旧身份并移交未完成任务，没有 `replace-member` 命令。跨代新 team 沿用历史聚合能力，但不会迁移旧 team 的任务或依赖。

## 派工前CLI及状态

`scripts/member-lifecycle.mjs`仅操作已登记workspace、已绑定conversationId的team和其精确名册memberId，不接受leader或历史聚合的`old-team:A`作为当前成员。状态位于该team的`member-lifecycle.json`，不会改`team.json`或复用旧agentPath。CLI没有后台时钟，不自动扫描团队，不拦截native工具；主协调者必须在每次spawn／followup前执行check。原生工具当前仍可绕过这个记录层，因此不能把它宣传成运行时强制关闭能力。

所有命令以UTF-8 JSON文件输入，避免把身份或文字拼入shell。先用现有`event.mjs register`登记当前workspace、`event.mjs bind`绑定本主聊天，再调用：

```powershell
node '<teammode-ui-root>/scripts/member-lifecycle.mjs' check --registry '<absolute registry>' --input '<absolute lifecycle.json>'
```

共同输入示例，字段来自实际名册与主聊天，不能从别的聊天复制：

```json
{
  "workspace": "<registered absolute workspace>",
  "teamId": "<current teamId>",
  "conversationId": "<same leader conversationId>",
  "memberId": "<exact current roster memberId>"
}
```

| 命令 | 追加输入 | 时点与结果 |
|---|---|---|
| `check` | 可选`context:{source:"host",reliable:true,used:8000,limit:10000}` | 派工前立即调用；缺少可靠指标返回`context.status:unknown`，不从记录长度估算；示例数值不可当真实遥测 |
| `start` | `checkId`、本次唯一`dispatchId`、`nativeSucceeded:true` | check允许后native成功才记录；新spawn先绑定实际agentPath；相同dispatchId及checkId重试幂等 |
| `complete` | 当前`dispatchId`、`nativeFinalConfirmed:true`、`handoffPath` | 协调者观察真实final且交接完成后记录；handoff必须是本team artifacts内非空普通文件的绝对路径；此时才开始空闲计时 |
| `cancel` | `checkId`、`nativeNotDispatched:true` | 确认native没有派工才释放凭据；结果未知时不能cancel |
| `retire` | `reason` | 仅已完成且无待确认派工的成员可逻辑退役；状态不可复用或还原 |

`check`的`reuse`返回一次性`checkId`并保留派工凭据，退出码0才允许派工。同一成员并发检查仅一个获得凭据；`blocked_dispatch`表示先前派工结果仍待确认，不能另发任务。`blocked_running`应等待实际final。`blocked_untracked`表示既有native身份没有可靠生命周期记录，不能用team.json的archived或文件mtime推断其空闲时长；首次接入须由协调者确认该身份实际final，写交接，再用独立dispatchId执行complete。该录入是人的／协调者的事实确认，CLI无法自行验证native最终输出。

首次新建成员尚未调用原生 spawn 时，协调者可在 `check` 输入附 `nativeNotSpawned:true`。仅名册状态仍为 pending、没有真实 bind-agent 记录、没有历史派工的首次登记允许此声明；add-member 预留的 agentPath 只是期望路径，不能据此视为已有运行代理。真实 spawn 成功后先 bind-agent 记录工具返回的身份，再执行 start；没有真实绑定的 start 必须失败。既有代理或结果未知的 spawn 不得用 nativeNotSpawned 绕过 blocked_untracked，也不能伪造 complete。

`new_identity_required`将逻辑退役持久化，原因是`idle_timeout`或`context_threshold`，之后即使上下文降低也不能复用。所有非reuse的check退出码2；输入、边界、锁或写入错误退出码1。已用dispatchId永久保留，后续新任务不得重用；相同dispatchId重复complete不会推迟completedAt，旧任务的complete不能覆盖新任务运行。首次blocked_untracked也持久化agentPath锚点，后续不能偷换身份。空闲以本机时钟计算，从complete开始，不以最后消息、归档或启动时间计算；若本机时间早于成员上次已保存的观察时间，所有迁移均失败关闭，先恢复正确时钟后重试，不手改历史时间。

派工凭据不自动过期，避免native结果未知时误发第二次。native成功但start落盘失败，保留checkId和dispatchId，核对身份后只重试start记录；不要再次spawn／followup。native明确失败且未派工才cancel后重试check。若协调者在中间退出，恢复时先核对native实际状态与原凭据，不能根据超时猜测成功或失败。

为避免手工重用dispatchId，可直接把本次check返回的新checkId同时用作dispatchId；将两者与真实native调用结果一并保存在本次任务交接中。不要拿旧任务的dispatchId表示新任务。

写入使用当前会话的独立目录锁和临时文件原子替换；在同conversationId已绑定的团队中核查native身份，禁止将旧agentPath登记为新memberId或新team成员以绕过退役。不会扫描其他聊天或全局团队。已锚定的旧成员仍可完成／退役，后来错误登记的别名不能取得新锚点；初次接入时存在重复名册绑定则失败关闭。拒绝越界路径、符号链接、目录联接、硬链接及损坏状态。锁超时不自动抢锁，先查看`.omo/ui-conversations/<conversationId>.member-lifecycle.lock/owner.json`并确认原进程已经停止，才手工清理该锁目录；不得删除成员状态或历史以绕过退役。该机制防止正常并发写入冲突，不是对拥有本地文件写权限的调用方提供身份认证。

## 原生聊天入口与记录详情

成员“本会话记录”是侧栏从已验证scope读取的消息镜像及进度，不等于完整原生聊天。原生入口应由经过验证的真实宿主聊天映射提供；`agentPath`不能猜作threadId，资料中缺失的映射也不能靠名称或字符串相似度补造。

1.3.4沿用已实机验证的`teammode_member_chat({scope,memberId})`：仅接受已验证scope快照中的成员，通过官方App Server元数据及祖先链确认真实threadId与agentPath归属，再返回规范`codex://threads/<threadId>`。UI经`bridge.openLink`请求宿主跳转；验证覆盖当前会话成员。缺少映射或宿主拒绝时仍保留次级“本会话记录”并可重试，不读取turns来猜身份。打开聊天不改变代理生命周期状态，也不刷新其上下文；不能外推为所有历史代理都有可用映射。

## 文案与维护边界

建议用“记录已归档”“本轮已结束”“运行已中断（可继续）”“逻辑退役（不再派工）”“新代理已接棒”。避免“归档即释放上下文”“后台已自动关闭”“上下文已清空”等缺乏证据的说法；原始事件文本不为新展示文案而改写。

`integrate-skill.mjs apply`的可逆覆盖段会为“持久成员继续followup／never respawn”加入本次用户授权的1小时／可靠80%换代例外，并将交接要求注入中文成员bootstrap；restore仍恢复原有备份。源代码完成不等于已应用安装技能，部署由主协调者确认后执行。该例外不授权更改全局设置、宿主聊天归档、实际runtime close或猜测token用量。
