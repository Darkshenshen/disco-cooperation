import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { readPortraits } from '../src/portraits.mjs';

test('all 24 shipped skill originals retain source hashes and dimensions', async () => {
  const manifest=JSON.parse(await readFile(new URL('../assets/disco/skills/manifest.json',import.meta.url),'utf8'));
  assert.equal(manifest.items.length,24);
  for(const item of manifest.items){
    const bytes=await readFile(new URL(`../assets/disco/skills/${item.file}`,import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),item.sha256,item.id);
    assert.equal(bytes.readUInt32BE(16),720);assert.equal(bytes.readUInt32BE(20),1000);
  }
});

test('portrait reads are allowlisted, bounded, deduplicated and preserve original bytes', async () => {
  const result=await readPortraits(['logic','authority','logic']);
  assert.deepEqual(result.portraits.map(p=>p.id),['logic','authority']);
  const bytes=Buffer.from(result.portraits[0].src.split(',')[1],'base64');
  assert.deepEqual(bytes,await readFile(new URL('../assets/disco/skills/logic.png',import.meta.url)));
  for(const ids of [[],['../icon.svg'],['LOGIC'],['logic','authority','logic','authority','logic']]) await assert.rejects(readPortraits(ids));
});

test('browser portrait cache batches and deduplicates concurrent callers with stable mappings', async () => {
  const ui=await import(`../ui/portraits.js?batch=${Date.now()}`);
  assert.equal(ui.portraitFor('leader').id,'authority');
  const ids=Array.from({length:40},(_,i)=>`member-${i}`);
  const mapping=ids.map(id=>ui.portraitFor(id).id);
  assert.deepEqual(ids.map(id=>ui.portraitFor(id).id),mapping);
  const calls=[];const bridge={callServerTool:async ({name,arguments:args})=>{
    assert.equal(name,'teammode_portraits');calls.push(args.ids);
    return {structuredContent:{portraits:args.ids.map(id=>({id,name:'ignored remote label',src:'data:image/png;base64,iVBORw0KGgo='}))}};
  }};
  await Promise.all([ui.ensurePortraits(bridge,ids),ui.ensurePortraits(bridge,ids)]);
  assert.ok(calls.length>1);assert.ok(calls.every(batch=>batch.length<=4));
  assert.equal(calls.flat().length,new Set(mapping).size);
  await ui.ensurePortraits(bridge,ids);assert.equal(calls.flat().length,new Set(mapping).size);
  assert.ok(ui.portraitFor(ids[0]).src.startsWith('data:image/png;base64,'));
});

test('failed or malformed portrait responses remain retryable and cannot cache arbitrary image URLs', async () => {
  const ui=await import(`../ui/portraits.js?retry=${Date.now()}`);const id=ui.portraitFor('retry-me').id;
  await assert.rejects(ui.ensurePortraits({callServerTool:async()=>({isError:true,content:[{type:'text',text:'read failure'}]})},['retry-me']),/read failure/);
  await assert.rejects(ui.ensurePortraits({callServerTool:async()=>({structuredContent:{portraits:[{id,src:'https://example.com/tracker.png'}]}})},['retry-me']),/portrait/i);
  assert.equal(ui.portraitFor('retry-me').src,'');
  await ui.ensurePortraits({callServerTool:async()=>({structuredContent:{portraits:[{id,src:'data:image/png;base64,iVBORw0KGgo='}]}})},['retry-me']);
  assert.ok(ui.portraitFor('retry-me').src);
});
