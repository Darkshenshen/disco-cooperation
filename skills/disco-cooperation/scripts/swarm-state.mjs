import fs from 'node:fs/promises';
import path from 'node:path';
import { createStore } from './session.mjs';
import { fail,object,text,id,bounded,relative,overlaps,digestFile,digest,atomic,locked } from './swarm-files.mjs';
const fields={init:['goal'],'add-task':['taskId','title','ownerId','writeScopes','dependencies','acceptance'],status:[],board:[],reserve:['taskId','checkId','dispatchId'],'dispatch-confirm':['taskId','dispatchId','nativeSucceeded'],'dispatch-cancel':['taskId','dispatchId','nativeNotDispatched'],submit:['communicationException','taskId','dispatchId','submissionId','files','evidence'],accept:['taskId','submissionId','evidence'],reject:['taskId','submissionId','evidence'],block:['taskId','reason'],unblock:['taskId'],'cancel-task':['taskId','reason'],post:['postId','to','text'],'post-result':['postId','recipientId','outcome','evidence']};
const states=['pending','reserved','running','submitted','needs-changes','accepted','cancelled'];
fields.reassign=['taskId','ownerId','reason'];
const unique=x=>Array.isArray(x)&&new Set(x).size===x.length;
const timestamp=x=>typeof x==='string'&&Number.isFinite(Date.parse(x));
function validateInput(command,input) {
  if(!Object.hasOwn(fields,command)||!object(input))fail('未知 Swarm 命令或输入');
  if(Object.keys(input).some(k=>!['workspace','teamId','conversationId','actorId',...fields[command]].includes(k)))fail('存在未知输入字段');
  if(!id(input.actorId))fail('actorId 必须是当前名册身份');
  for(const key of ['taskId','dispatchId','submissionId','postId','ownerId','recipientId'])if(input[key]!==undefined&&!id(input[key]))fail(`${key} 格式无效`);
}
function validateState(s,input) {
  if(!object(s)||s.schemaVersion!==1||s.teamId!==input.teamId||s.conversationId!==input.conversationId||!text(s.goal)||!timestamp(s.updatedAt)||!Array.isArray(s.tasks)||!Array.isArray(s.posts)||!Array.isArray(s.events))fail('Swarm 状态身份或格式损坏');
  const taskIds=new Set(),dispatchIds=new Set(),submissionIds=new Set();
  for(const t of s.tasks){
    if(!object(t)||!id(t.taskId)||taskIds.has(t.taskId)||!id(t.ownerId)||!text(t.title)||!text(t.acceptance)||!states.includes(t.status)||!unique(t.dependencies)||!t.dependencies.every(id)||!unique(t.writeScopes)||!t.writeScopes.every(x=>relative(x)===x)||!Array.isArray(t.dispatches)||!Array.isArray(t.submissions)||!Array.isArray(t.reviews))fail('任务状态损坏');taskIds.add(t.taskId);
    for(const d of t.dispatches){if(!object(d)||!id(d.dispatchId)||dispatchIds.has(d.dispatchId)||!text(d.checkId)||!Array.isArray(d.dependencies)||!['reserved','confirmed','cancelled'].includes(d.outcome)||d.final&&(!object(d.final)||!timestamp(d.final.completedAt)||!text(d.final.handoffPath)||d.outcome!=='confirmed'))fail('派工状态损坏');dispatchIds.add(d.dispatchId);}
    if(t.dispatch&&!t.dispatches.some(d=>JSON.stringify(d)===JSON.stringify(t.dispatch)))fail('当前派工状态损坏');
    for(const sub of t.submissions){if(!object(sub)||!id(sub.submissionId)||submissionIds.has(sub.submissionId)||!Array.isArray(sub.files)||!sub.files.length||!sub.files.every(f=>object(f)&&relative(f.path)===f.path&&/^[a-f0-9]{64}$/u.test(f.sha256)&&Number.isSafeInteger(f.size)&&f.size>=0)||sub.digest!==digest(sub.files)||!text(sub.evidence))fail('交付状态损坏');submissionIds.add(sub.submissionId);}
    if(t.submission&&!t.submissions.some(sub=>JSON.stringify(sub)===JSON.stringify(t.submission)))fail('当前交付状态损坏');
    if(['reserved','running','submitted','accepted'].includes(t.status)&&!t.dispatch)fail('缺少派工状态');
    if(['submitted','accepted'].includes(t.status)&&!t.submission)fail('缺少交付状态');
    if(t.status==='accepted'&&(!object(t.approval)||t.approval.submissionId!==t.submission.submissionId||t.approval.digest!==t.submission.digest||t.approval.actorId===t.ownerId))fail('验收状态损坏');
  }
  for(const task of s.tasks)for(const d of task.dispatches)if(d.postStart!==undefined&&(!Number.isSafeInteger(d.postStart)||d.postStart<0||d.postStart>s.posts.length))fail('派工消息范围损坏');
  const visiting=new Set(),visited=new Set();const visit=t=>{if(visiting.has(t.taskId))fail('循环依赖状态损坏');if(visited.has(t.taskId))return;visiting.add(t.taskId);for(const dep of t.dependencies){const next=s.tasks.find(x=>x.taskId===dep);if(!next)fail('依赖任务不存在');visit(next);}visiting.delete(t.taskId);visited.add(t.taskId);};s.tasks.forEach(visit);
  const posts=new Set();for(const p of s.posts){if(!object(p)||!id(p.postId)||posts.has(p.postId)||!id(p.actorId)||!text(p.text)||!unique(p.to)||!p.to.every(id)||!object(p.deliveries)||!p.to.every(to=>object(p.deliveries[to])&&['pending','delivered','failed','unknown'].includes(p.deliveries[to].outcome)&&Array.isArray(p.deliveries[to].history)))fail('公共帖子状态损坏');posts.add(p.postId);}
  if(!s.events.every((e,i)=>object(e)&&e.id===`swarm-${i+1}`&&timestamp(e.at)&&text(e.text)&&id(e.from)&&Array.isArray(e.to)))fail('公共事件状态损坏');
}
async function refresh(root,state) {
  for(const t of state.tasks){if(!['submitted','accepted'].includes(t.status))continue;let valid=true;
    try{for(const f of t.submission.files)if(JSON.stringify(await digestFile(root,f.path))!==JSON.stringify(f)){valid=false;break;}}catch{valid=false;}
    if(!valid){t.invalidated='实际文件摘要变化或文件不可读';t.status='needs-changes';delete t.approval;}}
  for(let changed=true;changed;){changed=false;for(const t of state.tasks){if(!t.dispatch||t.status==='cancelled'||t.invalidated)continue;
    if(t.dispatch.dependencies.some(d=>{const dep=state.tasks.find(x=>x.taskId===d.taskId);return dep?.status!=='accepted'||dep.submission?.submissionId!==d.submissionId||dep.submission?.digest!==d.digest;})){t.invalidated='依赖验收失效或交付版本变化';if(['submitted','accepted'].includes(t.status))t.status='needs-changes';delete t.approval;changed=true;}}}
}
async function lifecycle(root,dir,scope,owner,team) {
  const file=path.join(dir,'member-lifecycle.json');if(!await bounded(root,file,{optional:true}))fail('缺少真实生命周期凭据');
  const s=JSON.parse(await fs.readFile(file,'utf8'));
  if(s.schemaVersion!==1||s.teamId!==scope.teamId||s.conversationId!==scope.conversationId||!Array.isArray(s.members)||new Set(s.members.map(x=>x.memberId)).size!==s.members.length)fail('生命周期状态损坏');
  const m=s.members.find(x=>x.memberId===owner),roster=team.members.find(x=>x.id===owner);
  if(!m||!roster||m.agentPath!==(roster.agentPath??null)||!['ready','untracked','running','completed','retired'].includes(m.status)||!unique(m.usedDispatchIds)||!m.usedDispatchIds.every(text)||!timestamp(m.lastObservedAt))fail('生命周期身份或状态损坏');return m;
}

// Durable protocol assertions, not a native scheduler or a security sandbox.
export function createSwarmState({now=Date.now}={}) {
  const store=createStore();return {async run(command,input){
    validateInput(command,input);const scoped=await store.listConversation(input),root=scoped.teams[0].workspace;
    const dir=path.join(root,'.codex-swarm','teams',input.teamId),file=path.join(dir,'swarm-state.json');
    // Share the lifecycle lock, never nest a lifecycle.run inside it. Bridge
    // steps verify durable credentials; no two-file transaction is pretended.
    return locked(root,path.join(root,'.codex-swarm','conversations',`${input.conversationId}.member-lifecycle.lock`),async()=>{
      await store.listConversation(input);await bounded(root,path.join(dir,'team.json'));
      const team=JSON.parse((await fs.readFile(path.join(dir,'team.json'),'utf8')).replace(/^\uFEFF/,''));
      const actor=input.actorId,roster=new Set(['leader',...team.members.map(x=>x.id)]);if(!roster.has(actor))fail('actorId 必须来自当前团队名册');
      const leader=()=>{if(actor!=='leader')fail('此操作仅协调者 leader 可执行');};
      const at=new Date(now()).toISOString();let state;
      if(await bounded(root,file,{optional:true})){state=JSON.parse(await fs.readFile(file,'utf8'));validateState(state,input);if(Date.parse(at)<Date.parse(state.updatedAt))fail('本地时钟回拨');}
      else {if(command!=='init')fail('先 init 创建 Swarm 计划');leader();if(!text(input.goal))fail('缺少计划目标');state={schemaVersion:1,teamId:input.teamId,conversationId:input.conversationId,goal:input.goal,updatedAt:at,tasks:[],posts:[],events:[]};}
      await refresh(root,state);
      const event=(type,body,to=[],postId)=>state.events.push({...(postId?{postId}:{}),id:`swarm-${state.events.length+1}`,seq:state.events.length+1,at,type,from:actor,to,text:body});
      const save=async result=>{state.updatedAt=at;validateState(state,input);await bounded(root,file,{optional:true});await atomic(file,state);return result;};
      if(command==='status')return {...state,tasks:state.tasks.map(t=>({...t,effectiveStatus:t.invalidated?'needs-changes':t.status}))};
      if(command==='board')return {
        posts:state.posts,
        contacts:team.members.map(({id,role,agentPath})=>({id,role,agentPath,running:state.tasks.some(t=>t.ownerId===id&&t.status==='running')})),
      };
      if(command==='init'){leader();if(state.goal!==input.goal)fail('计划已存在且目标冲突');return save(state);}
      if(command==='add-task'){
        leader();if(!id(input.taskId)||!text(input.title)||!text(input.acceptance)||!roster.has(input.ownerId)||input.ownerId==='leader')fail('任务需标题、验收条件及唯一名册成员负责人');
        if(!unique(input.writeScopes)||!input.writeScopes.length||!unique(input.dependencies)||!input.dependencies.every(id))fail('范围和依赖必须是不重复的数组，至少声明一个交付范围');
        const scopes=input.writeScopes.map(relative);
        for(const scope of scopes){const target=path.join(root,scope);let stat;try{stat=await fs.lstat(target);}catch(e){if(e.code!=='ENOENT')throw e;}await bounded(root,target,{optional:true,directory:stat?.isDirectory()??false});}
        if(input.dependencies.some(d=>d===input.taskId||!state.tasks.some(t=>t.taskId===d)))fail('依赖必须是已存在任务，禁止循环依赖');
        const definition={taskId:input.taskId,title:input.title,ownerId:input.ownerId,writeScopes:scopes,dependencies:input.dependencies,acceptance:input.acceptance};
        const existing=state.tasks.find(t=>t.taskId===input.taskId);if(existing){if(Object.keys(definition).some(k=>JSON.stringify(existing[k])!==JSON.stringify(definition[k])))fail('任务 ID 已存在且定义冲突');return existing;}
        const task={...definition,status:'pending',dispatches:[],submissions:[],reviews:[]};state.tasks.push(task);event('assignment',`任务 ${task.taskId}：${task.title}；负责人 ${task.ownerId}`,[task.ownerId]);return save(task);
      }
      if(command==='post'){
        if(!id(input.postId)||!text(input.text)||!unique(input.to)||!input.to.length||!input.to.every(x=>roster.has(x)))fail('公共帖子需正文及当前名册收件人');
        const old=state.posts.find(p=>p.postId===input.postId);if(old){if(old.actorId!==actor||old.text!==input.text||JSON.stringify(old.to)!==JSON.stringify(input.to))fail('帖子 ID 重复且内容冲突');return old;}
        const post={postId:input.postId,actorId:actor,text:input.text,to:input.to,at,deliveries:Object.fromEntries(input.to.map(to=>[to,{outcome:'pending',history:[]}]))};state.posts.push(post);return save(post);
      }
      if(command==='post-result'){
        const post=state.posts.find(p=>p.postId===input.postId);if(!post||post.actorId!==actor)fail('只有帖子作者可登记投递结果');
        if(!post.to.includes(input.recipientId)||!['delivered','failed','unknown'].includes(input.outcome)||!text(input.evidence))fail('投递结果需实际收件人与证据');
        const delivery=post.deliveries[input.recipientId];if(delivery.outcome===input.outcome&&delivery.history.at(-1)?.evidence===input.evidence)return post;
        if(delivery.outcome==='delivered')fail('已确认投递不可撤销或重复登记');
        delivery.outcome=input.outcome;delivery.history.push({at,outcome:input.outcome,evidence:input.evidence});if(input.outcome==='delivered')event('message',post.text,[input.recipientId],post.postId);return save(post);
      }
      const task=state.tasks.find(t=>t.taskId===input.taskId);if(!task)fail('任务不存在');
      const owned=()=>{if(actor!==task.ownerId)fail('只有任务负责人可提交');};const life=()=>lifecycle(root,dir,input,task.ownerId,team);
      const matches=m=>m.dispatchId===task.dispatch?.dispatchId&&m.dispatchCheckId===task.dispatch?.checkId&&m.usedDispatchIds.includes(m.dispatchId);
      const rememberFinal=(t,m)=>{t.dispatch.final={completedAt:m.completedAt,handoffPath:m.handoffPath};t.dispatches[t.dispatches.length-1]=t.dispatch;};
      const ended=async()=>{
        if(task.dispatch?.final)return task.dispatch.final;
        const m=await life();if(!matches(m)||!['completed','retired'].includes(m.status)||m.pending||!timestamp(m.completedAt)||!text(m.handoffPath))fail('需对应生命周期真实 final 与交接 complete');rememberFinal(task,m);return m;
      };
      if(command==='reserve'){
        leader();if(!id(input.dispatchId)||!text(input.checkId))fail('缺少派工凭据');
        if(task.dispatch?.dispatchId===input.dispatchId&&task.dispatch.checkId===input.checkId&&task.status==='reserved'){
          const pending=await life();if(pending.pending?.checkId!==input.checkId||!['ready','completed'].includes(pending.status))fail('生命周期凭据已变化：核查后恢复 dispatch-confirm 或 dispatch-cancel，不得重发原生任务');
          return {...task,dispatchAuthorized:false};
        }
        if(task.status==='running'&&task.invalidated){const previous=await life();if(matches(previous)&&previous.status==='completed')task.status='needs-changes';}
        if(!['pending','needs-changes'].includes(task.status)||task.blocked)fail('任务不可派工或已阻塞');
        if(task.dependencies.some(d=>state.tasks.find(t=>t.taskId===d)?.status!=='accepted'))fail('依赖尚未验收或已失效');
        if(state.tasks.some(t=>t.dispatches.some(d=>d.dispatchId===input.dispatchId)))fail('派工 ID 已使用');
        const index=JSON.parse(await fs.readFile(path.join(root,'.codex-swarm','conversations',`${input.conversationId}.json`),'utf8'));
        const all=[...state.tasks];for(const teamId of index.teamIds.filter(x=>x!==input.teamId)){const other=path.join(root,'.codex-swarm','teams',teamId,'swarm-state.json');if(await bounded(root,other,{optional:true})){const s=JSON.parse(await fs.readFile(other,'utf8'));validateState(s,{...input,teamId});all.push(...s.tasks);}}
        for(const other of all){
          if(other===task)continue;
          let holds=['reserved','running','submitted'].includes(other.status);
          if(!holds&&other.dispatch?.outcome==='confirmed'){
            if(state.tasks.includes(other)){const active=await lifecycle(root,dir,input,other.ownerId,team);holds=active.status==='running'&&active.dispatchId===other.dispatch.dispatchId;if(active.dispatchId===other.dispatch.dispatchId&&active.dispatchCheckId===other.dispatch.checkId&&['completed','retired'].includes(active.status)&&timestamp(active.completedAt)&&text(active.handoffPath))rememberFinal(other,active);}
            else holds=other.status==='needs-changes'&&!other.dispatch.final; // conservative until historical final is verified
          }
          if(!holds)continue;if(other.ownerId===task.ownerId&&state.tasks.includes(other))fail('负责人仍有未结束任务');if(other.writeScopes.some(a=>task.writeScopes.some(b=>overlaps(a,b))))fail('并发可写范围冲突');
        }
        const m=await life();if(!['ready','completed'].includes(m.status)||m.pending?.checkId!==input.checkId||m.usedDispatchIds.includes(input.dispatchId))fail('生命周期派工凭据无效、已运行或已退役');
        if(task.dispatch?.outcome==='confirmed'&&!task.dispatch.final&&(!matches(m)||m.status!=='completed'))fail('旧派工尚无对应真实 final');
        const dispatch={postStart:state.posts.length,dispatchId:input.dispatchId,ownerId:task.ownerId,checkId:input.checkId,outcome:'reserved',at,dependencies:task.dependencies.map(d=>{const dep=state.tasks.find(t=>t.taskId===d);return {taskId:d,submissionId:dep.submission.submissionId,digest:dep.submission.digest};})};
        for(const scope of task.writeScopes){const target=path.join(root,scope);let stat;try{stat=await fs.lstat(target);}catch(e){if(e.code!=='ENOENT')throw e;}await bounded(root,target,{optional:true,directory:stat?.isDirectory()??false});}
        task.dispatch=dispatch;task.dispatches.push(dispatch);task.status='reserved';delete task.invalidated;delete task.approval;return save({...task,dispatchAuthorized:true,brief:task.title+'\n验收要求：'+task.acceptance+'\n提交前读 board，向协作成员直发中文方案或问题，收到后答复。每条消息执行 post → send_message → post-result。'});
      }
      if(command==='dispatch-confirm'){
        leader();if(input.nativeSucceeded!==true)fail('只登记原生派工真实成功');if(task.dispatch?.dispatchId!==input.dispatchId||task.dispatch.outcome==='cancelled')fail('派工凭据不匹配');
        const m=await life();if(!matches(m)||!['running','completed'].includes(m.status))fail('生命周期 start 凭据不匹配');if(task.dispatch.outcome==='confirmed')return task;
        task.dispatch.outcome='confirmed';task.dispatches[task.dispatches.length-1]=task.dispatch;task.status='running';event('assignment',`任务 ${task.taskId} 已确认原生派工 ${input.dispatchId}`,[task.ownerId]);return save(task);
      }
      if(command==='dispatch-cancel'){
        leader();if(input.nativeNotDispatched!==true)fail('必须确认原生未派工；结果未知不可取消');if(task.dispatch?.dispatchId!==input.dispatchId)fail('派工凭据不匹配');if(task.dispatch.outcome==='cancelled')return task;if(task.status!=='reserved')fail('仅可取消未确认派工');
        const m=await life();if(m.pending||m.status==='running'||m.usedDispatchIds.includes(input.dispatchId))fail('先通过生命周期 cancel 释放确实未发送的凭据');
        task.dispatch.outcome='cancelled';task.dispatches[task.dispatches.length-1]=task.dispatch;task.status=task.submission?'needs-changes':'pending';return save(task);
      }
      if(command==='submit'){
        owned();if(!id(input.submissionId)||!text(input.evidence)||!unique(input.files)||!input.files.length)fail('交付需版本 ID、文件与验证证据');if(task.dispatch?.dispatchId!==input.dispatchId||task.dispatch.outcome!=='confirmed'||task.invalidated)fail('交付派工无效或依赖失效');
        const m=await life();if(!matches(m)||!['running','completed'].includes(m.status))fail('生命周期派工不匹配');
        const files=[];for(const value of input.files){const name=relative(value);if(!task.writeScopes.some(s=>name.toLowerCase()===s.toLowerCase()||name.toLowerCase().startsWith(`${s.toLowerCase()}/`)))fail('交付文件不在任务可写范围');files.push(await digestFile(root,name));}files.sort((a,b)=>a.path.localeCompare(b.path));
        const old=state.tasks.flatMap(t=>t.submissions).find(s=>s.submissionId===input.submissionId);if(old){if(task.submission?.submissionId!==input.submissionId||old.digest!==digest(files)||old.evidence!==input.evidence||old.communicationException!==input.communicationException||old.dispatchId!==input.dispatchId)fail('交付版本 ID 重复或实际摘要冲突');return task;}
        if(task.status!=='running')fail('必须新派工执行后再提交交付');
        // Scope by append position, not wall time. Retries and old receipts cannot
        // satisfy a later dispatch. Pre-upgrade dispatches have no boundary.
        if(input.communicationException!==undefined&&!text(input.communicationException))fail('通信例外需明确说明原因');
        if(task.dispatch.postStart!==undefined){
          const posts=state.posts.slice(task.dispatch.postStart);
          const peerRequired=state.tasks.some(t=>t.ownerId!==actor&&t.status==='running')||
            posts.some(p=>p.actorId!==actor&&p.actorId!=='leader'&&p.deliveries[actor]?.outcome==='delivered');
          const sent=posts.some(p=>p.actorId===actor&&p.to.some(to=>to!==actor&&(!peerRequired||to!=='leader')&&p.deliveries[to].outcome==='delivered'));
          if(!sent&&!input.communicationException)fail('缺少本轮成员直发回执。读 board，向'+(peerRequired?'协作成员':'协作成员或主协调者')+'发送具体方案、问题或答复，执行 post → 原生 send_message → post-result。确实无法通信时填写 communicationException 说明原因。');
        }
        if(input.communicationException)event('blocker','任务 '+task.taskId+' 通信例外：'+input.communicationException,['leader']);
        const submission={...(input.communicationException?{communicationException:input.communicationException}:{}),submissionId:input.submissionId,ownerId:task.ownerId,dispatchId:input.dispatchId,files,digest:digest(files),evidence:input.evidence,at};task.submission=submission;task.submissions.push(submission);task.status='submitted';event('progress',`任务 ${task.taskId} 提交 ${input.submissionId}，等待独立验收`,['leader']);return save(task);
      }
      if(command==='accept'||command==='reject'){
        if(actor===task.ownerId)fail('必须由独立于负责人的成员验收');if(task.submission?.submissionId!==input.submissionId)fail('验收交付版本不匹配');if(!text(input.evidence))fail('验收需实际证据');if(task.invalidated)fail('交付摘要或依赖失效，需新派工返工');await ended();
        const previous=task.reviews.at(-1);if(previous?.decision===command&&previous.submissionId===input.submissionId&&previous.actorId===actor&&previous.evidence===input.evidence)return task;if(task.status!=='submitted')fail('交付不在待验收状态');
        const review={actorId:actor,submissionId:input.submissionId,digest:task.submission.digest,decision:command,evidence:input.evidence,at};task.reviews.push(review);task.status=command==='accept'?'accepted':'needs-changes';if(command==='accept')task.approval=review;else delete task.approval;
        event('verification',`任务 ${task.taskId} ${command==='accept'?'验收通过':'退回修改'}：${input.evidence}`,[task.ownerId]);return save(task);
      }
      leader();
      if(command==='reassign'){
        if(task.status==='running'&&task.invalidated){const previous=await life();if(matches(previous)&&['completed','retired'].includes(previous.status)&&timestamp(previous.completedAt)&&text(previous.handoffPath)&&!previous.pending)task.status='needs-changes';}
        if(!['pending','needs-changes'].includes(task.status))fail('当前任务状态不可改派，先结束原生运行与待确认派工');
        if(!id(input.ownerId)||input.ownerId==='leader'||input.ownerId===task.ownerId||!roster.has(input.ownerId)||!text(input.reason))fail('改派需新的名册负责人及原因');
        const old=await life();if(!['completed','retired'].includes(old.status)||old.pending)fail('旧负责人尚未完成或处于派工中');
        if(task.dispatch?.outcome==='confirmed'&&!task.dispatch.final&&!matches(old))fail('旧负责人交接不对应任务派工');
        const newMember=team.members.find(m=>m.id===input.ownerId);if(newMember.agentPath&&newMember.agentPath===old.agentPath)fail('不能把旧 native 身份重新绑定成新人');
        const lifeFile=path.join(dir,'member-lifecycle.json'),lifeState=JSON.parse(await fs.readFile(lifeFile,'utf8'));const next=lifeState.members.find(m=>m.memberId===input.ownerId);
        if(next&&(!['ready','completed'].includes(next.status)||next.pending))fail('新负责人生命周期未就绪或已退役');
        task.ownerHistory??=[];task.ownerHistory.push({ownerId:task.ownerId,replacedBy:input.ownerId,reason:input.reason,at});task.ownerId=input.ownerId;task.status='pending';delete task.dispatch;delete task.submission;delete task.approval;delete task.invalidated;
        event('assignment',`任务 ${task.taskId} 改派 ${input.ownerId}：${input.reason}`,[input.ownerId]);return save(task);
      }
      if(command==='block'){if(!text(input.reason))fail('阻塞需原因');task.blocked=input.reason;return save(task);}if(command==='unblock'){delete task.blocked;return save(task);}
      if(command==='cancel-task'){if(!text(input.reason))fail('取消任务需原因');if(task.status==='reserved')fail('先核查原生结果并取消派工资格');if(task.dispatch?.outcome==='confirmed')await ended();task.status='cancelled';task.cancelReason=input.reason;delete task.approval;return save(task);}fail('命令未处理');
    });
  }};
}
