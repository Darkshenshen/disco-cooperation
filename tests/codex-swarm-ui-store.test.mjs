import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createSwarmRuntime } from '../skills/disco-cooperation/scripts/runtime.mjs';
import { createCodexSwarmStore } from '../src/codex-swarm-store.mjs';
import { buildOverview } from '../ui/overview.js';

async function fixture(t, conversationId='chat-one', teamId='generation-one', workspace) {
  if(!workspace){workspace=await fs.mkdtemp(path.join(os.tmpdir(),'swarm-ui-'));t.after(()=>fs.rm(workspace,{recursive:true,force:true}));}
  const api=createSwarmRuntime(),scope={workspace,conversationId,teamId};
  const run=(command,extra={})=>api.run(command,{...scope,actorId:'leader',...extra});
  const boot=await run('init',{goal:'保留独立蜂群的目标',teamName:teamId});
  scope.workspace=boot.workspace;
  for(const memberId of ['A','B'])await run('add-member',{memberId,role:`角色 ${memberId}`,taskName:`member_${memberId.toLowerCase()}`});
  await run('bind-agent',{memberId:'A',agentPath:`/root/${teamId}/a`,nativeSucceeded:true,evidence:'测试绑定'});
  await run('add-task',{taskId:'task-a',ownerId:'A',title:'输出适配器',writeScopes:['src/a.mjs'],dependencies:[],acceptance:'隔离测试通过'});
  const dir=boot.teamDir;
  const read=async name=>JSON.parse(await fs.readFile(path.join(dir,name),'utf8'));
  const write=(name,value)=>fs.writeFile(path.join(dir,name),typeof value==='string'?value:JSON.stringify(value));
  return {scope,run,dir,read,write,store:createCodexSwarmStore()};
}

test('只列当前团队，同会话多代保留命名空间、原生身份和概览目标，其他会话不读取',async t=>{
  const a=await fixture(t),b=await fixture(t,'chat-one','generation-two',a.scope.workspace);
  const stranger=await fixture(t,'chat-other','secret-team',a.scope.workspace);
  await stranger.write('team.json','坏 JSON 不应被读取');
  await a.run('post',{actorId:'A',postId:'old-message',to:['B'],text:'历史消息'});
  await a.run('post-result',{actorId:'A',postId:'old-message',recipientId:'B',outcome:'delivered',evidence:'真实投递回执'});
  const listed=await b.store.listConversation(b.scope);
  assert.deepEqual(listed.teams.map(x=>x.teamId),['generation-two']);
  const s=await b.store.getConversationSnapshot(b.scope);
  assert.equal(s.source.kind,'codex-swarm');assert.equal(s.members.length,4);
  const old=s.members.find(x=>x.id==='generation-one:A');
  assert.equal(old.sourceTeamId,'generation-one');assert.equal(old.agentPath,'/root/generation-one/a');
  assert.equal(s.members.find(x=>x.id==='A').focus,'角色 A');
  assert.match(s.members.find(x=>x.id==='A').deliverable,/输出适配器/);
  assert.equal(buildOverview(s).goal.description,'保留独立蜂群的目标');
  const message=s.events.find(x=>x.type==='message');assert.equal(message.from,'generation-one:A');assert.deepEqual(message.to,['generation-one:B']);
  assert.equal(new Set(s.events.map(x=>x.id)).size,s.events.length);
  await assert.rejects(()=>b.store.getConversationSnapshot({...b.scope,conversationId:'chat-other'}));
});

test('已确认投递只显示一次，多收件人合并；pending unknown failed 不声称送达',async t=>{
  const f=await fixture(t);
  await f.run('post',{actorId:'A',postId:'sent',to:['leader','B'],text:'已送达'});
  const confirm=recipientId=>f.run('post-result',{actorId:'A',postId:'sent',recipientId,outcome:'delivered',evidence:'发送成功'});
  await confirm('B');
  const partial=await f.store.getConversationSnapshot(f.scope);
  assert.deepEqual(partial.events.find(e=>e.type==='message').to,['B']);
  assert.deepEqual(partial.events.find(e=>e.type==='outbox').to,['leader']);
  await confirm('leader');
  for(const outcome of ['pending','unknown','failed']){
    await f.run('post',{actorId:'A',postId:outcome,to:['B'],text:outcome});
    if(outcome!=='pending')await f.run('post-result',{actorId:'A',postId:outcome,recipientId:'B',outcome,evidence:'尚未确认成功'});
  }
  const before=await fs.readFile(path.join(f.dir,'swarm-state.json'),'utf8');
  const s=await f.store.getConversationSnapshot(f.scope),messages=s.events.filter(x=>x.type==='message');
  const drafts=s.events.filter(e=>e.type==='outbox');
  assert.deepEqual(drafts.map(e=>e.deliveryStatus).sort(),['failed','pending','unknown']);
  assert.ok(drafts.every(e=>e.text===e.deliveryStatus&&e.to[0]==='B'));
  assert.equal(messages.length,1);assert.deepEqual(messages[0].to,['leader','B']);assert.equal(messages[0].text,'已送达');
  assert.match(s.warnings.join('\n'),/pending/);assert.match(s.warnings.join('\n'),/unknown/);
  assert.equal(await fs.readFile(path.join(f.dir,'swarm-state.json'),'utf8'),before);
});

test('完成、退役及交接取生命周期，原生身份不丢失',async t=>{
  const f=await fixture(t),at='2026-12-05T00:00:00.000Z';
  const handoffPath=path.join(f.dir,'artifacts','a.md');await fs.writeFile(handoffPath,'交接');
  const member={memberId:'A',agentPath:'/root/generation-one/a',status:'completed',lastObservedAt:at,usedDispatchIds:['d1'],dispatchId:'d1',completedAt:at,handoffPath};
  const life={schemaVersion:1,teamId:f.scope.teamId,conversationId:f.scope.conversationId,members:[member]};
  await f.write('member-lifecycle.json',life);
  let s=await f.store.getConversationSnapshot(f.scope);assert.equal(s.members[0].status,'completed');assert.equal(s.members[0].handoffPath,handoffPath);
  Object.assign(member,{status:'retired',retiredAt:at,reason:'空闲换代'});await f.write('member-lifecycle.json',life);
  s=await f.store.getConversationSnapshot(f.scope);assert.equal(s.members[0].status,'archived');assert.equal(s.members[0].lifecycleStatus,'retired');assert.equal(s.members[0].agentPath,member.agentPath);
});

for(const name of ['team.json','swarm-state.json','member-lifecycle.json'])test(`${name} 拒绝损坏 JSON、会话身份伪造及硬链接`,async t=>{
  const f=await fixture(t);
  const original=name==='member-lifecycle.json'?{schemaVersion:1,teamId:f.scope.teamId,conversationId:f.scope.conversationId,members:[]}:await f.read(name);
  await f.write(name,'{');await assert.rejects(()=>f.store.getConversationSnapshot(f.scope));
  await f.write(name,{...original,conversationId:'other-chat'});await assert.rejects(()=>f.store.getConversationSnapshot(f.scope));
  await f.write(name,original);
  await fs.link(path.join(f.dir,name),path.join(f.scope.workspace,`hard-${name}`));
  await assert.rejects(()=>f.store.getConversationSnapshot(f.scope),/链接|link/i);
});

test('拒绝状态符号链接、生命周期身份不一致、重复帖子与未经确认的投递历史',async t=>{
  const f=await fixture(t),file=path.join(f.dir,'swarm-state.json'),outside=path.join(f.scope.workspace,'outside.json');
  await fs.rename(file,outside);
  try {await fs.symlink(outside,file,'file');}catch(e){if(e.code==='EPERM'){await fs.rename(outside,file);t.diagnostic('宿主不允许文件符号链接；硬链接覆盖独立测试');}else throw e;}
  if(await fs.lstat(file).then(x=>x.isSymbolicLink())){await assert.rejects(()=>f.store.getConversationSnapshot(f.scope),/链接|link/i);await fs.unlink(file);await fs.rename(outside,file);}
  await f.write('member-lifecycle.json',{schemaVersion:1,teamId:f.scope.teamId,conversationId:f.scope.conversationId,members:[{memberId:'A',agentPath:'/root/wrong',status:'untracked',lastObservedAt:new Date().toISOString(),usedDispatchIds:[]}]});
  await assert.rejects(()=>f.store.getConversationSnapshot(f.scope),/身份/);await fs.unlink(path.join(f.dir,'member-lifecycle.json'));
  await f.run('post',{actorId:'A',postId:'p',to:['B'],text:'消息'});
  const state=await f.read('swarm-state.json');state.posts[0].deliveries.B.outcome='delivered';await f.write('swarm-state.json',state);
  await assert.rejects(()=>f.store.getConversationSnapshot(f.scope),/投递/);
  state.posts[0].deliveries.B.outcome='pending';state.posts.push(state.posts[0]);await f.write('swarm-state.json',state);await assert.rejects(()=>f.store.getConversationSnapshot(f.scope),/帖子/);
});

test('读看板只探测写锁存在性，不解析可能已被 Windows 移除的锁目录',async t=>{
  const f=await fixture(t);
  const lock=path.join(f.scope.workspace,'.codex-swarm','conversations',f.scope.conversationId+'.member-lifecycle.lock');
  const realpath=fs.realpath;
  t.mock.method(fs,'realpath',async (file,...args)=>{
    if(file===lock)throw Object.assign(new Error('transient lock realpath'),{code:'EBADF'});
    return realpath(file,...args);
  });
  await fs.mkdir(lock);
  await assert.rejects(()=>f.store.getConversationSnapshot(f.scope),/正在写入/);
  await fs.rmdir(lock);
  assert.equal((await f.store.getConversationSnapshot(f.scope)).conversationId,f.scope.conversationId);
});

test('缺少 runtime 明确失败且不初始化；写入中的状态拒绝混合快照',async t=>{
  const f=await fixture(t),lock=path.join(f.scope.workspace,'.codex-swarm','conversations',`${f.scope.conversationId}.member-lifecycle.lock`);
  await fs.mkdir(lock);await assert.rejects(()=>f.store.getConversationSnapshot(f.scope),/写入|重试|忙/);await fs.rmdir(lock);
  await fs.unlink(path.join(f.dir,'swarm-state.json'));await assert.rejects(()=>f.store.getConversationSnapshot(f.scope),/init|初始化|状态/);
  await assert.rejects(()=>fs.access(path.join(f.dir,'swarm-state.json')));
  await assert.rejects(()=>f.store.listConversation({...f.scope,teamId:'../outside'}));
});

test('生命周期 JSON null 不能伪装成缺省状态；索引拒绝重复代次及身份损坏',async t=>{
  const f=await fixture(t);
  await f.write('member-lifecycle.json','null');await assert.rejects(()=>f.store.getConversationSnapshot(f.scope),/生命周期/);
  await fs.unlink(path.join(f.dir,'member-lifecycle.json'));
  const index=path.join(f.scope.workspace,'.codex-swarm','conversations',`${f.scope.conversationId}.json`),value=JSON.parse(await fs.readFile(index,'utf8'));
  await fs.writeFile(index,JSON.stringify({...value,teamIds:[f.scope.teamId,f.scope.teamId]}));await assert.rejects(()=>f.store.listConversation(f.scope),/索引/);
  await fs.writeFile(index,JSON.stringify({...value,workspace:path.dirname(f.scope.workspace)}));await assert.rejects(()=>f.store.getConversationSnapshot(f.scope),/索引/);
});

test('状态目录联接不被跟随；不依赖旧目录或工作区注册表',async t=>{
  const f=await fixture(t),renamed=path.join(f.scope.workspace,'moved-team');
  await fs.writeFile(path.join(f.scope.workspace,'.omo'),'旧目录不可访问');
  assert.equal((await f.store.listConversation(f.scope)).teams.length,1);
  await fs.rename(f.dir,renamed);await fs.symlink(renamed,f.dir,process.platform==='win32'?'junction':'dir');
  await assert.rejects(()=>f.store.getConversationSnapshot(f.scope),/链接|link/i);
  await fs.unlink(f.dir);await fs.rename(renamed,f.dir);
});
