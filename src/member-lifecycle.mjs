import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createStore, DEFAULT_REGISTRY_PATH } from './store.mjs';

export const IDLE_LIMIT_MS=60*60*1000;
export const CONTEXT_LIMIT_RATIO=0.8;
const fail=message=>{throw new Error(message);};
const object=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const text=x=>typeof x==='string' && x.trim().length>0 && x.length<=512 && !/[\u0000-\u001f]/u.test(x);
const iso=x=>typeof x==='string' && Number.isFinite(Date.parse(x));
const inside=(root,target)=>{const rel=path.relative(root,target);return rel===''||(!rel.startsWith(`..${path.sep}`)&&rel!=='..'&&!path.isAbsolute(rel));};
async function bounded(root,target,{optional=false,directory=false}={}) {
  if(!inside(root,target))fail('路径超出已登记工作区／交接目录');
  let current=root;
  for(const component of path.relative(root,target).split(path.sep).filter(Boolean)) {
    current=path.join(current,component);let stat;
    try{stat=await fs.lstat(current);}catch(e){if(optional&&e.code==='ENOENT'&&current===target)return false;throw e;}
    if(stat.isSymbolicLink()||stat.nlink>1&&!stat.isDirectory())fail('拒绝符号链接、目录联接或硬链接');
    if(!inside(root,await fs.realpath(current)))fail('实际路径超出工作区');
    if(current!==target&&!stat.isDirectory())fail('父路径不是目录');
    if(current===target&&!(directory?stat.isDirectory():stat.isFile()))fail('路径类型不正确');
  }
  return true;
}
async function atomic(file,value) {
  const temporary=`${file}.${randomUUID()}.tmp`;let handle;
  try {
    handle=await fs.open(temporary,'wx',0o600);await handle.writeFile(`${JSON.stringify(value,null,2)}\n`);await handle.sync();await handle.close();handle=null;
    await fs.rename(temporary,file);
  }finally{if(handle)await handle.close();await fs.rm(temporary,{force:true});}
}
async function locked(root,dir,lockName,fn) {
  const lock=path.join(dir,lockName),deadline=Date.now()+10000;
  for(;;){
    await bounded(root,dir,{directory:true});
    try{await fs.mkdir(lock);break;}catch(e){
      if(!['EEXIST','EPERM','EACCES'].includes(e.code))throw e;
      // The previous owner may remove the lock at any moment. Validate the
      // stable parent above; lstat suffices to reject a linked/non-directory lock.
      let stat;try{stat=await fs.lstat(lock);}catch(inspect){if(!['ENOENT','EPERM','EACCES'].includes(inspect.code))throw inspect;}
      if(stat&&(stat.isSymbolicLink()||!stat.isDirectory()))fail('拒绝链接或非目录生命周期锁');
      if(Date.now()>=deadline)fail('生命周期状态正在写入；核对锁内owner.json，确认原进程结束后才手工恢复');
      await new Promise(resolve=>setTimeout(resolve,25));
    }
  }
  try{await fs.writeFile(path.join(lock,'owner.json'),JSON.stringify({pid:process.pid,at:new Date().toISOString()}),{flag:'wx'});return await fn();}
  finally{
    // Delete only the two known paths inside the validated team directory.
    await bounded(root,lock,{directory:true});await fs.unlink(path.join(lock,'owner.json')).catch(e=>{if(e.code!=='ENOENT')throw e;});await fs.rmdir(lock);
  }
}
function contextEvidence(value) {
  if(value===undefined)return {status:'unknown'};
  if(!object(value)||Object.keys(value).some(k=>!['source','reliable','used','limit'].includes(k)))fail('上下文证据字段不正确');
  if(value.reliable===false)return {status:'unknown'};
  if(value.reliable!==true||value.source!=='host'||!Number.isSafeInteger(value.used)||value.used<0||!Number.isSafeInteger(value.limit)||value.limit<=0)fail('上下文阈值仅接受可靠宿主used/limit整数证据');
  return {status:'known',source:'host',used:value.used,limit:value.limit,ratio:value.used/value.limit};
}
const fields={check:['context','nativeNotSpawned'],start:['checkId','dispatchId','nativeSucceeded'],complete:['dispatchId','nativeFinalConfirmed','handoffPath'],retire:['reason'],cancel:['checkId','nativeNotDispatched']};
function validateInput(command,input) {
  if(!Object.hasOwn(fields,command))fail('未知生命周期命令');
  if(!object(input))fail('输入必须是JSON对象');
  const allowed=['workspace','teamId','conversationId','memberId',...fields[command]];
  if(Object.keys(input).some(k=>!allowed.includes(k)))fail('存在未知输入字段');
  if(input.nativeNotSpawned!==undefined&&input.nativeNotSpawned!==true)fail('首次创建需明确确认原生身份尚未创建');
  if(!text(input.memberId)||input.memberId==='leader')fail('成员必须是登记名册中的子成员');
  if(['start','complete'].includes(command)&&!text(input.dispatchId))fail('缺少有效派工dispatchId');
  if(['start','cancel'].includes(command)&&!text(input.checkId))fail('缺少派工检查凭据');
  if(command==='start'&&input.nativeSucceeded!==true)fail('只能在native派工真实成功后记录start');
  if(command==='complete'&&input.nativeFinalConfirmed!==true)fail('只有确认真实final并完成交接才可complete');
  if(command==='cancel'&&input.nativeNotDispatched!==true)fail('只能在确认未派工时取消；结果不明时保留凭据并核查');
  if(command==='retire'&&!text(input.reason))fail('退役需提供明确原因');
}
function validateState(state,input) {
  if(!object(state)||state.schemaVersion!==1||state.conversationId!==input.conversationId||state.teamId!==input.teamId||!Array.isArray(state.members))fail('生命周期状态身份或格式损坏');
  const seen=new Set();
  for(const m of state.members){
    if(!object(m)||!text(m.memberId)||seen.has(m.memberId)||!['ready','untracked','running','completed','retired'].includes(m.status)||!(m.agentPath===null||text(m.agentPath)))fail('生命周期成员状态损坏');
    if(!iso(m.lastObservedAt)||!Array.isArray(m.usedDispatchIds)||!m.usedDispatchIds.every(text)||new Set(m.usedDispatchIds).size!==m.usedDispatchIds.length)fail('生命周期时钟或派工历史状态损坏');
    seen.add(m.memberId);
    if(m.pending&&(!object(m.pending)||!text(m.pending.checkId)||!iso(m.pending.at)||!['ready','completed'].includes(m.status)))fail('生命周期派工状态损坏');
    if(['running','completed'].includes(m.status)&&(!text(m.dispatchId)||!m.usedDispatchIds.includes(m.dispatchId)||!text(m.agentPath)))fail('生命周期派工身份损坏');
    if(m.status==='completed'&&(!iso(m.completedAt)||!text(m.handoffPath)))fail('生命周期完成状态损坏');
    if(m.status==='retired'&&(!iso(m.retiredAt)||!text(m.reason)))fail('生命周期退役状态损坏');
  }
}
async function assertUniqueIdentity(root,input,agentPath,anchored) {
  if(agentPath===null)return;
  const indexFile=path.join(root,'.omo','ui-conversations',`${input.conversationId}.json`);await bounded(root,indexFile);
  const index=JSON.parse(await fs.readFile(indexFile,'utf8'));
  // listConversation has validated this exact index and every ownership binding.
  // Never scan the global registry or teams belonging to another conversation.
  for(const teamId of index.teamIds){
    const dir=path.join(root,'.omo','teams',teamId),file=path.join(dir,'member-lifecycle.json');
    if(await bounded(root,file,{optional:true})){
      const state=JSON.parse(await fs.readFile(file,'utf8'));validateState(state,{...input,teamId});
      if(state.members.some(m=>m.agentPath===agentPath&&!(teamId===input.teamId&&m.memberId===input.memberId)))fail('native身份已由其他成员记录，禁止跨成员或跨代复用');
    }
    // Existing anchors may still finish/retire if somebody creates a new roster
    // alias; the alias cannot acquire its own anchor. Unobserved legacy identities
    // with duplicate roster bindings fail closed until the duplicate is resolved.
    if(!anchored){
      const teamFile=path.join(dir,'team.json');await bounded(root,teamFile);
      const team=JSON.parse((await fs.readFile(teamFile,'utf8')).replace(/^\uFEFF/,''));
      if(team.members.some(m=>m.agentPath===agentPath&&!(teamId===input.teamId&&m.id===input.memberId)))fail('native身份已有其他名册绑定，禁止跨成员或跨代复用');
    }
  }
}

// This store records coordinator assertions. It cannot intercept native tools,
// observe a runtime final, measure tokens, close an agent, or schedule a timer.
export function createMemberLifecycle({registryPath=DEFAULT_REGISTRY_PATH,now=Date.now}={}) {
  const store=createStore({registryPath});
  return {async run(command,input) {
    validateInput(command,input);
    const context=command==='check'?contextEvidence(input.context):undefined;
    // Uses the existing registered workspace and conversation owner/index checks.
    const scoped=await store.listConversation(input);
    const root=scoped.teams[0].workspace,dir=path.join(root,'.omo','teams',input.teamId);
    const conversationDir=path.join(root,'.omo','ui-conversations');
    return locked(root,conversationDir,`${input.conversationId}.member-lifecycle.lock`,async()=>{
      await store.listConversation(input);
      const teamFile=path.join(dir,'team.json');await bounded(root,teamFile);
      const team=JSON.parse((await fs.readFile(teamFile,'utf8')).replace(/^\uFEFF/,''));
      const member=team.members.find(m=>m.id===input.memberId);
      if(!member)fail('成员必须属于指定团队当前登记名册');
      const agentPath=member.agentPath??null;
      if(agentPath!==null&&!text(agentPath))fail('登记的native成员身份无效');
      const file=path.join(dir,'member-lifecycle.json');
      const state=await bounded(root,file,{optional:true})?JSON.parse(await fs.readFile(file,'utf8')):{schemaVersion:1,conversationId:input.conversationId,teamId:input.teamId,members:[]};
      validateState(state,input);
      let record=state.members.find(m=>m.memberId===input.memberId);
      const anchored=record?.agentPath!==null&&record?.agentPath===agentPath;
      await assertUniqueIdentity(root,input,agentPath,anchored);
      if(!record){record={memberId:input.memberId,agentPath,status:agentPath?'untracked':'ready',usedDispatchIds:[]};state.members.push(record);}
      // Stock team.mjs preallocates agentPath on add-member, before native spawn.
      // Only a coordinator's explicit runtime observation AND pristine roster/log
      // evidence may distinguish that planned path from an existing unknown agent.
      const added=team.log?.some(e=>e.event==='add-member'&&e.detail?.startsWith(`member ${input.memberId} (`));
      const bound=team.log?.some(e=>e.event==='bind-agent'&&e.detail?.startsWith(`member ${input.memberId} -> `));
      if(input.nativeNotSpawned===true){
        if(team.schemaVersion!==3||team.transport!=='multi_agent_v2'||member.status!=='pending'||!added||bound||record.usedDispatchIds.length||!['ready','untracked'].includes(record.status))fail('首次创建证据不成立：成员已绑定、运行或存在历史派工');
        record.status='ready';record.preSpawn=true;
      }
      if(record.agentPath!==null&&record.agentPath!==agentPath)fail('旧成员身份发生变化，禁止覆盖；请建立新身份／团队代次');
      const current=now();if(!Number.isFinite(current))fail('本地时钟无效');
      if(record.lastObservedAt&&current<Date.parse(record.lastObservedAt))fail('本地时钟回拨，停止派工与状态迁移；恢复正确时钟后重试，不改历史时间');
      const at=new Date(current).toISOString();
      const persist=async extra=>{record.lastObservedAt=at;await bounded(root,dir,{directory:true});await bounded(root,file,{optional:true});await atomic(file,state);return {...record,...extra};};
      if(command==='check') {
        if(record.status==='retired')return persist({decision:'new_identity_required',context});
        if(record.status==='running')return persist({decision:'blocked_running',context});
        if(record.pending){await persist();return {memberId:record.memberId,status:record.status,decision:'blocked_dispatch',context};}
        if(record.status==='untracked'||record.status==='ready'&&agentPath!==null&&input.nativeNotSpawned!==true){record.agentPath=agentPath;record.status='untracked';return persist({decision:'blocked_untracked',context});}
        const reason=record.status==='completed'&&current-Date.parse(record.completedAt)>=IDLE_LIMIT_MS?'idle_timeout':context.status==='known'&&context.ratio>=CONTEXT_LIMIT_RATIO?'context_threshold':null;
        record.context=context;
        if(reason){Object.assign(record,{status:'retired',retiredAt:at,reason});return persist({decision:'new_identity_required'});}
        record.pending={checkId:randomUUID(),at};
        return persist({decision:'reuse',checkId:record.pending.checkId});
      }
      if(command==='start') {
        if(record.status==='retired')fail('成员已逻辑退役，不能复用');
        if(record.status==='running'&&record.dispatchId===input.dispatchId&&record.dispatchCheckId===input.checkId)return persist();
        if(!record.pending||record.pending.checkId!==input.checkId)fail('派工检查凭据不匹配；不得绕过check');
        if(!agentPath)fail('native成功后必须先登记实际agentPath，再记录start');
        if(record.preSpawn&&(!bound||member.status!=='active'))fail('首次native成功后必须执行bind-agent登记真实绑定');
        if(record.usedDispatchIds.includes(input.dispatchId))fail('dispatchId已经用过；新派工必须使用永久唯一的新dispatchId');
        record.usedDispatchIds.push(input.dispatchId);
        Object.assign(record,{status:'running',agentPath,dispatchId:input.dispatchId,dispatchCheckId:input.checkId,startedAt:at});delete record.pending;delete record.preSpawn;
        return persist();
      }
      if(command==='cancel') {
        if(!record.pending||record.pending.checkId!==input.checkId)fail('派工检查凭据不匹配');
        delete record.pending;return persist();
      }
      if(command==='complete') {
        if(record.status==='retired')fail('成员已逻辑退役，不能重新完成／复用');
        if(record.pending)fail('派工尚未确认，必须先start或确认未派工后cancel');
        if(!['running','completed','untracked'].includes(record.status)||!agentPath)fail('没有可确认final的native派工');
        if(record.dispatchId&&record.dispatchId!==input.dispatchId)fail('final对应的派工dispatchId不匹配');
        const artifacts=path.join(dir,'artifacts');
        if(typeof input.handoffPath!=='string'||!path.isAbsolute(input.handoffPath)||!inside(artifacts,input.handoffPath))fail('交接必须是本团队artifacts内的绝对文件路径');
        await bounded(root,input.handoffPath);if(!(await fs.stat(input.handoffPath)).size)fail('交接文件不能为空');
        if(record.status==='completed')return persist();
        if(!record.usedDispatchIds.includes(input.dispatchId))record.usedDispatchIds.push(input.dispatchId);
        Object.assign(record,{status:'completed',agentPath,dispatchId:input.dispatchId,completedAt:at,handoffPath:input.handoffPath});return persist();
      }
      if(record.status==='retired')return persist();
      if(record.status==='running')fail('正在运行的成员不得退役；先等待真实final与交接');
      if(record.pending)fail('派工确认中不得退役');
      if(record.status!=='completed')fail('退役前需真实final与交接，不猜测未追踪成员状态');
      Object.assign(record,{status:'retired',retiredAt:at,reason:input.reason});return persist();
    });
  }};
}
