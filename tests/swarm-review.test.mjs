import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createStore } from '../src/store.mjs';
import { createMemberLifecycle } from '../src/member-lifecycle.mjs';
import { createSwarmState } from '../src/swarm-state.mjs';

async function fixture(t) {
  await fs.mkdir(path.resolve('work'),{recursive:true});
  const root=await fs.realpath(await fs.mkdtemp(path.resolve('work/C-swarm-')));t.after(()=>fs.rm(root,{recursive:true,force:true}));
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

test('C: one lifecycle reservation cannot authorize two disjoint tasks for the same owner',async t=>{
 const f=await fixture(t);await f.add('one','A',['src/one']);await f.add('two','A',['src/two']);
 const check=await f.lifecycle.run('check',{...f.scope,memberId:'A'});
 await f.run('reserve',{taskId:'one',checkId:check.checkId,dispatchId:'one'});
 await assert.rejects(f.run('reserve',{taskId:'two',checkId:check.checkId,dispatchId:'two'}));
});

test('C: unreviewed submission cannot unlock the downstream task',async t=>{
 const f=await fixture(t);await f.add();await f.start();await f.submit();await f.add('two','B',['ui'],['one']);
 const check=await f.lifecycle.run('check',{...f.scope,memberId:'B'});
 await assert.rejects(f.run('reserve',{taskId:'two',checkId:check.checkId,dispatchId:'two'}));
});

test('C: accepted dependency edited during downstream execution prevents its acceptance',async t=>{
 const f=await fixture(t);await f.add();await f.start();await f.submit();await f.run('accept',{actorId:'B',taskId:'one',submissionId:'submission-one',evidence:'independent API check'});
 await f.add('two','B',['src/two.txt'],['one']);await f.start('two','B');
 await fs.writeFile(path.join(f.workspace,'src/one.txt'),'changed API mid UI run');
 try{await f.submit('two','B');}catch(error){assert.match(error.message,/依赖|失效|摘要/);return;}
 await assert.rejects(f.run('accept',{taskId:'two',submissionId:'submission-two',evidence:'UI check based on stale API'}));
});

test('C: deleting accepted evidence file makes dependency unavailable',async t=>{
 const f=await fixture(t);await f.add();await f.start();await f.submit();await f.run('accept',{actorId:'B',taskId:'one',submissionId:'submission-one',evidence:'independent'});
 await fs.unlink(path.join(f.workspace,'src/one.txt'));await f.add('two','B',['ui'],['one']);
 const check=await f.lifecycle.run('check',{...f.scope,memberId:'B'});await assert.rejects(f.run('reserve',{taskId:'two',checkId:check.checkId,dispatchId:'two'}));
});

test('C: post acknowledgements cannot silently downgrade confirmed delivery',async t=>{
 const f=await fixture(t);await f.run('post',{actorId:'A',postId:'p',to:['B'],text:'task one evidence'});
 await f.run('post-result',{actorId:'A',postId:'p',recipientId:'B',outcome:'delivered',evidence:'observed native success'});
 await assert.rejects(f.run('post-result',{actorId:'A',postId:'p',recipientId:'B',outcome:'unknown',evidence:'lost local record'}));
});

test('C: invalidated running downstream can be dispatched again after actual final and fresh upstream approval',async t=>{
 const f=await fixture(t);await f.add('one','A',['src/one.txt']);await f.start();await f.submit();await f.run('accept',{actorId:'B',taskId:'one',submissionId:'submission-one',evidence:'API verified'});
 await f.add('two','B',['src/two.txt'],['one']);await f.start('two','B');
 await fs.writeFile(path.join(f.workspace,'src/one.txt'),'API changed');
 await f.run('post',{actorId:'A',postId:'change',to:['B'],text:'API changed while UI running'});
 await f.lifecycle.run('complete',{...f.scope,memberId:'B',dispatchId:'dispatch-two',nativeFinalConfirmed:true,handoffPath:f.handoffPath});
 await f.start('one','A','retry-one');await f.submit('one','A','resubmit-one','retry-one');
 await f.run('accept',{actorId:'B',taskId:'one',submissionId:'resubmit-one',evidence:'fresh API verified'});
 const check=await f.lifecycle.run('check',{...f.scope,memberId:'B'});
 const retry=await f.run('reserve',{taskId:'two',checkId:check.checkId,dispatchId:'retry-two'});
 assert.equal(retry.status,'reserved');
});

test('C: reserve retry must not revive a credential canceled in lifecycle before dispatch-cancel lands',async t=>{
 const f=await fixture(t);await f.add();const first=await f.reserve();
 await f.lifecycle.run('cancel',{...f.scope,memberId:'A',checkId:first.dispatch.checkId,nativeNotDispatched:true});
 await assert.rejects(f.run('reserve',{taskId:'one',checkId:first.dispatch.checkId,dispatchId:'dispatch-one'}));
});

test('C: invalidated running downstream retains write exclusion before its true final',async t=>{
 const f=await fixture(t);await f.add('one','A',['src/one.txt']);await f.start();await f.submit();await f.run('accept',{actorId:'B',taskId:'one',submissionId:'submission-one',evidence:'API verified'});
 await f.add('two','B',['src/two.txt'],['one']);await f.start('two','B');await fs.writeFile(path.join(f.workspace,'src/one.txt'),'API changed');
 await f.add('overlap','A',['src/two.txt']);const check=await f.lifecycle.run('check',{...f.scope,memberId:'A'});
 await assert.rejects(f.run('reserve',{taskId:'overlap',checkId:check.checkId,dispatchId:'overlap'}),/冲突|范围/);
 await assert.rejects(f.run('reserve',{taskId:'two',checkId:'unissued',dispatchId:'premature'}));
});

test('C: reserve retry after lifecycle start must route to confirm instead of another native send',async t=>{
 const f=await fixture(t);await f.add();const first=await f.reserve();
 await f.lifecycle.run('start',{...f.scope,memberId:'A',checkId:first.dispatch.checkId,dispatchId:'dispatch-one',nativeSucceeded:true});
 await assert.rejects(f.run('reserve',{taskId:'one',checkId:first.dispatch.checkId,dispatchId:'dispatch-one'}));
});

test('C: invalidated downstream can move to a fresh owner after final and retirement',async t=>{
 const f=await fixture(t);await f.add('one','A',['src/one.txt']);await f.start();await f.submit();await f.run('accept',{actorId:'B',taskId:'one',submissionId:'submission-one',evidence:'API verified'});
 await f.add('two','B',['src/two.txt'],['one']);await f.start('two','B');await fs.writeFile(path.join(f.workspace,'src/one.txt'),'API changed');
 await f.run('post',{actorId:'A',postId:'change',to:['B'],text:'API changed while UI running'});
 await f.lifecycle.run('complete',{...f.scope,memberId:'B',dispatchId:'dispatch-two',nativeFinalConfirmed:true,handoffPath:f.handoffPath});
 await f.lifecycle.run('retire',{...f.scope,memberId:'B',reason:'completed owner retired for next phase'});
 const moved=await f.run('reassign',{taskId:'two',ownerId:'A',reason:'old owner retired after actual final'});assert.equal(moved.ownerId,'A');
});
