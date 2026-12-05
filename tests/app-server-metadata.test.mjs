import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const parent='11111111-1111-4111-8111-111111111111';
async function api(){const result=await import('../src/app-server-metadata.mjs').catch(error=>{if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;return null;});assert.ok(result,'bounded official metadata adapter must exist');return result;}
async function fixture(t,mode='normal'){
  const base=fileURLToPath(new URL('../../../work/teammode-ui-run/',import.meta.url));await fs.mkdir(base,{recursive:true});
  const dir=await fs.mkdtemp(path.join(base,'app-server-metadata-')),log=path.join(dir,'calls.jsonl');
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const {createAppServerMetadataReader}=await api();
  // The same budget also covers starting the schema CLI. Under parallel tests,
  // 250 ms can expire there before the hanging RPC is ever reached.
  return {read:createAppServerMetadataReader({executable:process.execPath,executableArgs:[fileURLToPath(new URL('./fixtures/member-chat-cli.mjs',import.meta.url)),'--test-log',log,'--test-mode',mode],timeoutMs:3000}),calls:async()=> (await fs.readFile(log,'utf8')).trim().split('\n').map(JSON.parse)};
}
test('official CLI reader scopes every page, opts out of history, projects metadata and closes its process',async t=>{
  const {read,calls}=await fixture(t),result=await read(parent);
  assert.equal(result.parent.id,parent);assert.equal(result.threads.length,1);
  assert.ok(!JSON.stringify(result).includes('must not escape'));assert.ok(!JSON.stringify(result).includes('turns'));
  const trace=await calls(),requests=trace.filter(row=>row.method);
  assert.deepEqual(new Set(requests.map(row=>row.method)),new Set(['initialize','initialized','thread/read','thread/list']));
  assert.equal(requests[0].params.capabilities.experimentalApi,true);
  for(const row of requests.filter(row=>row.method==='thread/list')){
    assert.equal(row.params.ancestorThreadId,parent);assert.equal(row.params.useStateDbOnly,true);assert.deepEqual(row.params.sourceKinds,['subAgentThreadSpawn']);
  }
  assert.equal(requests.filter(row=>row.method==='thread/list').length,3,'both archived states and scoped pagination');
  assert.equal(requests.find(row=>row.method==='thread/read').params.includeTurns,false);
  const pid=trace.find(row=>row.kind==='start').pid;assert.throws(()=>process.kill(pid,0),'temporary server must have exited');
  await read(parent);assert.equal((await calls()).filter(row=>row.kind==='schema').length,1,'capabilities checked once, not every click');
});
test('unsupported CLI schema cannot fall back to unfiltered listing and remains retryable',async t=>{
  const {read,calls}=await fixture(t,'unsupported');
  await assert.rejects(read(parent),/支持|过滤/);await assert.rejects(read(parent));
  const trace=await calls();assert.equal(trace.filter(row=>row.kind==='schema').length,2);assert.equal(trace.some(row=>row.kind==='start'),false);
});
test('invalid parent IDs never start a CLI, while hanging RPC times out and closes its process',async t=>{
  const {read,calls}=await fixture(t,'hang');
  await assert.rejects(read('../other'));await assert.rejects(calls(),/ENOENT/);
  await assert.rejects(read(parent),/超时/);
  const pid=(await calls()).find(row=>row.kind==='start').pid;assert.throws(()=>process.kill(pid,0));
});
