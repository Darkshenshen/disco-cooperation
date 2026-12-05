# Swarm 状态协议

Swarm 在现有 Teammode 名册和会话归属上记录任务协议。它不是调度运行时或安全沙箱：actorId 是调用者声明且必须属于当前名册；脚本无法认证原生调用者、观察 final、自动唤醒代理或拦截绕过协议的文件写入。原生工具仍由宿主执行。

```powershell
node scripts/swarm.mjs COMMAND --registry ABS_REGISTRY --input ABS_JSON
```

输入为不超过 64 KiB 的 UTF-8 JSON 普通文件。所有命令共同字段为 `workspace`（已登记绝对目录）、`teamId`（sessionId）、`conversationId`（主聊天真实 ID）、`actorId`（`leader` 或该团队成员 ID）。禁止拼接消息到 shell。成功退出 0 并输出 JSON，失败退出 1；失败不是重复发送原生任务的许可。模块入口为 `createSwarmState({registryPath,now}).run(command,input)`。

| 命令 | 附加字段 | 角色与行为 |
| --- | --- | --- |
| init | goal | leader；同目标可幂等重试 |
| add-task | taskId,title,ownerId,writeScopes,dependencies,acceptance | leader；唯一负责人、明确验收；依赖必须已经存在，因此无法添加环 |
| status | 无 | 名册成员；只读任务、有效状态与失效原因，不取得生命周期凭据 |
| reserve | taskId,checkId,dispatchId | leader；校验已落盘的 lifecycle check 凭据；保留派工资格 |
| dispatch-confirm | taskId,dispatchId,nativeSucceeded:true | leader；必须已有匹配的 lifecycle start |
| dispatch-cancel | taskId,dispatchId,nativeNotDispatched:true | leader；先 lifecycle cancel；未知结果不能取消 |
| submit | taskId,dispatchId,submissionId,files,evidence | owner；读取实际普通文件并计算 SHA-256 |
| accept / reject | taskId,submissionId,evidence | 非 owner；校验实际文件、依赖版本及真实 final complete；记录独立验收或退回证据 |
| block / unblock | taskId；block 另需 reason | leader；阻塞标记独立于运行状态，不释放派工 |
| cancel-task | taskId,reason | leader；运行任务须先真实 final；保留历史 |
| reassign | taskId,ownerId,reason | leader；仅 pending/needs-changes 且旧成员已完成或退役，无未知/运行派工；保留 taskId 和历史，清除当前候选 |
| post | postId,to,text | 名册成员；仅持久化，所有收件人初始 pending |
| post-result | postId,recipientId,outcome,evidence | 原作者；outcome 为 delivered/failed/unknown；必须根据真实原生结果登记 |
| board | 无 | 名册成员；只读帖子与逐收件人投递记录 |

`taskId`、`dispatchId`、`submissionId`、`postId` 使用字母数字、下划线、连字符，长度 1–128，首位为字母数字。派工与交付 ID 在团队内永久唯一；重试相同 ID 和相同内容只恢复记录。任务定义创建后不可任意改写，负责人换代使用 reassign。

writeScopes 是非空工作区相对文件或目录数组，无 glob；研究任务至少声明自己的报告路径，独立验收动作不必另建任务。files 为非空相对普通文件数组，每个文件必须在可写范围内。范围包含构建输出；目录前缀按路径段匹配，大小写保守视为相同，拒绝 `..`、绝对路径、ADS、软链接、目录联接、硬链接、`.git` 和 `.omo`。本轮不支持工作区外的工作树范围；有需要时使用独立已登记工作区并明确交接，不把两个物理目录误认为同一目录。

## 派工与恢复

1. 原生派工前执行现有 `member-lifecycle.mjs check`，输入使用 memberId 而非 actorId。必须得到 decision:reuse 和 checkId。新成员尚未 spawn 时按生命周期文档提供 nativeNotSpawned:true，其他情况不得伪造。
2. 用 checkId 和唯一 dispatchId 执行 reserve。仅首次成功返回 dispatchAuthorized:true；同一凭据重试返回 false，仅供恢复查询，不能据此再次调用原生工具。凭据已取消或已 start 时重试 reserve 会拒绝并提示恢复确认。依赖必须已验收，当前及同会话历史团队不能存在重叠的保留/执行写范围，同一负责人不能同时持有多个未结束任务。reserve 失败且确定从未派工时取消 lifecycle check，避免遗留凭据。
3. 只执行一次真实 spawn_agent 或 followup_task。成功的新成员先 bind-agent，再用相同 checkId/dispatchId 执行生命周期 start，最后 dispatch-confirm。start 或 confirm 落盘失败，只重试记录，不重新派工。
4. 确定原生没有派工时，先 lifecycle cancel，再 dispatch-cancel。若 cancel 已成功但后一步失败，核对生命周期已无该 pending，直接重试 dispatch-cancel。原生结果未知时保留资格，查询真实工具记录；超时不会释放资格或允许重发。
5. owner 完成文件后 submit，并在团队 artifacts 中写非空交接。主协调者收到真实 final 才执行 lifecycle complete。独立验证者执行检查，然后 accept/reject。提交不等于 final 或验收；验证者本人可以在其他原生任务中运行。已核实 final 的时间和交接路径绑定到具体派工并保留，成员后来执行其他任务或逻辑退役不会抹去旧任务的完成证据。
6. 退回后用新的 dispatchId 重新 check/reserve/native/start/confirm，再以新的 submissionId 提交。旧版本证据永久保留。owner 退役后在同团队正式 add-member 新身份，使用 reassign 保留依赖 taskId；不要更换旧成员 agentPath。

Swarm 与生命周期共用会话级 `CONVERSATION.member-lifecycle.lock`，所以凭据校验与 Swarm 单文件原子写入不会被生命周期更新穿插。它不把原生调用、两个 JSON 写入伪装成事务，也不自动调用生命周期 check。锁不自动过期：先查看 owner.json 并确认原进程已经结束，再人工恢复这个确切锁目录；不删除任务或历史文件。status/board 不更改任务或生命周期状态。

## 验收失效与消息板

交付保存 SHA-256、字节数与具体 submissionId。每次协议读取或修改重新检查当前候选的实际文件，并传递依赖失效；下游已验收也会变为 needs-changes。status 的 effectiveStatus 是当前检查结果，不会为展示而落盘。修改命令成功时保存观察到的失效。执行中或结果未知的派工即使依赖失效也必须等待原生结束，不能偷释放范围；任务返工需新派工。协议不能检测两次检查之间又被恢复的短暂改动，也不能阻止外部进程在验证返回后写文件，最终整合仍应重新验收。

post 仅表示公共记录已落盘，不代表已送达。协调者/作者调用真正 send_message；成功后对真实收件人执行 post-result delivered，确定失败为 failed，结果未知为 unknown。未知只能核查，不是重发许可；脚本不承诺外部调用恰好一次。帖子正文不可改写，delivered 不可撤销；同一确认重试不增加重复消息。

面板从 swarm-state.json 单一来源派生已确认消息、派工和验收记录；不要再为这些 Swarm 记录调用 event.mjs 制造第二份镜像。未投递正文仍可通过 board 查看，pending/failed/unknown 不冒充已送达消息。非 Swarm 原生通信继续遵循既有 event CLI 镜像规则。历史 ui-events 不迁移、不重写。
