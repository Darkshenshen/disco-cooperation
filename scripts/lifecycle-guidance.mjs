import { fileURLToPath } from 'node:url';
const quote=value=>`'${String(value).replaceAll("'","''")}'`;
export function lifecycleGuidance(registry) {
  const cli=fileURLToPath(new URL('./member-lifecycle.mjs',import.meta.url));
  const command=action=>'& '+['node',cli,action,'--registry',registry,'--input','<absolute lifecycle.json>'].map(quote).join(' ');
  return `### 已授权成员换代规则（主协调者执行）

本覆盖段为“持久成员／never respawn”规则增加用户授权的换代例外：完成并交接后空闲满 1 小时，在下一次有真实任务的派工前使用新身份；可靠宿主上下文 used/limit 达到 80% 也要求换代。上下文缺失、不可靠时必须记录 unknown，不估计token、不把消息数或对话时长当比例。运行中和派工确认中的成员不得退役。没有待办任务时不预先spawn空闲代理。

这只是logical retired（逻辑退役、不再派工），不是runtime close，不归档宿主聊天、不改变全局设置。member-lifecycle.json独立于team.json；archived不等于逻辑退役。此CLI不是后台定时器，也不能拦截native工具，主协调者必须遵守每次派工前check的流程。

先注册workspace并绑定本主聊天conversationId，再将命令输入用文件工具写成UTF-8 JSON。共同字段必须是实际登记身份：workspace、teamId、conversationId、memberId。不要把消息或身份拼进shell。仅操作当前会话团队，不能借用另一会话的状态。

1. 每次spawn或followup派工前立即执行check：
${command('check')}
check可附context:{source:"host",reliable:true,used:<宿主实际值>,limit:<宿主实际值>}；没有可靠值就省略。仅decision:reuse且退出码0允许派工，并保存返回的一次性checkId。check会保留派工凭据；并发check只允许一个，不能为检查展示而随意调用。blocked_running等待真实final；blocked_dispatch先核查未完成派工；blocked_untracked须确认已有代理的真实final、交接后用complete登记，不能从team.json归档时间开始计时。new_identity_required（退出码2）禁止复用旧身份。
首次尚未 spawn 的成员，只有确认名册仍为 pending、没有 bind-agent 和历史 dispatch 时，check 才附 nativeNotSpawned:true；add-member 预留的 agentPath 字符串不代表原生身份已经存在。既有代理不可用此字段绕过 blocked_untracked。start 必须在真实 spawn 成功并 bind-agent 后执行。
2. native成功派工后才执行start：
${command('start')}
输入另含checkId、本次唯一dispatchId、nativeSucceeded:true。新spawn先bind-agent登记工具实际返回的agentPath。不得预先记录成功。若native确认未派工，使用cancel命令并提供checkId、nativeNotDispatched:true；结果未知时先核查，不取消、不重复派工。成功native但start记录失败时保留原凭据重试记录，绝不重新发任务。
3. 收到真实final且artifacts交接已写入后才执行complete：
${command('complete')}
输入另含dispatchId、nativeFinalConfirmed:true、handoffPath（本团队artifacts内的非空普通文件绝对路径）。交接含目标与约束、已完成文件、验证证据、剩余事项、下一步。重复同一complete不重置空闲计时。协调者负责确认final；CLI只记录确认声明，不能自行观察native。首次接入已存在代理时complete可记录其当前真实final与独立dispatchId。
4. 到期check会持久化retired，终止复用；显式retire只允许已完成成员并需reason。不可手改JSON取消退役。优先在同一team正式add-member全新memberId与全树唯一task_name，保留旧名册和历史；spawn时fork_turns:"none"并只传精简交接。Swarm未完成任务满足reassign条件后由协调者移交给同team新身份。新的独立任务也可建立新team代次，保持同conversationId并bind新team；本轮不支持跨team迁移任务，reassign不可跨team。旧team目录、ui-events、artifacts与成员身份永远保留，除非用户明确要求删除。不能把旧agentPath重新绑定成新人。单任务不虚构队友，按现有团队准入规则安排。

start、complete、retire、cancel均通过相同CLI与--input执行。退出码1表示输入、边界、锁或持久化失败；不得绕过失败继续派工。派工凭据不自动到期，以免原生结果未知时误发第二次。锁超时先查看owner.json并确认原进程已经结束，再人工恢复锁；不清理历史状态。具体载荷、能力边界和恢复流程见产品docs/agent-lifecycle.md。
`;
}
export const memberLifecycleGuidance='成员生命周期由主协调者管理：真实 final 返回前先写本团队 artifacts 中的精简交接，包含已完成文件、验证证据、剩余事项与下一步；由主协调者确认 final 后执行 complete，空闲计时才开始。空闲满 1 小时或可靠宿主上下文达到 80% 时，下次派工按授权规则使用新身份（fork_turns:none）；缺失上下文指标记 unknown。运行中的你不会因这条规则被退役；logical retired 不代表 native runtime 已关闭。不要自行替换成员、关闭聊天或改全局设置。';
