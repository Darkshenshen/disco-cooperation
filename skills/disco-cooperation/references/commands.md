# 独立命令接口

首次使用和登记状态前读本页。命令只维护本地协议状态，原生创建、唤醒、发消息及观察 final 必须通过宿主工具执行。

## 调用与范围

```powershell
# 从实际安装目录定位脚本；不要求当前目录是技能目录。
$swarmScript = Join-Path $skillDir 'scripts/swarm.mjs'
$requestFile = Join-Path $workspace 'swarm-request.json'
@{ workspace = $workspace; conversationId = $conversationId; actorId = 'leader'; goal = '完成当前用户目标' } |
  ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $requestFile -Encoding utf8
node $swarmScript init --input $requestFile
```

`$skillDir` 是本技能安装绝对路径，`$workspace` 是已有且已授权工作区，`$conversationId` 来自当前聊天。每次命令把下表对应完整输入写入 UTF-8 JSON 文件，再运行 `node ABS_SKILL/scripts/swarm.mjs COMMAND --input ABS_JSON`。并行请求用不同文件，避免相互覆盖。只接受绝对 JSON 路径；错误非零退出，`life-check` 阻塞／要求换代时退出 2 并仍输出 JSON。应读取退出码和输出，不把退出 2 当作可派工。

下文 `scope` 代表三个**平铺字段**，不是名为 `scope` 的嵌套对象：

```json
{"workspace":"C:/work/project","conversationId":"current-chat-id","teamId":"returned-team-id"}
```

状态写入工作区 `.codex-swarm/teams/TEAM` 和 `.codex-swarm/conversations/CONVERSATION.json`。输入不得有未知字段；不要传 `registry`、时间覆盖或环境工作区。ID 使用字母、数字、下划线、连字符组成的短标识；`taskName` 必须以小写字母开头，之后只用小写字母、数字或下划线，最长 128 字符。交付路径使用工作区相对路径 `/` 分隔，无 `..`、通配符或内部 `.codex-swarm` 路径。

## 初始化与成员

| 命令 | 完整字段（scope 展开） | 关键结果／约束 |
|---|---|---|
| `init` | `workspace,conversationId,actorId:"leader",goal`；可选 `teamName,teamId` | 返回 `scope,teamDir,artifactsDir,plan`。未指定 teamId 时从 conversationId 稳定生成；重复初始化须目标一致。 |
| `add-member` | `scope,actorId:"leader",memberId,role,taskName`；可选 `plannedAgentPath` | 返回成员；`agentPath` 初始为 null。plannedAgentPath 仅计划，不是成功凭据。 |
| `bind-agent` | `scope,actorId:"leader",memberId,agentPath,nativeSucceeded:true,evidence` | 仅真实原生创建成功后登记返回路径；不得覆盖绑定或复用旧身份。 |

## 任务、验收与公共记录

以下所有命令含 `scope,actorId`。actorId 是 `leader` 或名册中的 memberId；本地字段是协议身份，不是操作系统身份验证。

| 命令 | 额外 JSON 字段 | 谁执行／返回与约束 |
|---|---|---|
| `status` | 无 | 当前计划和任务 `effectiveStatus`；刷新文件摘要及依赖是否仍有效。 |
| `board` | 无 | 返回 posts（逐收件人回执）和 contacts（名册 ID、职责、原生路径、任务运行状态）。 |
| `add-task` | `taskId,title,ownerId,writeScopes:["src/a"],dependencies:[],acceptance` | leader；唯一负责人来自成员名册；依赖须已存在。 |
| `reserve` | `taskId,checkId,dispatchId` | leader；检查依赖、范围冲突和生命周期。首次授权返回中文任务简报 `brief` 和 `dispatchAuthorized:true`；重复凭据仅恢复查询，返回 false。 |
| `dispatch-confirm` | `taskId,dispatchId,nativeSucceeded:true` | leader；原生成功且 life-start 完成后确认。 |
| `dispatch-cancel` | `taskId,dispatchId,nativeNotDispatched:true` | leader；确认未发送，先 life-cancel 再此命令。 |
| `submit` | `taskId,dispatchId,submissionId,files:["src/a/file.txt"],evidence` | 负责人；真实可读文件，命令计算摘要，返回提交版本；新版本需新派工。 |
| `accept` / `reject` | `taskId,submissionId,evidence` | 负责人以外的名册成员或 leader；须真实 final 与 life-complete，绑定该版本实际摘要。 |
| `reassign` | `taskId,ownerId,reason` | leader；旧运行已结束且无未知派工，保留历史和任务 ID，换新负责人。 |
| `block` | `taskId,reason` | leader；暂停新的派工，不会中止原生运行。 |
| `unblock` | `taskId` | leader；移除任务阻塞。 |
| `cancel-task` | `taskId,reason` | leader；在途任务先核实，已确认运行须真实结束。 |
| `post` | `postId,to:["leader","B"],text` | 作者；中文公共记录，初始投递结果 pending。 |
| `post-result` | `postId,recipientId,outcome,evidence` | 原作者；outcome 为 delivered / failed / unknown，须对应原生工具证据。 |

从 1.0.8 新派工开始，submit 只认可本次 reserve 之后由本人登记并确认送达的直发。存在其他运行任务的成员或已收到同伴来信时须发给同伴，否则也可发给 leader。旧派工不追溯。原生投递确实不可用时可附加 communicationException，说明具体原因，记录为阻塞提示，不计作对话。原生私信不自动转录。以成员 A 向 B 确认接口为例，先用 board 核对 contacts，再按以下步骤进行。示例省略 scope，实际输入请平铺三个范围字段。

1. A 执行 post，输入 `{"actorId":"A","postId":"a-schema-1","to":["B"],"text":"空结果会保留表头，你的读取逻辑能处理吗？"}`。
2. A 用原生 send_message 向 B 的实际 agentPath 发送相同正文。仅有本地 post 或 board 读取不能证明原生发送成功。
3. A 按工具实际结果执行 post-result，输入 `{"actorId":"A","postId":"a-schema-1","recipientId":"B","outcome":"delivered","evidence":"此处填写成功的原生投递凭据"}`。失败或未知分别用 failed 或 unknown。B 收到后用自己的 ID、新 postId 和同样三步回复 A。先查原有回执，不重复发送。

写入任务时禁止并发范围重叠。`writeScopes:["src/a"]` 允许该文件或目录下文件；不要借用另一个任务的 ID 或替换派工、提交 ID。依赖通过验收后，reserve 绑定上游的具体版本；上游改动会使下游失效。

完整任务输入示例：

```json
{"workspace":"C:/work/project","conversationId":"current-chat-id","teamId":"returned-team-id","actorId":"leader","taskId":"parser","title":"实现输入解析","ownerId":"A","writeScopes":["src/parser.mjs","tests/parser.test.mjs"],"dependencies":[],"acceptance":"有效输入得到预期结构；非法输入被明确拒绝；相关测试通过"}
```

公共简报可由协调者直接写在 artifactsDir；提交文件需要位于任务的工作区相对 writeScopes 内。为避免将内部状态作为交付，研究报告等交付放在普通目录，例如 `work/research-A.md`，交接放 artifactsDir。

验收派工：独立 verifier 也登记自己的任务，例如只写 `work/review-A.md`，通过常规 check/reserve/spawn 流程获得派工。将待验收 taskId/submissionId 和检查标准写入其简报；不要把尚未验收的候选任务列为审查任务的 dependencies，否则它必须等待自己的验收才能开始。协调者在候选提交且真实完成后安排审查；verifier 对候选任务 accept/reject，另提交自己的报告。verifier 真实完成后，由协调者核验并验收该报告任务。dependencies 只用于要求已验收交付的前置条件。

## 生命周期

以下命令只含 `scope,memberId` 及列出的字段，**不含 actorId**：

| 命令 | 额外 JSON 字段 | 结果／约束 |
|---|---|---|
| `life-check` | 可选 `nativeNotSpawned:true`；可选 `context` | 首次尚未创建时才传 nativeNotSpawned。仅 decision=reuse 可继续，并保存 checkId。 |
| `life-start` | `checkId,dispatchId,nativeSucceeded:true` | 成功创建或 followup_task 后记录 start；首次须先 bind-agent。 |
| `life-complete` | `dispatchId,nativeFinalConfirmed:true,handoffPath` | 确认真实 final 后记录；handoffPath 是 artifactsDir 内现存、非链接普通文件的绝对路径。 |
| `life-retire` | `reason` | 逻辑退役；运行或 pending 时拒绝；不会关闭原生 agent。 |
| `life-cancel` | `checkId,nativeNotDispatched:true` | 只释放已确认未派工的检查凭据。 |

可靠指标唯一形式：`"context":{"source":"host","reliable":true,"used":80000,"limit":100000}`。无宿主可靠数值就省略 context，或给 `{"reliable":false}`；返回 `context.status:"unknown"`。不以模型窗口标称容量或估算 tokens 替代当前宿主占用。

`life-check` 的 decision：`reuse`、`blocked_running`、`blocked_dispatch`、`blocked_untracked`、`new_identity_required`。blocked_untracked 需要核查原生身份历史；不得把既有 agent 冒称首次未创建。new_identity_required 要新 memberId、taskName 和原生路径，不能清空旧状态重用身份。

## 严格派工顺序

首次成员：

1. `add-member`、`add-task`。
2. `life-check`（nativeNotSpawned=true），保存 checkId；`reserve`（新的 dispatchId），确认 dispatchAuthorized=true。
3. 调用宿主 `spawn_agent`，使用登记的 taskName 和精简中文任务包。
4. 拿到真实成功结果后 `bind-agent`，再 `life-start`，最后 `dispatch-confirm`。

完成后复用成员：`life-check` → `reserve` → `followup_task` → `life-start` → `dispatch-confirm`。任一步未知都停在现有凭据恢复，不能自动再 spawn／followup。只在明确未发送时 `life-cancel` → `dispatch-cancel` 后重新检查。

成员 `submit` 可发生在 final 之前；验收必须在协调者确认 final、`life-complete` 之后。宿主 nativeSucceeded 等布尔值不能由脚本自行证明，调用者须以实际工具结果填写。测试中的模拟证据不等于已运行真实宿主代理。
