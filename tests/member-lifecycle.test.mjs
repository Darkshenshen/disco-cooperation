import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createStore } from '../src/store.mjs';
import { createMemberLifecycle } from '../src/member-lifecycle.mjs';
const exec=promisify(execFile);
const base=fileURLToPath(new URL('../../../work/teammode-ui-run/',import.meta.url));
async function fixture(t) {
  await fs.mkdir(base,{recursive:true});
  const root=await fs.mkdtemp(path.join(base,'lifecycle-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const workspace=path.join(root,'workspace'),teamId='team-one',conversationId='chat-one';
  const dir=path.join(workspace,'.omo','teams',teamId);await fs.mkdir(path.join(dir,'artifacts'),{recursive:true});
  const team={sessionId:teamId,teamName:'测试',members:[{id:'A',agentPath:null},{id:'B',agentPath:'/root/old'}],log:[],status:'archived'};
  const teamFile=path.join(dir,'team.json');await fs.writeFile(teamFile,JSON.stringify(team));
  const registryPath=path.join(root,'registry.json'),store=createStore({registryPath});await store.registerWorkspace(workspace);await store.bindConversation({workspace,teamId,conversationId});
  const scope={workspace,teamId,conversationId};let now=Date.parse('2026-12-04T00:00:00Z');
  const api=createMemberLifecycle({registryPath,now:()=>now});
  const handoffPath=path.join(dir,'artifacts','交接.md');await fs.writeFile(handoffPath,'目标、已完成验证、下一步');
  const input={...scope,memberId:'A'};
  const bind=async()=>{team.members[0].agentPath='/root/new';await fs.writeFile(teamFile,JSON.stringify(team));};
  const start=async()=>{const check=await api.run('check',input);await bind();return api.run('start',{...input,checkId:check.checkId,dispatchId:'dispatch-1',nativeSucceeded:true});};
  const complete=()=>api.run('complete',{...input,dispatchId:'dispatch-1',nativeFinalConfirmed:true,handoffPath});
  return {api,input,scope,dir,root,registryPath,teamFile,team,bind,start,complete,handoffPath,advance:ms=>now+=ms,store};
}
test('stock roster preallocates a pending path: explicit never-spawned evidence permits first dispatch only',async t=>{
  const f=await fixture(t),member=f.team.members[0];
  Object.assign(f.team,{schemaVersion:3,transport:'multi_agent_v2',status:'active'});
  Object.assign(member,{status:'pending',taskName:'new',agentPath:'/root/new'});
  f.team.log.push({event:'add-member',detail:'member A (ownership): test'});
  await fs.writeFile(f.teamFile,JSON.stringify(f.team));
  assert.equal((await f.api.run('check',f.input)).decision,'blocked_untracked');
  const check=await f.api.run('check',{...f.input,nativeNotSpawned:true});
  assert.equal(check.decision,'reuse');
  await assert.rejects(f.api.run('start',{...f.input,checkId:check.checkId,dispatchId:'first',nativeSucceeded:true}),/登记|绑定/);
  member.status='active';f.team.log.push({event:'bind-agent',detail:'member A -> agent /root/new'});
  await fs.writeFile(f.teamFile,JSON.stringify(f.team));
  await f.api.run('start',{...f.input,checkId:check.checkId,dispatchId:'first',nativeSucceeded:true});
  await assert.rejects(f.api.run('check',{...f.input,nativeNotSpawned:true}),/首次|绑定|运行/);
});

test('completion and handoff start the one hour idle clock; retired is terminal and team identity stays intact',async t=>{
  const f=await fixture(t);await f.start();const original=await fs.readFile(f.teamFile,'utf8');
  f.advance(7200000);assert.equal((await f.api.run('check',f.input)).decision,'blocked_running');
  await f.complete();f.advance(3599999);const check=await f.api.run('check',f.input);assert.equal(check.decision,'reuse');
  await f.api.run('cancel',{...f.input,checkId:check.checkId,nativeNotDispatched:true});f.advance(1);
  const result=await f.api.run('check',f.input);assert.equal(result.decision,'new_identity_required');assert.equal(result.reason,'idle_timeout');
  assert.equal((await f.api.run('check',f.input)).status,'retired');
  await assert.rejects(f.api.run('start',{...f.input,checkId:check.checkId,dispatchId:'dispatch-2',nativeSucceeded:true}),/退役/);
  assert.equal(await fs.readFile(f.teamFile,'utf8'),original);
});
test('only reliable host used/limit can retire for context; unknown is not inferred from history',async t=>{
  const f=await fixture(t);await f.start();await f.complete();
  for(const context of [undefined,{reliable:false,used:999,limit:100}]){
    const check=await f.api.run('check',{...f.input,context});assert.equal(check.context.status,'unknown');assert.equal(check.decision,'reuse');
    await f.api.run('cancel',{...f.input,checkId:check.checkId,nativeNotDispatched:true});
  }
  const high=await f.api.run('check',{...f.input,context:{source:'host',reliable:true,used:80,limit:100}});
  assert.equal(high.reason,'context_threshold');assert.equal(high.context.ratio,0.8);
});
test('running and in-flight dispatch cannot be retired, even with a high context report',async t=>{
  const f=await fixture(t);const check=await f.api.run('check',f.input);
  assert.equal((await f.api.run('check',f.input)).decision,'blocked_dispatch');
  await assert.rejects(f.api.run('retire',{...f.input,reason:'换阶段'}),/派工/);
  await f.bind();await f.api.run('start',{...f.input,checkId:check.checkId,dispatchId:'dispatch-1',nativeSucceeded:true});
  assert.equal((await f.api.run('check',{...f.input,context:{source:'host',reliable:true,used:99,limit:100}})).decision,'blocked_running');
  await assert.rejects(f.api.run('retire',{...f.input,reason:'换阶段'}),/运行/);
});
test('concurrent preflight checks issue one reservation, and cancel needs exact evidence and token',async t=>{
  const f=await fixture(t);const results=await Promise.all(Array.from({length:8},()=>f.api.run('check',f.input)));
  assert.equal(results.filter(x=>x.decision==='reuse').length,1);assert.equal(results.filter(x=>x.decision==='blocked_dispatch').length,7);
  const check=results.find(x=>x.checkId);
  await assert.rejects(f.api.run('cancel',{...f.input,checkId:check.checkId}),/未派工/);
  await assert.rejects(f.api.run('cancel',{...f.input,checkId:'wrong',nativeNotDispatched:true}),/凭据/);
  await f.api.run('cancel',{...f.input,checkId:check.checkId,nativeNotDispatched:true});
  assert.equal((await f.api.run('check',f.input)).decision,'reuse');
});
test('untracked existing agents need actual final evidence; repeated completion cannot reset idle time',async t=>{
  const f=await fixture(t),input={...f.input,memberId:'B'};
  assert.equal((await f.api.run('check',input)).decision,'blocked_untracked');
  await assert.rejects(f.api.run('complete',{...input,dispatchId:'legacy',handoffPath:f.handoffPath}),/final/);
  const completed=await f.api.run('complete',{...input,dispatchId:'legacy',nativeFinalConfirmed:true,handoffPath:f.handoffPath});
  f.advance(3600000);
  const again=await f.api.run('complete',{...input,dispatchId:'legacy',nativeFinalConfirmed:true,handoffPath:f.handoffPath});
  assert.equal(again.completedAt,completed.completedAt);assert.equal((await f.api.run('check',input)).reason,'idle_timeout');
});
test('rejects other conversations, unknown members, traversal and unregistered workspaces before state creation',async t=>{
  const f=await fixture(t);
  for(const override of [{conversationId:'other'},{memberId:'leader'},{memberId:'team-old:A'},{teamId:'../team-one'},{workspace:f.root}])await assert.rejects(f.api.run('check',{...f.input,...override}));
  await assert.rejects(fs.stat(path.join(f.dir,'member-lifecycle.json')),/ENOENT/);
});
test('validates metrics, final identity and handoff boundaries; does not accept caller time or unknown fields',async t=>{
  const f=await fixture(t);
  for(const context of [{source:'guess',reliable:true,used:80,limit:100},{source:'host',reliable:true,used:-1,limit:100},{source:'host',reliable:true,used:80,limit:0}])await assert.rejects(f.api.run('check',{...f.input,context}),/上下文/);
  await assert.rejects(f.api.run('check',{...f.input,now:0}),/字段/);
  await f.start();await assert.rejects(f.api.run('complete',{...f.input,dispatchId:'wrong',nativeFinalConfirmed:true,handoffPath:f.handoffPath}),/派工/);
  const outside=path.join(f.root,'outside.md');await fs.writeFile(outside,'outside');
  await assert.rejects(f.api.run('complete',{...f.input,dispatchId:'dispatch-1',nativeFinalConfirmed:true,handoffPath:outside}),/交接/);
});
test('refuses hard-linked lifecycle state and corrupted identity without overwriting',async t=>{
  const f=await fixture(t);await f.start();await f.complete();const file=path.join(f.dir,'member-lifecycle.json');
  const linked=path.join(f.root,'linked.json');await fs.link(file,linked);
  await assert.rejects(f.api.run('check',f.input),/链接/);await fs.unlink(linked);
  const original=await fs.readFile(file,'utf8'),bad=JSON.parse(original);bad.conversationId='other';await fs.writeFile(file,JSON.stringify(bad));
  await assert.rejects(f.api.run('check',f.input),/状态/);assert.equal(JSON.parse(await fs.readFile(file,'utf8')).conversationId,'other');
});
test('same conversation replacement generation retains old lifecycle and namespaced history',async t=>{
  const f=await fixture(t);await f.start();await f.complete();await f.api.run('retire',{...f.input,reason:'用户要求新阶段'});
  const old=await fs.readFile(path.join(f.dir,'member-lifecycle.json'),'utf8');
  const next=path.join(f.input.workspace,'.omo','teams','team-two');await fs.mkdir(next);await fs.writeFile(path.join(next,'team.json'),JSON.stringify({sessionId:'team-two',teamName:'新代',members:[{id:'A2'}],log:[]}));
  await f.store.bindConversation({...f.scope,teamId:'team-two'});
  assert.equal((await f.api.run('check',{...f.scope,teamId:'team-two',memberId:'A2'})).decision,'reuse');
  assert.equal(await fs.readFile(path.join(f.dir,'member-lifecycle.json'),'utf8'),old);
  assert.ok((await f.store.getConversationSnapshot({...f.scope,teamId:'team-two'})).members.some(m=>m.id==='team-one:A'));
});
test('CLI requires absolute JSON input, refuses duplicate flags, and exits nonzero for a blocked dispatch',async t=>{
  const f=await fixture(t),script=fileURLToPath(new URL('../scripts/member-lifecycle.mjs',import.meta.url)),input=path.join(f.root,'input.json');await fs.writeFile(input,JSON.stringify(f.input));
  const args=[script,'check','--registry',f.registryPath,'--input',input];
  const result=await exec(process.execPath,args);assert.equal(JSON.parse(result.stdout).decision,'reuse');
  await assert.rejects(exec(process.execPath,args),e=>e.code===2 && JSON.parse(e.stdout).decision==='blocked_dispatch');
  await assert.rejects(exec(process.execPath,[...args,'--input',input]),/重复/);
  await assert.rejects(exec(process.execPath,[script,'check','--input','relative.json']),/绝对路径/);
});
test('dispatch IDs are permanently consumed; delayed old final cannot complete a later dispatch',async t=>{
  const f=await fixture(t);await f.start();await f.complete();
  const check2=await f.api.run('check',f.input);await f.api.run('start',{...f.input,checkId:check2.checkId,dispatchId:'dispatch-2',nativeSucceeded:true});
  await f.api.run('complete',{...f.input,dispatchId:'dispatch-2',nativeFinalConfirmed:true,handoffPath:f.handoffPath});
  const check3=await f.api.run('check',f.input);
  await assert.rejects(f.api.run('start',{...f.input,checkId:check3.checkId,dispatchId:'dispatch-1',nativeSucceeded:true}),/用过/);
  await f.api.run('start',{...f.input,checkId:check3.checkId,dispatchId:'dispatch-3',nativeSucceeded:true});
  await assert.rejects(f.complete(),/不匹配/);
  assert.equal((await f.api.run('check',f.input)).decision,'blocked_running');
});
test('clock rollback fails closed for check, start and complete, without consuming state',async t=>{
  const f=await fixture(t);const check=await f.api.run('check',f.input);await f.bind();f.advance(-1);
  await assert.rejects(f.api.run('start',{...f.input,checkId:check.checkId,dispatchId:'dispatch-1',nativeSucceeded:true}),/时钟/);
  f.advance(1);await f.api.run('start',{...f.input,checkId:check.checkId,dispatchId:'dispatch-1',nativeSucceeded:true});
  f.advance(-1);await assert.rejects(f.complete(),/时钟/);f.advance(1);await f.complete();
  f.advance(-1);await assert.rejects(f.api.run('check',f.input),/时钟/);
});
test('first untracked observation anchors legacy identity and prevents later roster reassignment',async t=>{
  const f=await fixture(t),input={...f.input,memberId:'B'};assert.equal((await f.api.run('check',input)).decision,'blocked_untracked');
  f.team.members[1].agentPath='/root/other';await fs.writeFile(f.teamFile,JSON.stringify(f.team));
  await assert.rejects(f.api.run('complete',{...input,dispatchId:'legacy',nativeFinalConfirmed:true,handoffPath:f.handoffPath}),/身份发生变化/);
});
test('retired native identity cannot be rebound under a new member ID or conversation team generation',async t=>{
  const f=await fixture(t);await f.start();await f.complete();await f.api.run('retire',{...f.input,reason:'下一代'});
  const next=path.join(f.input.workspace,'.omo','teams','team-two');await fs.mkdir(next);
  await fs.writeFile(path.join(next,'team.json'),JSON.stringify({sessionId:'team-two',teamName:'新代',members:[{id:'A2',agentPath:'/root/new'}],log:[]}));
  await f.store.bindConversation({...f.scope,teamId:'team-two'});
  const alias={...f.scope,teamId:'team-two',memberId:'A2'};
  await assert.rejects(f.api.run('check',alias),/身份.*复用/);
  await assert.rejects(f.api.run('complete',{...alias,dispatchId:'legacy-alias',nativeFinalConfirmed:true,handoffPath:f.handoffPath}),/身份.*复用/);
  await assert.rejects(fs.stat(path.join(next,'member-lifecycle.json')),/ENOENT/);
  f.team.members.push({id:'C',agentPath:'/root/new'});await fs.writeFile(f.teamFile,JSON.stringify(f.team));
  await assert.rejects(f.api.run('check',{...f.input,memberId:'C'}),/身份.*复用/);
});
test('alias check cannot race an existing member retirement across conversation teams',async t=>{
  const f=await fixture(t);await f.start();await f.complete();
  const next=path.join(f.input.workspace,'.omo','teams','team-two');await fs.mkdir(next);
  await fs.writeFile(path.join(next,'team.json'),JSON.stringify({sessionId:'team-two',teamName:'新代',members:[{id:'A2',agentPath:'/root/new'}],log:[]}));
  await f.store.bindConversation({...f.scope,teamId:'team-two'});
  const result=await Promise.allSettled([f.api.run('retire',{...f.input,reason:'下一代'}),f.api.run('check',{...f.scope,teamId:'team-two',memberId:'A2'})]);
  assert.equal(result[0].status,'fulfilled');assert.equal(result[0].value.status,'retired');assert.equal(result[1].status,'rejected');
});
test('native paths in another conversation are independent and never scanned as retired aliases',async t=>{
  const f=await fixture(t);await f.start();await f.complete();await f.api.run('retire',{...f.input,reason:'当前会话结束'});
  const other=path.join(f.input.workspace,'.omo','teams','team-other');await fs.mkdir(path.join(other,'artifacts'),{recursive:true});
  await fs.writeFile(path.join(other,'team.json'),JSON.stringify({sessionId:'team-other',teamName:'其他聊天',members:[{id:'A',agentPath:'/root/new'}],log:[]}));
  const scope={...f.scope,teamId:'team-other',conversationId:'chat-other'};await f.store.bindConversation(scope);
  const handoffPath=path.join(other,'artifacts','handoff.md');await fs.writeFile(handoffPath,'其他聊天独立交接');
  const input={...scope,memberId:'A'};assert.equal((await f.api.run('check',input)).decision,'blocked_untracked');
  await f.api.run('complete',{...input,dispatchId:'other-final',nativeFinalConfirmed:true,handoffPath});
  assert.equal((await f.api.run('check',input)).decision,'reuse');
});
