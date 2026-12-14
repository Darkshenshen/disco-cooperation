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

test('only the leader uses the original in-game Harry portrait, with stable per-chat skill choices', async () => {
  const ui=await import('../ui/portraits.js?leader');
  const manifest=JSON.parse(await readFile(new URL('../assets/disco/skills/manifest.json',import.meta.url),'utf8'));
  const skills=new Set(manifest.items.map(item=>item.id));
  const choices=chat=>Array.from({length:512},(_,i)=>ui.portraitFor('agent-'+i,chat).id);
  assert.deepEqual(new Set(choices('chat-a')),skills);
  assert.notDeepEqual(choices('chat-a'),choices('chat-b'));
  const bridge={callServerTool:async ({arguments:{ids}})=>({structuredContent:await readPortraits(ids)})};
  await ui.ensurePortraits(bridge,['leader','agent-0'],'chat-a');
  const leader=ui.portraitFor('leader','chat-a');
  assert.equal(leader.name,'哈利·杜博阿');
  assert.deepEqual(ui.portraitFor('leader','chat-b'),leader);
  const bytes=Buffer.from(leader.src.split(',')[1],'base64');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),'05243b42f0f7e4977fba909996639b31f49c14dc43babd9ef2aeef8976cea92d');
  const child=ui.portraitFor('agent-0','chat-a');
  assert.ok(skills.has(child.id));
  assert.deepEqual(Buffer.from(child.src.split(',')[1],'base64'),await readFile(new URL('../assets/disco/skills/'+child.id+'.png',import.meta.url)));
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
  assert.equal(ui.portraitFor('leader').id,'harry');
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
