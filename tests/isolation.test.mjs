import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../src/server.mjs';
import { createStore } from '../src/store.mjs';

async function fixture(t) {
  const base=new URL('../../../work/teammode-ui-run/',import.meta.url);
  await fs.mkdir(base,{recursive:true});
  const dir=await fs.mkdtemp(path.join(fileURLToPath(base),'isolation-'));
  const registryPath=path.join(dir,'registry.json'),store=createStore({registryPath});
  const contexts=[];
  for(const [folder,teamId] of [['one','chat-a'],['one','chat-b'],['two','chat-a']]) {
    const workspace=path.join(dir,folder),teamDir=path.join(workspace,'.omo','teams',teamId);
    await fs.mkdir(teamDir,{recursive:true});
    await fs.writeFile(path.join(teamDir,'team.json'),JSON.stringify({teamName:`${folder}/${teamId}`,sessionId:teamId,members:[{id:'A'}],log:[]}));
    await store.registerWorkspace(workspace);
    await store.recordEvent({workspace,teamId,type:'message',from:'leader',to:['A'],text:`private:${folder}/${teamId}`});
    contexts.push({workspace,teamId,conversationId:`conversation-${contexts.length}`});
  }
  const server=await createServer({registryPath}),client=new Client({name:'isolation-test',version:'1'});
  const [a,b]=InMemoryTransport.createLinkedPair();
  await server.connect(a);await client.connect(b);
  t.after(async()=>{await client.close();await server.close();await fs.rm(dir,{recursive:true,force:true});});
  return {contexts,store,registryPath,call:(name,args={})=>client.callTool({name,arguments:args})};
}

test('thread entrypoint with absent scope returns no historical teams or events',async t=>{
  const {call}=await fixture(t);
  for(const name of ['teammode_open','teammode_list','teammode_snapshot']) {
    const result=await call(name);
    assert.equal(result.isError,true,`${name} must fail closed`);
    assert.equal(result.structuredContent,undefined);
    assert.doesNotMatch(JSON.stringify(result),/private:|one\/chat|two\/chat/);
  }
});

test('simultaneous panels remain bound to their team across shared and different workspaces',async t=>{
  const {call,contexts,store}=await fixture(t);
  const opened=await Promise.all(contexts.map(context=>call('teammode_open',context)));
  for(let i=0;i<contexts.length;i++) {
    const data=opened[i].structuredContent;
    assert.equal(data.teams.length,1,'opening must not enumerate other chats');
    assert.equal(data.scope.teamId,contexts[i].teamId);
    assert.equal(data.scope.workspace,contexts[i].workspace);
    assert.ok(data.scope.token);
    const args={scope:data.scope};
    const list=await call('teammode_list',args);
    assert.deepEqual(list.structuredContent.teams,data.teams);
    const snapshot=await call('teammode_snapshot',args);
    assert.equal(snapshot.structuredContent.events[0].text,`private:${i===2?'two':'one'}/${contexts[i].teamId}`);
    const forged=await call('teammode_snapshot',{scope:{...data.scope,...contexts[(i+1)%contexts.length]}});
    assert.equal(forged.isError,true,'token must not grant another team');
  }
  assert.equal(new Set(opened.map(r=>r.structuredContent.scope.token)).size,3);
  const direct=await call('teammode_snapshot',contexts[0]);
  assert.equal(direct.isError,true,'workspace/team arguments alone must not bypass scope');
  const invented=await call('teammode_list',{scope:{...contexts[0],token:'invented-token'}});
  assert.equal(invented.isError,true);
  for(const replacement of contexts.slice(1)) {
    const forged=await call('teammode_snapshot',{scope:{...opened[0].structuredContent.scope,...replacement}});
    assert.equal(forged.isError,true,'a token cannot be rebound to another team or workspace');
  }
  assert.equal((await store.listTeams()).teams.length,3,'historical records must remain intact');
});

test('scope switches clear current, replay, filters and stale UI response state',async()=>{
  const module=await import('../ui/scope.js').catch(()=>({}));
  assert.equal(typeof module.applyPanelScope,'function','panel must have an explicit scope transition');
  const state={generation:4,snapshot:{events:['old']},teams:['old'],selectedKey:'old',query:'old',member:'A',cursor:17,live:false,limit:200,warnings:['old'],error:'old',lastRefresh:'old',expandedStreams:new Set(['A']),progressExpanded:true,enteringEvents:new Set(['old']),enteringMembers:new Set(['A']),memberActivityIds:new Set(['old']),playTimer:123};
  const scope={workspace:'workspace',teamId:'chat-b',conversationId:'conversation-b',token:'token-b'};
  assert.equal(module.applyPanelScope(state,scope),true);
  assert.equal(state.generation,5);assert.equal(state.snapshot,null);assert.deepEqual(state.teams,[]);
  assert.equal(state.selectedKey,'');assert.equal(state.query,'');assert.equal(state.member,'');
  assert.equal(state.cursor,0);assert.equal(state.live,true);assert.equal(state.limit,100);assert.equal(state.playTimer,null);
  assert.equal(state.expandedStreams.size,0);assert.equal(state.enteringEvents.size,0);assert.equal(state.memberActivityIds.size,0);
  assert.equal(state.lastRefresh,null);assert.deepEqual(state.warnings,[]);
  assert.equal(module.applyPanelScope(state,scope),false,'repeated same opening does not reset a live panel');
  assert.equal(module.applyPanelScope(state,null),true);assert.equal(state.scope,null);
});

test('team ownership persists and refuses attachment to a different conversation',async t=>{
  const {call,contexts,registryPath}=await fixture(t);
  await call('teammode_open',contexts[0]);
  const stolen=await call('teammode_open',{...contexts[0],conversationId:'different-chat'});
  assert.equal(stolen.isError,true,'an existing chat team cannot be claimed by another chat');
  const reloaded=createStore({registryPath});
  assert.equal(typeof reloaded.bindConversation,'function');
  await assert.rejects(reloaded.bindConversation({...contexts[0],conversationId:'different-chat'}),/another conversation/);
  const reopened=await reloaded.bindConversation(contexts[0]);
  assert.deepEqual(reopened.teamIds,[contexts[0].teamId]);
});

test('regenerated teams retain only their conversation history after store restart',async t=>{
  const {call,contexts,registryPath}=await fixture(t);
  await call('teammode_open',contexts[0]);
  const next={...contexts[1],conversationId:contexts[0].conversationId};
  const opened=await call('teammode_open',next);
  const result=await call('teammode_snapshot',{scope:opened.structuredContent.scope});
  assert.deepEqual(result.structuredContent.events.map(e=>e.text),['private:one/chat-a','private:one/chat-b']);
  assert.equal(new Set(result.structuredContent.events.map(e=>e.id)).size,2,'regenerated sequence IDs must not collide');
  assert.notEqual(result.structuredContent.events[0].to[0],result.structuredContent.events[1].to[0],'old A and regenerated A must retain separate identities');
  const reloaded=createStore({registryPath});
  const persisted=await reloaded.getConversationSnapshot(next);
  assert.deepEqual(persisted.events,result.structuredContent.events);
});

test('teams created with a closed panel are bound by CLI and retained on later open',async t=>{
  const {call,contexts,registryPath}=await fixture(t);
  await call('teammode_open',contexts[0]);
  const hidden={...contexts[1],conversationId:contexts[0].conversationId};
  const input=path.join(path.dirname(registryPath),'hidden-bind.json');
  await fs.writeFile(input,JSON.stringify(hidden));
  const execute=promisify(execFile);
  const result=await execute(process.execPath,[fileURLToPath(new URL('../scripts/event.mjs',import.meta.url)),'bind','--registry',registryPath,'--input',input]);
  assert.deepEqual(JSON.parse(result.stdout).teamIds,['chat-a','chat-b']);
  const reopened=await call('teammode_open',contexts[0]);
  const history=await call('teammode_snapshot',{scope:reopened.structuredContent.scope});
  assert.deepEqual(history.structuredContent.events.map(e=>e.text),['private:one/chat-a','private:one/chat-b']);
});
