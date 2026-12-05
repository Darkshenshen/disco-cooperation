import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createMemberLifecycle} from '../src/member-lifecycle.mjs';
import {createStore} from '../src/store.mjs';
async function fixture(){
 await fs.mkdir(path.resolve('work'),{recursive:true});
 const root=await fs.mkdtemp(path.resolve('work/C-life-')),workspace=path.join(root,'workspace'),teamId='review',conversationId='C-review';
 const dir=path.join(workspace,'.omo','teams',teamId);await fs.mkdir(path.join(dir,'artifacts'),{recursive:true});
 const team={schemaVersion:3,transport:'multi_agent_v2',sessionId:teamId,teamName:'review',members:[{id:'A',status:'pending',agentPath:'/root/planned'}],log:[{event:'add-member',detail:'member A (ownership): scope'}]};
 const teamFile=path.join(dir,'team.json');const save=()=>fs.writeFile(teamFile,JSON.stringify(team));await save();
 const registryPath=path.join(root,'registry.json');const store=createStore({registryPath});await store.registerWorkspace(workspace);await store.bindConversation({workspace,teamId,conversationId});
 const api=createMemberLifecycle({registryPath});return {api,team,save,dir,input:{workspace,teamId,conversationId,memberId:'A'}};
}
test('independent: incorrect nativeNotSpawned evidence rejected without lifecycle file',async()=>{
 for(const mutate of [f=>f.team.members[0].status='active',f=>f.team.log=[],f=>f.team.log.push({event:'bind-agent',detail:'member A -> agent /root/planned'}),f=>f.team.transport='codex_app']){
 const f=await fixture();mutate(f);await f.save();await assert.rejects(f.api.run('check',{...f.input,nativeNotSpawned:true}));await assert.rejects(fs.stat(path.join(f.dir,'member-lifecycle.json')),/ENOENT/);
 }
});
test('independent: explicit prespawn concurrent checks keep exactly one reservation; cancel allows fresh token',async()=>{
 const f=await fixture(),input={...f.input,nativeNotSpawned:true};
 const results=await Promise.all(Array.from({length:6},()=>f.api.run('check',input)));
 assert.equal(results.filter(x=>x.decision==='reuse').length,1);assert.equal(results.filter(x=>x.decision==='blocked_dispatch').length,5);
 const first=results.find(x=>x.checkId);await f.api.run('cancel',{...f.input,checkId:first.checkId,nativeNotDispatched:true});
 const next=await f.api.run('check',input);assert.equal(next.decision,'reuse');assert.notEqual(next.checkId,first.checkId);
 f.team.members[0].status='active';f.team.log.push({event:'bind-agent',detail:'member A -> agent /root/planned'});await f.save();
 assert.equal((await f.api.run('check',f.input)).decision,'blocked_dispatch');
 const start={...f.input,checkId:next.checkId,dispatchId:'first-real',nativeSucceeded:true};assert.equal((await f.api.run('start',start)).status,'running');assert.equal((await f.api.run('start',start)).status,'running');
 await assert.rejects(f.api.run('check',input),/首次/);
});
test('independent: false and string nativeNotSpawned declarations are rejected',async()=>{
 const f=await fixture();for(const nativeNotSpawned of [false,'true',1,null])await assert.rejects(f.api.run('check',{...f.input,nativeNotSpawned}),/首次/);
});
