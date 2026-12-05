---
name: teammode-swarm
description: Use when the existing Teammode session requests Swarm collaboration, dependent tasks, public peer discussion, or independent delivery acceptance.
---

# Teammode 的 Swarm 模式

这是现有 Teammode 的模式资源，由集成器装入其 references；不单独安装第二个技能入口。先遵守现有名册、会话绑定与宿主兼容规则。操作前读[状态命令与恢复契约](../../docs/swarm-protocol.md)，字段以该契约为准。

## 公共任务与职责

主会话协调目标、优先级、依赖及整合；实施者修改各自范围，独立 verifier 检查实际产物。按照宿主实际 slots 计算并发，包含主会话；有 4 个总槽位时可安排 2 worker + 1 verifier。有待验证交付或准备工作再运行 verifier，不常驻无任务 monitor。

每个公开中文 brief 依次写：taskId／目标、唯一 ownerId、可写范围与禁改范围、依赖、交付文件、可执行验收条件、指定的独立 verifier。通过 add-task 登记任务约束，再用 post 留下完整 brief；同一文件及构建生成物的写入冲突须先消除或顺序执行，必要时使用宿主隔离工作树。CLI 的拒绝不能靠改 JSON 绕过。

研究任务也应声明至少一个报告文件范围，writeScopes 不可为空。独立 verifier 直接检查并验收已有交付，无需为验收动作另建无产物的只读任务。

## 派工与恢复

只派发依赖已验收的任务。协调者每次 spawn／唤醒前执行 lifecycle check；首次 pending 且确认从未 spawn、无绑定无派工时声明 nativeNotSpawned:true，预填 agentPath 不等于真实代理。得到 reuse/checkId 后运行 Swarm reserve，使用同一 dispatchId。

reserve 首次成功且 dispatchAuthorized:true 才允许真实调用 native：首次 spawn 使用唯一新身份和 fork_turns:none；空闲成员续做使用 followup_task。同凭据重试返回 dispatchAuthorized:false 仅用于恢复记录，禁止再次 native；生命周期已 cancel/start 时改走 dispatch-cancel/dispatch-confirm，不重新 reserve。成功后按顺序 bind-agent（新身份）、lifecycle start、dispatch-confirm。先保留资格不等于已派工。reserve 失败且尚未调用 native 时可 lifecycle cancel 释放本次凭据。

native 明确未派工才依次 lifecycle cancel、dispatch-cancel；结果未知保留凭据并核查，不因超时取消、重发或换人。native 成功而记录失败时仅用原 checkId/dispatchId 重试落盘，禁止再次调用派工工具。

## 直接讨论与公开投递

成员直接交流接口、证据和返工意见，中文正文包含 taskId 和产物路径；无需协调者逐条转述。post 只落盘：对每个真实收件人调用 native send_message，成功后才 post-result delivered；失败或未知如实记录相应状态。快照从同一帖子派生一次公共消息，同文不得再 event.mjs record；仅非 Swarm 通信沿用旧镜像命令。post-result 也不发送消息。读取 board/status 不改变运行状态。

send_message 不唤醒空闲成员。需要其继续工作时将请求交给协调者，由协调者完成资格和生命周期检查后 followup_task；成员不私自唤醒或替换同伴。历史缺失保持缺失，不从日志推造讨论或已送达事件。

## 交付与独立验收

实施者用 submit 提交实际 files 与证据，交付绑定 submissionId 和文件 SHA-256；然后在本团队 artifacts 写精简交接，返回真实 final。协调者观察 final 后 lifecycle complete，才由指定的独立 verifier 对实际改动和验收条件执行检查，运行 accept 或带证据 reject。实施者不得自验收；complete 仅结束成员本轮运行，不表示任务通过。

reject 后公开问题和证据，原负责人按新派工凭据返工，再提交新 submissionId。交付被改动或上游验收失效时，旧验收不能用于继续下游；先重新交付并独立复验，再恢复依赖。最终整合改变相关行为时补验，不能只凭“测试通过”文字批准。

负责人必须换代时，由协调者在 pending/needs-changes 且无待核实或运行派工时运行 reassign；旧负责人先完成交接并 completed/retired，新身份已登记。保留原 taskId 与交付历史，当前候选失效；不要取消后重造任务来丢弃依赖或验收记录。

## 停滞与换代

协调者在当前工作过程中结合 native 状态和只读 status/board 发现阻塞；沉默或 wait 超时不等于失败。先区分运行中、等依赖、待验收、待核实派工，按真实阻塞安排下一步；不承诺主会话退出后自动唤醒。

保留完成交接后空闲 1 小时、可靠宿主 used/limit 达 80% 的逻辑退役规则；指标不可得记录 unknown，不估算。运行中和派工未知时不退役。没有实际任务不预建代理。换代用新身份、精简交接、同 conversationId，旧团队记录保留。状态脚本不是 daemon、运行时关闭或安全沙箱；实际工具能力以宿主为准。
