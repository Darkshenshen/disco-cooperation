import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createStore } from '../src/store.mjs';
import { createMemberLifecycle } from '../src/member-lifecycle.mjs';
import { createSwarmState } from '../src/swarm-state.mjs';

async function fixture(t) {
  const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'swarm-')));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const workspace=path.join(root,'workspace'),teamId='team-test',conversationId='chat-test';
  const dir=path.join(workspace,'.omo','teams',teamId);await fs.mkdir(path.join(dir,'artifacts'),{recursive:true});
  const team={sessionId:teamId,teamName:'测试',members:[{id:'A',agentPath:'/root/a'},{id:'B',agentPath:'/root/b'}],log:[]};
  await fs.writeFile(path.join(dir,'team.json'),JSON.stringify(team));
  const registryPath=path.join(root,'registry.json'),store=createStore({registryPath});await store.registerWorkspace(workspace);await store.bindConversation({workspace,teamId,conversationId});
  const scope={workspace,teamId,conversationId},leader={...scope,actorId:'leader'};
  const handoffPath=path.join(dir,'artifacts','handoff.md');await fs.writeFile(handoffPath,'真实 final 与交接');
  let now=Date.now();const lifecycle=createMemberLifecycle({registryPath,now:()=>now});
  for(const memberId of ['A','B'])await lifecycle.run('complete',{...scope,memberId,dispatchId:`legacy-${memberId}`,nativeFinalConfirmed:true,handoffPath});
  const api=createSwarmState({registryPath,now:()=>now});const run=(command,input={})=>api.run(command,{...leader,...input});
  await run('init',{goal:'实现并验证'});
  const add=(taskId='one',ownerId='A',writeScopes=['src'],dependencies=[])=>run('add-task',{taskId,title:taskId,ownerId,writeScopes,dependencies,acceptance:'检查通过'});
  const reserve=async(taskId='one',memberId='A',dispatchId=`dispatch-${taskId}`)=>{
    const check=await lifecycle.run('check',{...scope,memberId});
    return run('reserve',{taskId,checkId:check.checkId,dispatchId});
  };
  const start=async(taskId='one',memberId='A',dispatchId=`dispatch-${taskId}`)=>{
    const task=await reserve(taskId,memberId,dispatchId);
    await lifecycle.run('start',{...scope,memberId,checkId:task.dispatch.checkId,dispatchId,nativeSucceeded:true});
    return run('dispatch-confirm',{taskId,dispatchId,nativeSucceeded:true});
  };
  const submit=async(taskId='one',memberId='A',submissionId=`submission-${taskId}`,dispatchId=`dispatch-${taskId}`)=>{
    await fs.mkdir(path.join(workspace,'src'),{recursive:true});await fs.writeFile(path.join(workspace,'src',`${taskId}.txt`),submissionId);
    const task=await run('submit',{actorId:memberId,taskId,dispatchId,submissionId,files:[`src/${taskId}.txt`],evidence:'实际测试通过'});
    await lifecycle.run('complete',{...scope,memberId,dispatchId,nativeFinalConfirmed:true,handoffPath});return task;
  };
  return {root,workspace,dir,registryPath,scope,run,api,leader,lifecycle,add,reserve,start,submit,handoffPath,advance:ms=>now+=ms};
}

test('scope and actors are validated; status is read-only and never acquires lifecycle dispatch',async t=>{
  const f=await fixture(t);const before=await fs.readFile(path.join(f.dir,'member-lifecycle.json'),'utf8');
  assert.equal((await f.run('status')).goal,'实现并验证');
  assert.equal(await fs.readFile(path.join(f.dir,'member-lifecycle.json'),'utf8'),before);
  await assert.rejects(f.run('status',{conversationId:'another'}));await assert.rejects(f.run('status',{actorId:'intruder'}));
});
test('dependency gate and concurrent reservations allow one dispatch and one scope writer',async t=>{
  const f=await fixture(t);await f.add();await f.add('two','B',['src/child']);await f.add('dependent','B',['other'],['one']);
  await assert.rejects(f.run('reserve',{taskId:'dependent',checkId:'fake',dispatchId:'bad'}),/依赖/);
  const check=await f.lifecycle.run('check',{...f.scope,memberId:'A'});
  const results=await Promise.allSettled(['d1','d2'].map(dispatchId=>f.run('reserve',{taskId:'one',checkId:check.checkId,dispatchId})));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  const checkB=await f.lifecycle.run('check',{...f.scope,memberId:'B'});
  await assert.rejects(f.run('reserve',{taskId:'two',checkId:checkB.checkId,dispatchId:'b'}),/范围|冲突/);
});
test('reserved unknown native results cannot be canceled without proof; confirm retries are idempotent',async t=>{
  const f=await fixture(t);await f.add();const task=await f.reserve();
  await assert.rejects(f.run('dispatch-cancel',{taskId:'one',dispatchId:'dispatch-one'}),/未派工/);
  await assert.rejects(f.run('dispatch-confirm',{taskId:'one',dispatchId:'dispatch-one',nativeSucceeded:true}),/生命周期/);
  await f.lifecycle.run('start',{...f.scope,memberId:'A',checkId:task.dispatch.checkId,dispatchId:'dispatch-one',nativeSucceeded:true});
  await f.run('dispatch-confirm',{taskId:'one',dispatchId:'dispatch-one',nativeSucceeded:true});
  assert.equal((await f.run('dispatch-confirm',{taskId:'one',dispatchId:'dispatch-one',nativeSucceeded:true})).status,'running');
});
test('independent acceptance binds exact files and invalidates accepted downstream transitively',async t=>{
  const f=await fixture(t);await f.add();await f.start();await f.submit();
  await assert.rejects(f.run('accept',{actorId:'A',taskId:'one',submissionId:'submission-one',evidence:'自验收'}),/独立|负责人/);
  await f.run('accept',{actorId:'B',taskId:'one',submissionId:'submission-one',evidence:'测试通过'});
  await f.add('two','B',['src/two.txt'],['one']);await f.start('two','B');await f.submit('two','B');
  await f.run('accept',{taskId:'two',submissionId:'submission-two',evidence:'复核通过'});
  await fs.writeFile(path.join(f.workspace,'src/one.txt'),'changed after approval');
  const state=await f.run('status');assert.equal(state.tasks.find(x=>x.taskId==='one').effectiveStatus,'needs-changes');
  assert.equal(state.tasks.find(x=>x.taskId==='two').effectiveStatus,'needs-changes');
  await assert.rejects(f.run('accept',{taskId:'one',submissionId:'submission-one',evidence:'旧文件'}),/摘要|失效/);
});
test('reject preserves review evidence and a new dispatch is required for corrected submission',async t=>{
  const f=await fixture(t);await f.add();await f.start();await f.submit();
  await f.run('reject',{actorId:'B',taskId:'one',submissionId:'submission-one',evidence:'实际失败日志'});
  await assert.rejects(f.run('submit',{actorId:'A',taskId:'one',dispatchId:'dispatch-one',submissionId:'new',files:['src/one.txt'],evidence:'修复'}),/执行|派工/);
  await f.start('one','A','retry');await f.submit('one','A','corrected','retry');
  await assert.rejects(f.run('accept',{taskId:'one',submissionId:'submission-one',evidence:'旧版'}),/版本/);
  const result=await f.run('accept',{taskId:'one',submissionId:'corrected',evidence:'复验通过'});assert.equal(result.status,'accepted');assert.equal(result.reviews[0].evidence,'实际失败日志');
});
test('retired lifecycle credentials cannot dispatch and read scope cannot traverse or link',async t=>{
  const f=await fixture(t);await f.add();await f.lifecycle.run('retire',{...f.scope,memberId:'A',reason:'换代'});
  await assert.rejects(f.run('reserve',{taskId:'one',checkId:'old',dispatchId:'bad'}),/生命周期|退役/);
  for(const [index,scope] of ['../escape','src/../outside','C:/outside','src/*','.omo'].entries())await assert.rejects(f.add(`bad-${index}`,'B',[scope]));
});
test('board separates durable posts from delivery; unknown is never a retry authorization',async t=>{
  const f=await fixture(t);const input={actorId:'A',postId:'p1',to:['B','leader'],text:'任务 one：请核对接口'};
  const post=await f.run('post',input);assert.equal(post.deliveries.B.outcome,'pending');
  await f.run('post-result',{actorId:'A',postId:'p1',recipientId:'B',outcome:'unknown',evidence:'工具结果未返回'});
  await assert.rejects(f.run('post-result',{actorId:'B',postId:'p1',recipientId:'B',outcome:'delivered',evidence:'猜测'}),/作者/);
  await f.run('post-result',{actorId:'A',postId:'p1',recipientId:'B',outcome:'delivered',evidence:'已核对原生成功记录'});
  await f.run('post',input);assert.equal((await f.run('board')).posts.length,1);
  await assert.rejects(f.run('post',{...input,text:'改写历史'}),/重复|冲突/);
});
test('retired owner can be reassigned without changing dependency IDs or losing prior reviews',async t=>{
  const f=await fixture(t);await f.add();await f.start();await f.submit();await f.run('reject',{actorId:'B',taskId:'one',submissionId:'submission-one',evidence:'需改进'});
  await f.add('two','B',['out'],['one']);await f.lifecycle.run('retire',{...f.scope,memberId:'A',reason:'换代'});
  const result=await f.run('reassign',{taskId:'one',ownerId:'B',reason:'原成员退役'});
  assert.equal(result.ownerId,'B');assert.equal(result.submission,undefined);assert.equal(result.reviews.length,1);assert.equal(result.submissions[0].ownerId,'A');
  assert.deepEqual((await f.run('status')).tasks.find(x=>x.taskId==='two').dependencies,['one']);
  await f.start('one','B','replacement');
  await assert.rejects(f.run('reassign',{taskId:'one',ownerId:'A',reason:'不应中途改派'}),/运行|派工|状态/);
});
test('stale submission cannot release write scopes while native member is still running',async t=>{
  const f=await fixture(t);await f.add();await f.start();await fs.mkdir(path.join(f.workspace,'src'));await fs.writeFile(path.join(f.workspace,'src/one.txt'),'before');
  await f.run('submit',{actorId:'A',taskId:'one',dispatchId:'dispatch-one',submissionId:'s1',files:['src/one.txt'],evidence:'提交'});
  await fs.writeFile(path.join(f.workspace,'src/one.txt'),'after');await f.add('two','B',['src']);
  const check=await f.lifecycle.run('check',{...f.scope,memberId:'B'});
  await assert.rejects(f.run('reserve',{taskId:'two',checkId:check.checkId,dispatchId:'b'}),/范围|冲突/);
});
test('confirmed messages are projected once into the existing snapshot, pending messages stay undelivered',async t=>{
  const f=await fixture(t),store=createStore({registryPath:f.registryPath});
  await f.run('post',{actorId:'A',postId:'visible',to:['B'],text:'可见消息'});
  assert.equal((await store.getConversationSnapshot(f.scope)).events.filter(e=>e.type==='message').length,0);
  const result={actorId:'A',postId:'visible',recipientId:'B',outcome:'delivered',evidence:'原生工具成功'};
  await f.run('post-result',result);await f.run('post-result',result);
  const messages=(await store.getConversationSnapshot(f.scope)).events.filter(e=>e.type==='message');assert.equal(messages.length,1);assert.equal(messages[0].text,'可见消息');
});
test('reservation replay is recovery-only and canceled lifecycle credentials cannot authorize native work',async t=>{
  const f=await fixture(t);await f.add();const task=await f.reserve();assert.equal(task.dispatchAuthorized,true);
  const replay={taskId:'one',dispatchId:'dispatch-one',checkId:task.dispatch.checkId};assert.equal((await f.run('reserve',replay)).dispatchAuthorized,false);
  await f.lifecycle.run('cancel',{...f.scope,memberId:'A',checkId:task.dispatch.checkId,nativeNotDispatched:true});
  await assert.rejects(f.run('reserve',replay),/凭据|恢复/);
  await f.run('dispatch-cancel',{taskId:'one',dispatchId:'dispatch-one',nativeNotDispatched:true});
});
test('state corruption and linked evidence fail closed, CLI validates flags and JSON path',async t=>{
  const f=await fixture(t);await f.add();await f.start();await fs.mkdir(path.join(f.workspace,'src'));await fs.writeFile(path.join(f.workspace,'src/a.txt'),'x');await fs.link(path.join(f.workspace,'src/a.txt'),path.join(f.root,'link.txt'));
  await assert.rejects(f.run('submit',{actorId:'A',taskId:'one',dispatchId:'dispatch-one',submissionId:'bad',files:['src/a.txt'],evidence:'link'}),/链接/);
  const file=path.join(f.dir,'swarm-state.json'),s=JSON.parse(await fs.readFile(file,'utf8'));s.tasks[0].dependencies=['one'];await fs.writeFile(file,JSON.stringify(s));
  await assert.rejects(f.run('status'),/循环|损坏/);assert.deepEqual(JSON.parse(await fs.readFile(file,'utf8')).tasks[0].dependencies,['one']);
  const script=fileURLToPath(new URL('../scripts/swarm.mjs',import.meta.url)),exec=promisify(execFile);
  await assert.rejects(exec(process.execPath,[script,'status','--input','relative.json']),/绝对路径/);
  await assert.rejects(exec(process.execPath,[script,'status','--input',file,'--input',file]),/重复/);
});
test('every task declares a writable deliverable scope including research reports',async t=>{
  const f=await fixture(t);await assert.rejects(f.add('readonly','A',[]),/范围|交付/);
});
test('scope matching uses path segments, case folding, and checks junctions again before reserve',async t=>{
  const f=await fixture(t);await f.add('one','A',['SRC']);await f.add('two','B',['src-two']);await f.start();await f.start('two','B');
  const g=await fixture(t);await g.add('one','A',['src']);await g.add('two','B',['SRC/child']);await g.reserve();
  const check=await g.lifecycle.run('check',{...g.scope,memberId:'B'});await assert.rejects(g.run('reserve',{taskId:'two',checkId:check.checkId,dispatchId:'collision'}),/范围|冲突/);
  const h=await fixture(t);await h.add();await fs.mkdir(path.join(h.root,'outside'));await fs.symlink(path.join(h.root,'outside'),path.join(h.workspace,'src'),'junction');
  await assert.rejects(h.reserve(),/链接/);
});
test('cancel-task never cancels running or uncertain native work and completion after retirement remains reviewable',async t=>{
  const f=await fixture(t);await f.add();await f.reserve();await assert.rejects(f.run('cancel-task',{taskId:'one',reason:'取消'}),/派工/);
  const g=await fixture(t);await g.add();await g.start();await assert.rejects(g.run('cancel-task',{taskId:'one',reason:'取消'}),/final/);
  await g.submit();await g.lifecycle.run('retire',{...g.scope,memberId:'A',reason:'完成后换代'});
  assert.equal((await g.run('accept',{actorId:'B',taskId:'one',submissionId:'submission-one',evidence:'真实完成后独立审查'})).status,'accepted');
});
test('verified final remains attached to earlier task when its owner completes a later assignment',async t=>{
  const f=await fixture(t);await f.add();await f.start();await f.submit();await f.run('reject',{actorId:'B',taskId:'one',submissionId:'submission-one',evidence:'返工'});
  await f.add('two','A',['src/two.txt']);await f.start('two','A');await f.submit('two','A');await f.run('accept',{actorId:'B',taskId:'two',submissionId:'submission-two',evidence:'通过'});
  assert.equal((await f.start('one','A','retry-after-other')).status,'running');
});
