import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createStore } from '../src/store.mjs';

const base = fileURLToPath(new URL('../../../work/teammode-ui-run/', import.meta.url));
async function fixture(t) {
  await fs.mkdir(base, { recursive: true });
  const dir = await fs.mkdtemp(path.join(base, 'store-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const workspace = path.join(dir, 'workspace');
  const teamDir = path.join(workspace, '.omo', 'teams', 'team-test');
  await fs.mkdir(teamDir, { recursive: true });
  const state = { sessionId:'team-test', teamId:'uuid-test', teamName:'Test', status:'active', updatedAt:'2026-01-01T00:00:00.000Z', members:[{id:'A',name:'Alpha',status:'active',agentPath:'/root/alpha'}], log:[{ts:'2026-01-01T00:00:00.000Z',event:'created',detail:'created Test'}] };
  await fs.writeFile(path.join(teamDir,'team.json'), JSON.stringify(state));
  const registryPath = path.join(dir,'registry.json');
  return { dir, workspace, teamDir, registryPath, store:createStore({registryPath}), state };
}
const input = f => ({workspace:f.workspace,teamId:'team-test',type:'message',from:'A',to:['leader'],text:'Delivered native message'});
test('explicit registration, schema, and immutable upstream team state', async t => {
  const f=await fixture(t);
  await assert.rejects(f.store.getSnapshot(input(f)), /registered/i);
  await f.store.registerWorkspace(f.workspace);
  await f.store.registerWorkspace(f.workspace);
  assert.equal((await f.store.listTeams()).teams.length,1);
  const before=await fs.readFile(path.join(f.teamDir,'team.json'),'utf8');
  const e=await f.store.recordEvent(input(f));
  const snapshot=await f.store.getSnapshot(input(f));
  assert.equal(snapshot.schemaVersion,1);
  assert.equal(snapshot.events.filter(x=>x.type==='message').length,1);
  assert.equal(e.seq,1);
  assert.equal(snapshot.members[0].model,undefined);
  assert.equal(await fs.readFile(path.join(f.teamDir,'team.json'),'utf8'),before);
});
test('rejects traversal, unknown participants, missing and malformed teams',async t=>{
  const f=await fixture(t); await f.store.registerWorkspace(f.workspace);
  for(const teamId of ['../team-test','a/b','a\\b','..','C:escape']) await assert.rejects(f.store.getSnapshot({...input(f),teamId}),/team/i);
  await assert.rejects(f.store.recordEvent({...input(f),from:'unknown'}),/participant/i);
  await assert.rejects(f.store.getSnapshot({...input(f),teamId:'missing'}),/missing|ENOENT/i);
  await fs.writeFile(path.join(f.teamDir,'team.json'),'{broken');
  await assert.rejects(f.store.getSnapshot(input(f)),/invalid|corrupt/i);
  const listing=await f.store.listTeams(); assert.equal(listing.teams.length,0); assert.equal(listing.warnings.length,1);
});
test('rejects team and ancestor junction escape',async t=>{
  const f=await fixture(t); await f.store.registerWorkspace(f.workspace);
  const outside=path.join(f.dir,'outside'); await fs.mkdir(outside);
  await fs.symlink(outside,path.join(f.workspace,'.omo','teams','escape'),'junction');
  await assert.rejects(f.store.getSnapshot({...input(f),teamId:'escape'}),/link|boundary|outside/i);
  await fs.rename(path.join(f.workspace,'.omo'),path.join(f.workspace,'original'));
  await fs.symlink(outside,path.join(f.workspace,'.omo'),'junction');
  await assert.rejects(f.store.getSnapshot(input(f)),/link|boundary|outside/i);
});
test('cross-process concurrent writes are durable, unique and contiguous',async t=>{
  const f=await fixture(t); await f.store.registerWorkspace(f.workspace);
  const cli=fileURLToPath(new URL('../scripts/event.mjs',import.meta.url));
  await Promise.all(Array.from({length:12},(_,i)=>new Promise((resolve,reject)=>{
    const p=spawn(process.execPath,[cli,'record','--registry',f.registryPath,'--workspace',f.workspace,'--team','team-test','--type','message','--from','A','--to','leader','--text',`Message ${i}`],{windowsHide:true});
    let err=''; p.stderr.on('data',b=>err+=b); p.on('error',reject); p.on('exit',c=>c===0?resolve():reject(new Error(err)));
  })));
  const events=(await f.store.getSnapshot(input(f))).events.filter(x=>x.type==='message');
  assert.deepEqual(events.map(x=>x.seq),Array.from({length:12},(_,i)=>i+1));
  assert.equal(new Set(events.map(x=>x.id)).size,12);
  assert.equal(new Set(events.map(x=>x.text)).size,12);
});
test('corrupt committed event fails visibly; unfinished temp files are reported',async t=>{
  const f=await fixture(t); await f.store.registerWorkspace(f.workspace); await f.store.recordEvent(input(f));
  const events=path.join(f.teamDir,'ui-events');
  await fs.writeFile(path.join(events,'.interrupted.tmp'),'partial');
  assert.match((await f.store.getSnapshot(input(f))).warnings.join(' '),/unfinished/i);
  await fs.writeFile(path.join(events,'000000000002.json'),'{broken');
  await assert.rejects(f.store.getSnapshot(input(f)),/invalid|corrupt/i);
  await assert.rejects(f.store.recordEvent(input(f)),/invalid|corrupt/i);
});
test('upstream dotted session IDs and free-form member IDs remain compatible',async t=>{
  const f=await fixture(t); await f.store.registerWorkspace(f.workspace);
  const teamId='team.release-1'; const teamDir=path.join(f.workspace,'.omo','teams',teamId);
  await fs.rename(f.teamDir,teamDir);
  f.state.sessionId=teamId; f.state.members[0].id='worker.one / 中文';
  f.state.log[0].ts='2026-01-01T08:00:00+08:00';
  await fs.writeFile(path.join(teamDir,'team.json'),JSON.stringify(f.state));
  await f.store.recordEvent({...input(f),teamId,from:f.state.members[0].id});
  const s=await f.store.getSnapshot({...input(f),teamId});
  assert.equal(s.members[0].id,f.state.members[0].id);
  assert.equal(s.events[0].at,'2026-01-01T00:00:00.000Z');
});
test('rejects hard-linked state and reports a disappearing registered root',async t=>{
  const f=await fixture(t); await f.store.registerWorkspace(f.workspace);
  await fs.link(path.join(f.teamDir,'team.json'),path.join(f.dir,'linked.json'));
  await assert.rejects(f.store.getSnapshot(input(f)),/hard.link/i);
  await fs.rename(f.workspace,path.join(f.dir,'moved'));
  const result=await f.store.listTeams(); assert.equal(result.teams.length,0); assert.equal(result.warnings.length,1);
});
