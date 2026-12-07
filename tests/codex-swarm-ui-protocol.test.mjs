import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createSwarmRuntime} from '../skills/disco-cooperation/scripts/runtime.mjs';
import {createMemberChatOpener} from '../ui/member-chat.js';

const parent='11111111-1111-4111-8111-111111111111',other='44444444-4444-4444-8444-444444444444',child='22222222-2222-4222-8222-222222222222';
async function serverModule(){
  const module=await import('../src/codex-swarm-server.mjs').catch(error=>{if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;return null;});
  assert.ok(module,'independent Disco Cooperation server must exist');return module;
}
async function fixture(t,{metadataParent=parent,nativeReader=false}={}){
  const {createServer}=await serverModule();
  const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'swarm-ui-protocol-'))),workspace=path.join(root,'workspace');
  await fs.mkdir(workspace);const api=createSwarmRuntime();
  const initial=await api.run('init',{workspace,conversationId:parent,actorId:'leader',goal:'独立面板协议'}),scope=initial.scope;
  await api.run('add-member',{...scope,actorId:'leader',memberId:'B',role:'面板',taskName:'panel'});
  await api.run('bind-agent',{...scope,actorId:'leader',memberId:'B',agentPath:nativeReader?'/root/ui':'/root/panel',nativeSucceeded:true,evidence:'测试夹具原生绑定'});
  const second=await api.run('init',{workspace,conversationId:other,actorId:'leader',goal:'另一对话'});
  let reads=0;const server=await createServer(nativeReader?{}:{readMemberChatMetadata:async id=>{reads++;assert.equal(id,parent);return {parent:{id:metadataParent},threads:[{id:child,parentThreadId:metadataParent,source:{subAgent:{thread_spawn:{agent_path:'/root/panel',parent_thread_id:metadataParent}}}}]};}});
  const client=new Client({name:'swarm-ui-test',version:'1'}),[a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);await client.connect(b);
  t.after(async()=>{await client.close();await server.close();await fs.rm(root,{recursive:true,force:true});});
  const call=(name,args)=>client.callTool({name,arguments:args});
  return {root,workspace,scope,second:second.scope,client,call,reads:()=>reads};
}

test('independent server advertises only five Swarm tools and its native resource',async t=>{
  const f=await fixture(t),{UI_URI}=await serverModule();
  assert.equal(UI_URI,'ui://codex-swarm/sidebar.html');
  assert.deepEqual(f.client.getServerVersion().name,'codex-swarm-ui');assert.equal(f.client.getServerVersion().title,'Disco Cooperation');assert.equal(f.client.getServerVersion().version,'1.0.4');
  const {tools}=await f.client.listTools();
  assert.deepEqual(tools.map(tool=>tool.name).sort(),['codex_swarm_list','codex_swarm_member_chat','codex_swarm_open','codex_swarm_portraits','codex_swarm_snapshot']);
  const open=tools.find(tool=>tool.name==='codex_swarm_open');assert.deepEqual(open._meta['openai/ui'].entrypoints,[{type:'thread'}]);assert.equal(open._meta.ui.resourceUri,UI_URI);
  for(const tool of tools)assert.equal(tool.annotations.readOnlyHint,true,'independent panel never binds or initializes state');
  assert.equal((await f.client.listResources()).resources[0].uri,UI_URI);
  const portraits=await f.call('codex_swarm_portraits',{ids:['authority']});assert.equal(portraits.isError,undefined);assert.match(portraits.structuredContent.portraits[0].src,/^data:image\/png;base64,/);
});

test('open requires an existing conversation binding and issues isolated per-opening capabilities',async t=>{
  const f=await fixture(t),statePath=path.join(f.workspace,'.codex-swarm');
  async function files(dir){const out={};for(const entry of await fs.readdir(dir,{withFileTypes:true})){const target=path.join(dir,entry.name);if(entry.isDirectory())Object.assign(out,await files(target));else out[target]=await fs.readFile(target,'utf8');}return out;}
  const before=await files(statePath);
  for(const args of [{},{...f.scope,conversationId:other},{...f.scope,teamId:'missing'},{...f.scope,workspace:f.root}])assert.equal((await f.call('codex_swarm_open',args)).isError,true);
  const first=await f.call('codex_swarm_open',f.scope),scope=first.structuredContent.scope;
  assert.equal(first.isError,undefined);assert.equal(first.structuredContent.teams.length,1);
  const second=(await f.call('codex_swarm_open',f.second)).structuredContent.scope;
  const reopened=(await f.call('codex_swarm_open',f.scope)).structuredContent.scope;assert.notEqual(reopened.token,scope.token);
  for(const tool of ['codex_swarm_list','codex_swarm_snapshot','codex_swarm_member_chat']){
    for(const patch of [{token:'forged'},{workspace:f.root},{teamId:second.teamId},{conversationId:other},{...second,token:scope.token}]){
      assert.equal((await f.call(tool,{scope:{...scope,...patch},...(tool.endsWith('member_chat')?{memberId:'B'}:{})})).isError,true);
    }
  }
  assert.equal((await f.call('codex_swarm_snapshot',{scope})).structuredContent.conversationId,parent);
  assert.equal((await f.call('codex_swarm_snapshot',{scope:second})).structuredContent.conversationId,other);
  assert.deepEqual(await files(statePath),before,'panel reads must not mutate runtime bindings or history');assert.equal(f.reads(),0);
});

test('only an explicit member click resolves metadata and opens a verified native child URL',async t=>{
  const f=await fixture(t),opened=await f.call('codex_swarm_open',f.scope),scope=opened.structuredContent.scope;
  await f.call('codex_swarm_list',{scope});await f.call('codex_swarm_snapshot',{scope});assert.equal(f.reads(),0);
  assert.equal((await f.call('codex_swarm_member_chat',{scope,memberId:'unknown'})).isError,true);assert.equal(f.reads(),0);
  const links=[],opener=createMemberChatOpener({resolve:async args=>{const result=await f.call('codex_swarm_member_chat',args);if(result.isError)throw Error(result.content[0].text);return result.structuredContent;},openLink:async args=>{links.push(args);return {};}});opener.setScope(scope);
  assert.equal((await opener.open('B')).status,'requested');assert.equal(f.reads(),1);assert.deepEqual(links,[{url:`codex://threads/${child}`}]);
});

test('foreign parent metadata cannot produce a navigation target',async t=>{
  const f=await fixture(t,{metadataParent:other}),scope=(await f.call('codex_swarm_open',f.scope)).structuredContent.scope;
  const result=await f.call('codex_swarm_member_chat',{scope,memberId:'B'});assert.equal(result.isError,true);assert.equal(result.structuredContent,undefined);assert.equal(f.reads(),1);
});

test('independent default reader executes its own CLI override despite a poisoned legacy override',async t=>{
  const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'swarm-cli-selection-'))),log=path.join(root,'calls.jsonl');
  const keys=['CODEX_SWARM_CODEX_CLI','TEAMMODE_CODEX_CLI','NODE_OPTIONS'],previous=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  t.after(async()=>{for(const key of keys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}await fs.rm(root,{recursive:true,force:true});});
  // Run a real node executable as the selected CLI. Its preload handles the
  // schema and stdio protocol before Node tries to load the app-server entry.
  const preload=`process.argv.splice(2,0,'--test-log',${JSON.stringify(log)},'--test-mode','normal');await import(${JSON.stringify(new URL('./fixtures/member-chat-cli.mjs',import.meta.url).href)});process.exit(0);`;
  process.env.CODEX_SWARM_CODEX_CLI=process.execPath;
  process.env.TEAMMODE_CODEX_CLI=path.join(root,'legacy-cli-must-not-run');
  process.env.NODE_OPTIONS=`--import=data:text/javascript;base64,${Buffer.from(preload).toString('base64')}`;
  const f=await fixture(t,{nativeReader:true}),scope=(await f.call('codex_swarm_open',f.scope)).structuredContent.scope;
  assert.equal(await fs.access(log).then(()=>true,()=>false),false,'opening the panel must not start a metadata CLI');
  const result=await f.call('codex_swarm_member_chat',{scope,memberId:'B'});
  assert.equal(result.isError,undefined,result.content?.[0]?.text);assert.equal(result.structuredContent.url,`codex://threads/${child}`);
  const trace=(await fs.readFile(log,'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(trace.filter(row=>row.kind==='schema').length,1);assert.equal(trace.filter(row=>row.kind==='start').length,1);
  assert.equal(trace.find(row=>row.method==='thread/read').params.includeTurns,false);
});

test('injected frontend configuration selects Swarm tools and messages, with legacy defaults',async()=>{
  const config=await import('../ui/panel-config.js').catch(error=>{if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;return null;});assert.ok(config,'shared frontend product configuration must exist');
  assert.deepEqual(config.panelConfig,{name:'Teammode',toolPrefix:'teammode',version:'1.3.4'});assert.equal(config.panelToolName('list'),'teammode_list');
  const script=`globalThis.__PANEL_CONFIG__={name:'Disco Cooperation',toolPrefix:'codex_swarm',version:'1.0.4'};
    const {panelConfig,panelToolName}=await import('./ui/panel-config.js');
    const {missingScopeMessage}=await import('./ui/scope.js');
    const {ensurePortraits}=await import('./ui/portraits.js');
    const names=[];await ensurePortraits({callServerTool:async ({name,arguments:args})=>{names.push(name);return {structuredContent:{portraits:args.ids.map(id=>({id,src:'data:image/png;base64,YQ=='}))}};}},['leader']);
    console.log(JSON.stringify({panelConfig,tools:['list','snapshot','member_chat'].map(panelToolName),names,missingScopeMessage}));`;
  const {stdout}=await promisify(execFile)(process.execPath,['--input-type=module','-e',script],{cwd:new URL('../',import.meta.url)});const result=JSON.parse(stdout);
  assert.equal(result.panelConfig.name,'Disco Cooperation');assert.deepEqual(result.tools,['codex_swarm_list','codex_swarm_snapshot','codex_swarm_member_chat']);assert.deepEqual(result.names,['codex_swarm_portraits']);assert.match(result.missingScopeMessage,/Disco Cooperation/);assert.doesNotMatch(result.missingScopeMessage,/Teammode/);
});
