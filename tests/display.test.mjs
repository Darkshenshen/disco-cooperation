import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';

async function factory() {
  assert.equal(await access(new URL('../ui/display.js', import.meta.url)).then(() => true, () => false), true, 'supported display request helper must exist');
  return (await import('../ui/display.js')).createDisplayRequest;
}

test('already fullscreen and unsupported hosts receive no mode or size request', async () => {
  const create = await factory();
  for (const [context, status] of [[{displayMode:'fullscreen'}, 'already-fullscreen'], [{displayMode:'inline'}, 'unsupported'], [{displayMode:'inline',availableDisplayModes:['inline']}, 'unsupported']]) {
    const request = create({getHostContext:()=>context,requestDisplayMode:()=>assert.fail('unavailable or redundant mode request'),sendSizeChanged:()=>assert.fail('must not spoof host width')});
    const result = await request();
    assert.equal(result.status, status);
    if (status === 'unsupported') assert.match(result.note, /宿主/);
  }
});

test('supported inline host receives one bounded fullscreen request even with concurrent callers', async () => {
  const create = await factory();
  const calls=[];
  const request = create({getHostContext:()=>({displayMode:'inline',availableDisplayModes:['inline','fullscreen']}),requestDisplayMode:async(...args)=>{calls.push(args);return {mode:'fullscreen'};}});
  const results=await Promise.all([request(),request(),request()]);
  assert.deepEqual(calls, [[{mode:'fullscreen'},{timeout:4000}]]);
  assert.deepEqual(results.map(r=>r.status), ['requested','requested','requested']);
  assert.ok(results.every(r=>r.mode==='fullscreen' && r.note===''));
});

test('host refusal and errors stay recoverable without retries or invented width', async () => {
  const create = await factory();
  for (const error of [false,true]) {
    let calls=0;
    const request=create({getHostContext:()=>({displayMode:'inline',availableDisplayModes:['fullscreen']}),requestDisplayMode:async()=>{calls++;if(error)throw new Error('Host unavailable');return {mode:'inline'};}});
    const result=await request();
    assert.equal(result.status,error?'error':'declined');
    assert.equal(result.mode,'inline');
    assert.match(result.note,/宿主/);
    await request();
    assert.equal(calls,1);
    assert.equal('width' in result,false);
  }
});
