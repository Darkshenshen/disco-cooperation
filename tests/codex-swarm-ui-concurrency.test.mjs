import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {createSwarmRuntime} from '../skills/disco-cooperation/scripts/runtime.mjs';
import {createCodexSwarmStore} from '../src/codex-swarm-store.mjs';

test('multi-generation panel polling does not interrupt message or lifecycle atomic writes',async t=>{
 const workspace=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'swarm-live-poll-')));t.after(()=>fs.rm(workspace,{recursive:true,force:true}));
 const api=createSwarmRuntime(),store=createCodexSwarmStore(),scope={workspace,conversationId:'poll-chat',teamId:'new'};
 for(const teamId of ['old','new']){
  await api.run('init',{...scope,teamId,actorId:'leader',goal:teamId});
  await api.run('add-member',{...scope,teamId,actorId:'leader',memberId:'A',role:'实现',taskName:teamId});
  await api.run('life-check',{...scope,teamId,memberId:'A',nativeNotSpawned:true});
 }
 // Readers intentionally fail closed while a writer changes files or removes
 // its lock. Windows may report the disappearing lock's resolved path as
 // outside the root. Only tolerate that specific lock probe, never data-path
 // validation failures. The writer and final stable snapshot must succeed.
 const poll=async()=>{for(let i=0;i<100;i++){try{const snapshot=await store.getConversationSnapshot(scope);assert.equal(snapshot.conversationId,scope.conversationId);assert.ok(snapshot.events.every(e=>['old','new'].includes(e.sourceTeamId)));}catch(e){if(e.code==='ERR_ASSERTION')throw e;const removedLock=e.message==='实际路径超出工作区'&&e.stack?.includes('at async assertNoWriter');if(e.code!=='ENOENT'&&!/正在写入|读取期间发生变化|读取期间变化/.test(e.message)&&!removedLock)throw e;}}};
 await Promise.all([poll(),(async()=>{for(let i=0;i<30;i++){
  await api.run('post',{...scope,actorId:'leader',postId:`p${i}`,to:['A'],text:`中文消息${i}`});
  await api.run('post-result',{...scope,actorId:'leader',postId:`p${i}`,recipientId:'A',outcome:'delivered',evidence:'测试夹具回执'});
  await api.run('life-check',{...scope,memberId:'A',nativeNotSpawned:true});
 }})()]);
 const final=await store.getConversationSnapshot(scope),messages=final.events.filter(e=>e.type==='message');assert.equal(messages.length,30);assert.equal(new Set(messages.map(e=>e.id)).size,30);
});
