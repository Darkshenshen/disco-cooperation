import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {atomic} from '../skills/disco-cooperation/scripts/swarm-files.mjs';
import {createSwarmRuntime} from '../skills/disco-cooperation/scripts/runtime.mjs';
async function fixture(t){const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'swarm-atomic-')));t.after(()=>fs.rm(root,{recursive:true,force:true}));return root;}
test('atomic replacement retries transient reader sharing failures without deleting the old destination',async t=>{
 const root=await fixture(t),file=path.join(root,'state.json');await fs.writeFile(file,'old');const rename=fs.rename;let calls=0;
 t.mock.method(fs,'rename',async(from,to)=>{calls++;assert.equal(await fs.readFile(file,'utf8'),'old');if(calls<=2)throw Object.assign(Error('reader sharing'),{code:'EPERM'});return rename(from,to);});
 await atomic(file,{new:true});assert.equal(calls,3);assert.deepEqual(JSON.parse(await fs.readFile(file,'utf8')),{new:true});assert.deepEqual(await fs.readdir(root),['state.json']);
});
test('permanent replacement denial is bounded, preserves the original and cleans its own temporary file',async t=>{
 const root=await fixture(t),file=path.join(root,'state.json');await fs.writeFile(file,'old');let calls=0;
 t.mock.method(fs,'rename',async()=>{calls++;throw Object.assign(Error('permission denied'),{code:'EACCES'});});
 await assert.rejects(atomic(file,{new:true}),{code:'EACCES'});assert.ok(calls>1&&calls<=8);assert.equal(await fs.readFile(file,'utf8'),'old');assert.deepEqual(await fs.readdir(root),['state.json']);
});
test('non-transient errors are not retried',async t=>{
 const root=await fixture(t);let calls=0;t.mock.method(fs,'rename',async()=>{calls++;throw Object.assign(Error('invalid destination'),{code:'ENOENT'});});
 await assert.rejects(atomic(path.join(root,'state.json'),{}),{code:'ENOENT'});assert.equal(calls,1);assert.deepEqual(await fs.readdir(root),[]);
});
test('lifecycle writes use the same resilient replacement while preserving dispatch credentials',async t=>{
 const workspace=await fixture(t),api=createSwarmRuntime();const boot=await api.run('init',{workspace,conversationId:'atomic-chat',actorId:'leader',goal:'并发读取可靠写入'});
 await api.run('add-member',{...boot.scope,actorId:'leader',memberId:'A',role:'实现',taskName:'atomic_worker'});
 const rename=fs.rename;let calls=0;t.mock.method(fs,'rename',async(from,to)=>{if(to.endsWith('member-lifecycle.json')&&++calls<=2)throw Object.assign(Error('reader sharing'),{code:'EPERM'});return rename(from,to);});
 const check=await api.run('life-check',{...boot.scope,memberId:'A',nativeNotSpawned:true});assert.equal(check.decision,'reuse');assert.equal(calls,3);
 const state=JSON.parse(await fs.readFile(path.join(boot.teamDir,'member-lifecycle.json'),'utf8'));assert.equal(state.members[0].pending.checkId,check.checkId);
});
