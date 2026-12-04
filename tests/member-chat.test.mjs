import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createServer} from '../src/server.mjs';
import {createStore} from '../src/store.mjs';
const parent='11111111-1111-4111-8111-111111111111',child='22222222-2222-4222-8222-222222222222',old='33333333-3333-4333-8333-333333333333',other='44444444-4444-4444-8444-444444444444';
const scope={workspace:'workspace',teamId:'current',conversationId:parent,token:'issued'};
const member={id:'B',sourceTeamId:'current',agentPath:'/root/ui'};
const snapshot={conversationId:parent,team:{id:'current'},members:[member,{...member,id:'old:B',sourceTeamId:'old',threadId:old}]};
const thread=(id=child,agentPath='/root/ui',parentId=parent)=>({id,parentThreadId:parentId,source:{subAgent:{thread_spawn:{agent_path:agentPath,parent_thread_id:parentId,depth:1}}}});
const metadata=(threads=[thread()])=>({parent:{id:parent},threads});
async function api(){const value=await import('../src/member-chat.mjs').catch(error=>{if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;return null;});assert.ok(value,'native member chat resolver must exist');return value;}

test('native member mapping returns only verified IDs and exact canonical links',async()=>{
  const {resolveMemberChat}=await api();
  const result=resolveMemberChat({scope,snapshot,memberId:'B',metadata:metadata()});
  assert.deepEqual(result,{conversationId:parent,teamId:'current',memberId:'B',sourceTeamId:'current',agentPath:'/root/ui',threadId:child,url:`codex://threads/${child}`});
});
test('rejects unknown members, mismatched snapshots, unsafe IDs and unverified parent lineage',async()=>{
  const {resolveMemberChat}=await api();
  const run=(extra={})=>resolveMemberChat({scope,snapshot,memberId:'B',metadata:metadata(),...extra});
  for(const memberId of ['missing','old',''])assert.throws(()=>run({memberId}));
  assert.throws(()=>run({snapshot:{...snapshot,conversationId:other}}));
  assert.throws(()=>run({metadata:metadata([thread(child,'/root/ui',other)])}));
  const mismatch=thread();mismatch.source.subAgent.thread_spawn.parent_thread_id=other;
  assert.throws(()=>run({metadata:metadata([mismatch])}));
  assert.throws(()=>run({metadata:metadata([thread('../escape')])}));
  assert.throws(()=>run({metadata:{parent:{id:other},threads:[thread()]}}));
});
test('old-team stored IDs are lineage-checked and never replaced by a same-path newer member',async()=>{
  const {resolveMemberChat}=await api(),both=metadata([thread(child),thread(old)]);
  assert.equal(resolveMemberChat({scope,snapshot,memberId:'old:B',metadata:both}).threadId,old);
  assert.throws(()=>resolveMemberChat({scope,snapshot,memberId:'B',metadata:both}),/唯一|多个/);
  assert.throws(()=>resolveMemberChat({scope,snapshot,memberId:'old:B',metadata:metadata()}));
  const legacy={...snapshot,members:[{id:'legacy',sourceTeamId:'old',threadId:old}]};
  assert.equal(resolveMemberChat({scope,snapshot:legacy,memberId:'legacy',metadata:both}).threadId,old);
  assert.throws(()=>resolveMemberChat({scope,snapshot:legacy,memberId:'legacy',metadata:metadata([thread(old,'/root/legacy',other)])}));
});
test('nested members require an unbroken parent chain and cycles fail closed',async()=>{
  const {resolveMemberChat}=await api();
  const nested={...snapshot,members:[{...member,agentPath:'/root/helper/ui'}]};
  const descendant=thread(child,'/root/helper/ui',old),ancestor=thread(old,'/root/helper');
  assert.equal(resolveMemberChat({scope,snapshot:nested,memberId:'B',metadata:metadata([descendant,ancestor])}).threadId,child);
  assert.throws(()=>resolveMemberChat({scope,snapshot:nested,memberId:'B',metadata:metadata([descendant])}));
  assert.throws(()=>resolveMemberChat({scope,snapshot:nested,memberId:'B',metadata:metadata([descendant,thread(old,'/root/helper',child)])}));
});
test('leader resolves only to the metadata-confirmed current conversation',async()=>{
  const {resolveMemberChat}=await api();
  assert.equal(resolveMemberChat({scope,snapshot,memberId:'leader',metadata:metadata([])}).threadId,parent);
});
test('metadata cache coalesces clicks, expires, and retries failed or missing mappings',async()=>{
  const {createMemberChatResolver}=await api();let reads=0,clock=0,fail=false,value=metadata();
  const resolve=createMemberChatResolver({readMetadata:async()=>{reads++;if(fail)throw new Error('temporary');return value;},now:()=>clock,ttlMs:10,maxEntries:2});
  const args={scope,snapshot,memberId:'B'};
  await Promise.all([resolve(args),resolve(args)]);assert.equal(reads,1);
  await resolve(args);assert.equal(reads,1);
  clock=11;fail=true;await assert.rejects(resolve(args));assert.equal(reads,2);
  fail=false;value=metadata([]);await assert.rejects(resolve(args));assert.equal(reads,3);
  value=metadata();await resolve(args);assert.equal(reads,4);
  await assert.rejects(resolve({...args,memberId:'missing'}));assert.equal(reads,4,'invalid member must not start metadata process');
});
test('metadata cache is bounded and separates parent conversations even in one workspace',async()=>{
  const {createMemberChatResolver}=await api();let reads=0;
  const resolve=createMemberChatResolver({maxEntries:1,readMetadata:async id=>{reads++;return {parent:{id},threads:[thread(child,'/root/ui',id)]};}});
  await resolve({scope,snapshot,memberId:'B'});
  await resolve({scope:{...scope,conversationId:other},snapshot:{...snapshot,conversationId:other},memberId:'B'});
  await resolve({scope,snapshot,memberId:'B'});assert.equal(reads,3);
});

test('MCP member tool checks issued scope before resolving and preserves stored historical thread identity',async t=>{
  const base=fileURLToPath(new URL('../../../work/teammode-ui-run/',import.meta.url));await fs.mkdir(base,{recursive:true});
  const dir=await fs.mkdtemp(path.join(base,'member-chat-')),workspace=path.join(dir,'workspace'),registryPath=path.join(dir,'registry.json');
  const store=createStore({registryPath});
  for(const [teamId,id] of [['old',old],['current',child]]){const teamDir=path.join(workspace,'.omo/teams',teamId);await fs.mkdir(teamDir,{recursive:true});await fs.writeFile(path.join(teamDir,'team.json'),JSON.stringify({sessionId:teamId,teamName:teamId,members:[{id:'B',agentPath:'/root/ui',threadId:id}],log:[]}));}
  await store.registerWorkspace(workspace);await store.bindConversation({workspace,teamId:'old',conversationId:parent});
  let reads=0;const server=await createServer({registryPath,readMemberChatMetadata:async()=>{reads++;return metadata([thread(),thread(old)]);}});
  const client=new Client({name:'member-chat-test',version:'1'}),[a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);await client.connect(b);
  t.after(async()=>{await client.close();await server.close();await fs.rm(dir,{recursive:true,force:true});});
  const call=(name,args)=>client.callTool({name,arguments:args});
  const opened=await call('teammode_open',{workspace,teamId:'current',conversationId:parent}),issued=opened.structuredContent.scope;
  const result=await call('teammode_member_chat',{scope:issued,memberId:'old:B'});
  assert.equal(result.isError,undefined);assert.equal(result.structuredContent.threadId,old);assert.equal(result.structuredContent.sourceTeamId,'old');
  const current=await call('teammode_member_chat',{scope:issued,memberId:'B'});assert.equal(current.structuredContent.threadId,child);
  const before=reads;
  for(const args of [{memberId:'B'},{scope:{...issued,conversationId:other},memberId:'B'},{scope:issued,memberId:'unknown'},{scope:issued,memberId:'B',parentThreadId:other},{scope:issued,memberId:'B',agentPath:'/root/other'}]){
    const rejected=await call('teammode_member_chat',args);assert.equal(rejected.isError,true);assert.equal(rejected.structuredContent,undefined);
  }
  assert.equal(reads,before,'forged requests never invoke metadata provider');
});
