---
name: disco-cooperation
description: Coordinate native Codex agents with Chinese communication, isolated chat history, verified handoffs and lifecycle rules. Use for disco-cooperation, Disco Cooperation, 独立蜂群, Swarm 式多智能体协作, or continuing an existing team in the current chat.
---

# Disco Cooperation

Disco Cooperation 的独立协调技能，主调用名 `$disco-cooperation`；旧 `$codex-swarm` 通过兼容入口转发到本技能。用中文协调当前会话内的原生 Codex agents。此技能独立运行，只需 Node.js 24+ 和宿主原生协作工具；整目录复制即可使用，不加载 Teammode 技能、插件、注册表或面板。

已安装独立 **Disco Cooperation** 时，协调者在 init 成功后发现并调用 `codex_swarm_open`，传入返回的 workspace/conversationId/teamId，打开当前会话面板；成员不各自开面板。相关安装与详情跳转见[独立面板](references/panel.md)。工具暂不可用时保留状态并继续可做的协作，明确说明面板未打开，不用 Teammode 入口代替。

借鉴公开 Swarm 的角色分工、共同目标和协调方式，属于本技能自己的实现，不声称复刻其内部实现。完成后空闲一小时／可靠上下文占用达 80% 是用户指定的换代策略，并非原版默认。来源见[边界与恢复](references/recovery.md)。

收到含 `memberId/taskId/dispatchId/scope` 的成员任务包时，进入成员模式：沿用协调者给出的 scope，读取公共简报并执行已登记任务，不重新 init、不用自己的子聊天标识替换 conversationId，也不自动扩编。下面的启动与派工步骤由当前团队协调者执行；成员使用通信和提交步骤。

## 启动与分工

1. 读取当前聊天真实标识和已授权工作区的绝对路径；不要从别的聊天猜测或继承标识。缺少真实标识时先解决标识来源。读取[命令接口](references/commands.md)，用技能自身的 `node scripts/swarm.mjs init --input ABS_JSON` 初始化，保存返回的 `scope`、`teamDir`、`artifactsDir`。之后每个命令显式传入这三个 scope 字段。
2. 根协调者维护目标、依赖、派工和集成，通常将实施交给成员。常规按 2–4 名 worker 加 1 名独立 verifier 规划，再按真实槽位和任务量缩减；有待验收交付时再启动 verifier。简单任务不强制拆人。先 `add-member` 登记角色与唯一 `taskName`，保留 `agentPath:null`；再将任务登记为 `add-task`。将目标、约束、接口、负责人、独立验收条件、依赖和可写范围写入 `artifactsDir` 下的中文公共简报。每项任务唯一负责人；并行可写文件或目录不重叠；研究任务也声明报告的交付路径。需要相同文件的任务排成依赖。
3. 真实创建成功后才 `bind-agent`。新成员使用 `fork_turns:"none"`（宿主支持时），给它本技能绝对路径、scope、公共简报路径、它负责的任务和必要原始材料。不要塞入整段旧聊天；把已确认事实和未决问题分开。工具不提供干净上下文时如实说明。
4. 先确认宿主工具与并发槽位。没有原生协作工具就由根协调者继续可做的工作并报告限制；没有可用槽位则顺序执行或等待现有成员结束，不伪造成员创建成功。可独立的只读查询可以批量进行，依赖链和状态变更保持顺序。

## 让协作过程可见

- 协调者在简报里为有接口、依赖或交叉验收的成员写明对方的 memberId、需要交换的具体问题和交付顺序。把 reserve 返回的 brief 原文放进原生任务包。任务包必须包含本节的通信要求和脚本绝对路径，不能只发文件清单。
- 成员接单先读 board，核对 contacts 中当前团队的真实 agentPath。主动把一个具体方案、接口约定或待确认的问题发给相关成员，说明会影响对方什么。没有关联同伴时发给主协调者。收到问题后直接回复发件人，写明决定、依据或阻塞。不要只向主协调者汇总，也不要为了凑数发问候或虚构讨论。
- 每次发言或回复均按下方三步登记，原生发给协调者时用任务包提供的根路径。对方尚未绑定时先做独立工作，再读 board 核对。目标空闲或不可用时把阻塞通知协调者，不能声称已送达。提交前读 board 核对相关来信和投递状态，补答影响交付的问题。没有新任务时不要仅为回执唤醒已完成成员。
- 协调者在首次交付前和收口前检查 board 的 posts。若有关联成员却未交流，向仍在运行的成员指出具体待核对的问题并要求其直接交流。若没有发生直接交流，最终报告如实说明原因。不要代写他人回复或将公开任务说明当作已投递的私信。
- 新派工在 submit 时检查本轮由本人发出的已送达消息。有其他成员并行工作或收到同伴来信时，需要向同伴直发，单发给 leader 不算。无并行同伴时向 leader 发送有用结论。拆分前约定一个真实的交叉核对点，尽早交流，避免对方结束后才发信。确因宿主不支持、对方已离线或无可用联系对象无法完成时，在 submit 的 communicationException 写明具体原因并在最终报告标出。不得假造回执或用例外跳过正常沟通。任务状态不算发言。

## 派工、通信与收口

- 每次派工先 `life-check`；仅 `decision:reuse` 且 `reserve` 返回 `dispatchAuthorized:true` 才发原生任务。首次顺序：`life-check(nativeNotSpawned:true)` → `reserve` → `spawn_agent` → `bind-agent` → `life-start` → `dispatch-confirm`。已存在、完成且可复用的成员使用 `followup_task` 重新派工，随后登记 `life-start` 和确认。结果未知保留凭据，先核实，不重发。
- 成员之间用中文直接交流接口、阻塞、进展和结论；每条直接消息先 `post` 形成公共记录，再用原生工具投递，最后按实际结果 `post-result`。`send_message` 给运行成员投递信息，不能唤醒空闲成员；需要空闲成员采取行动时用 `followup_task`。新执行任务仍需上述派工凭据。公共记录本身不表示已送达，也不绕过用户对外发消息的授权。
- 成员完成可提交 `submit`；根协调者确认原生真实 final、可读交接文件后登记 `life-complete`。交接写入 `artifactsDir`，包含结果、文件、验证证据、未决问题与后续动作。进度消息或工具返回成功不等于 final。
- 通常由独立 verifier 实际检查文件和验收条件，再 `accept` 或 `reject` 指定交付版本；槽位受限时可由未负责实现的根协调者验收。派出 verifier 时登记独立审查报告任务并走同样的派工流程，具体见命令接口的验收派工说明。依赖只在上游验收有效时可派工；文件摘要变化会使交付及下游失效，返工要新派工。根协调者负责最终集成、必要回归及向用户报告，成员自报完成不能替代验收。

## 换代与恢复

只在真实完成、交接有效且无在途派工时评估换代：自最后完成起空闲满一小时，或宿主可靠 `used/limit >= 0.8`，则逻辑退役并新建成员身份。缺少可靠宿主指标记 `unknown`，不按聊天长度估算。运行中和原生结果未知时不退役。退役成员永不复用；新成员、新 `taskName`、新原生身份读取精简交接继续，保留原记录。需要返工时使用 `reassign` 更新负责人，保持任务依赖 ID。

检查在下一次派工或实际检查时触发；没有后台定时器，也不保证精确整点动作。逻辑退役不等于删除原生 agent；宿主未提供关闭工具时，不宣称已销毁或释放槽位。会话恢复、未知投递、状态损坏和真实能力边界参见[边界与恢复](references/recovery.md)。
