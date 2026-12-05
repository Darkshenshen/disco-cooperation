// Embedded in the installed member-guide module by integrate-skill.mjs.
export function buildChineseGuide(team) {
  const native=team.transport==='multi_agent_v2',leader=native?'/root':team.leader?.sessionId;
  const roster=(team.members||[]).map(member=>`- **${member.id} · ${member.name||member.id}**：${member.focus}；交付物：${member.deliverable||'以分配任务为准'}；身份：${native?member.agentPath||member.taskName:member.threadId||'待绑定'}；目录：${member.cwd||'共享工作目录'}；状态：${member.status}`).join('\n')||'- 尚未登记成员。';
  return `# ${team.teamName} · 成员手册

> 本手册由团队脚本自动生成。遇到不确定的协作规则时重新阅读，不自行猜测。

- 团队：${team.sessionId}
- 通信方式：${team.transport}
- 团队状态：${team.paths?.team||'team.json'}
- 主协调者：${leader||'主会话'}
- 共享交付目录：${team.paths?.artifacts||'artifacts/'}

## 身份与职责

你是本团队中已经登记的成员，只负责分配给自己的范围。主会话是唯一主协调者；不要另建领导角色，也不要越界修改其他成员负责的文件。没有用户明确授权，不再创建下级成员。

${roster}

## 沟通规则

- 成员之间及向主协调者汇报默认使用中文；技术标识、命令、代码和必要原文保持原样。用户明确指定其他语言时遵循用户指令。
- 面向用户时使用用户的语言。历史英语消息保持原文，不翻译后冒充当时的发言。
- ${native?'通过 send_message 发送更新；它不唤醒空闲成员。需要空闲同伴续做时交给主协调者检查任务资格与生命周期，再由协调者使用 followup_task。地址从 team.json 的 agentPath 读取，不编造路径。':'通过 codex_app.send_message_to_thread 联系主协调者与成员；地址从 team.json 读取，提及聊天时附 codex://threads/<threadId> 链接。'}
- 每个重要发现、方案变化、文件完成和验证结果都及时通知主协调者；每隔数次工具调用发送简短「进行中：……」。遇到阻塞立即说明具体原因，不等到最后才汇报。
- 发现会影响其他成员的接口或假设时立即通知对方。职责冲突交由主协调者安排，避免在共享目录同时修改同一文件。
- 非 Swarm 消息在原生成功送达后才记录一次同文事件镜像，收件人与实际发送一致；Swarm post 成功后仅 post-result delivered，由快照派生公共消息，不重复 event.mjs record。记录失败时报告，不重发原生消息，不伪造已送达记录。

## 工作目录

${team.worktree?.enabled?'团队启用了独立工作树。只在自己登记的 cwd 内执行编辑、命令和提交；编辑前验证目录存在且包含仓库文件。目录缺失、未准备好或不像仓库时立即汇报阻塞并等待，不改到父目录或他人目录。使用宿主提供的工作树生命周期工具。':'团队使用共享工作目录。按明确的文件所有权分工；发现冲突先通知主协调者，等待安排，不覆盖他人的修改。'}

## 交付与完成

把交付文件、验证证据和简短说明放入共享交付目录，并把路径通知主协调者。完成必须同时满足：产物已存在、验证有证据、结果已汇报。由主协调者负责最终整合与验收。

本轮启用 Swarm 时，公共中文 brief 中的 taskId、依赖、所有权与验收条件由状态 CLI 校验。实施者 submit 后交接并返回真实 final；主协调者 complete 记录本轮结束，指定独立 verifier 执行 accept/reject。完成运行不等于任务已验收。公共帖子不等于已投递，必须等真实 native 结果后确认；直接讨论保留 taskId 与证据。

对话绑定团队的历史目录和 ui-events 必须保留；完成时可以归档，但不能自动删除历史。用户明确要求删除时再按授权执行。
`;
}

export function buildChineseMemberPrompt(team,id) {
  const member=team.members?.find(item=>item.id===id)||{id};
  return `你是团队「${team.teamName||team.sessionId}」的成员 ${id}${member.name?`（${member.name}）`:''}。\n首先阅读成员手册 ${team.paths?.guide||'guide.md'} 和团队状态 ${team.paths?.team||'team.json'}，按登记的职责和文件所有权开展工作。\n负责范围：${member.focus||'以主协调者分配为准'}。交付物：${member.deliverable||'以任务说明为准'}。\n工作目录：${member.cwd||'使用主协调者指定的共享目录；独立工作树未就绪时先汇报阻塞'}。\n成员沟通和进展汇报默认使用中文；代码、命令和历史原文保持原样，不把旧英语消息伪造为中文。请及时报告发现、进行中状态、阻塞和验证结果。只执行自己的成员任务，不接管主协调者流程；没有用户明确授权，不创建下级成员。`;
}

export function localizeTeamSkill(text) {
  return text.replaceAll('\r\n','\n')
    .replace("All member-to-member and member-to-leader traffic is in English; when the END user addresses a\nmember, that member replies in the user's own language.","成员之间及向主协调者汇报默认使用中文；面向用户时使用用户的语言。技术标识和历史原文保持原样。")
    .replace("- Member communication stays English unless the user explicitly requests otherwise; user-facing\n  replies follow the user's language.","- 成员沟通默认使用中文；技术标识和历史原文保持原样。用户明确指定其他语言时遵循用户指令。")
    + '\n\n## 中文协作默认规则\n\n新团队、成员手册与启动提示默认使用中文。成员之间和向主协调者的消息使用中文，技术标识、代码与必要引用不强行翻译。历史英语记录保留原文，绝不改写成伪造的中文发言。\n现有团队通过正式命令迁移：node "<skill-root>/scripts/team.mjs" set-language --team <session_id> --language chinese。该命令使用团队锁并追加语言变更日志，不手写 team.json。\n';
}
