import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile),root=fileURLToPath(new URL('../',import.meta.url));
async function fixture(t){
 const dir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'disco-install-')));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const home=path.join(dir,'home'),source=path.join(dir,'resources');
 for(const name of ['disco-cooperation','codex-swarm'])await fs.cp(path.join(root,'skills',name),path.join(source,name),{recursive:true});
 const install=()=>exec(process.execPath,[path.join(root,'scripts/install-cooperation-skills.mjs'),'--source',source,'--codex-home',home]);
 return {dir,home,source,install};
}
test('new and compatibility skills install outside repo and share existing conversation state',async t=>{
 const f=await fixture(t);await f.install();
 const workspace=path.join(f.dir,'workspace');await fs.mkdir(workspace);
 const call=async(name,command,input)=>{
  const file=path.join(f.dir,'input.json');await fs.writeFile(file,JSON.stringify(input));
  return JSON.parse((await exec(process.execPath,[path.join(f.home,'skills',name,'scripts/swarm.mjs'),command,'--input',file],{cwd:f.dir})).stdout);
 };
 const input={workspace,conversationId:'same-chat',actorId:'leader',goal:'保留旧会话'};
 const old=await call('codex-swarm','init',input),current=await call('disco-cooperation','init',input);
 assert.deepEqual(current.scope,old.scope);
 await call('disco-cooperation','add-member',{...current.scope,actorId:'leader',memberId:'A',role:'实施',taskName:'worker_a'});
 assert.deepEqual(await call('codex-swarm','status',{...old.scope,actorId:'leader'}),await call('disco-cooperation','status',{...current.scope,actorId:'leader'}));
 await assert.rejects(call('codex-swarm','status',{...old.scope,conversationId:'other-chat',actorId:'leader'}));
 assert.deepEqual(await fs.readdir(workspace),['.codex-swarm']);
});
test('upgrade backs up both installed skills and replaces stale files',async t=>{
 const f=await fixture(t);
 for(const name of ['disco-cooperation','codex-swarm']){
  const target=path.join(f.home,'skills',name);await fs.mkdir(target,{recursive:true});await fs.writeFile(path.join(target,'custom.txt'),name);
 }
 const result=JSON.parse((await f.install()).stdout);
 for(const name of ['disco-cooperation','codex-swarm']){
  assert.equal(await fs.readFile(path.join(result.backup,name,'custom.txt'),'utf8'),name);
  await assert.rejects(fs.stat(path.join(f.home,'skills',name,'custom.txt')),{code:'ENOENT'});
  assert.match(await fs.readFile(path.join(f.home,'skills',name,'SKILL.md'),'utf8'),new RegExp('name: '+name+'\\n'));
 }
 await f.install();
 assert.equal(await fs.readFile(path.join(result.backup,'codex-swarm','custom.txt'),'utf8'),'codex-swarm');
});
test('incomplete skill package fails before modifying existing installation',async t=>{
 const f=await fixture(t);await f.install();
 const entry=path.join(f.home,'skills/disco-cooperation/SKILL.md'),before=await fs.readFile(entry,'utf8');
 await fs.unlink(path.join(f.source,'codex-swarm/SKILL.md'));
 await assert.rejects(f.install());assert.equal(await fs.readFile(entry,'utf8'),before);
});
