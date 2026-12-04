import test from 'node:test';
import assert from 'node:assert/strict';
import { eventPresentation, createPortraitLoader } from '../ui/dialogue.js';
import * as dialogue from '../ui/dialogue.js';

test('lifecycle hints summarize known state changes without changing original history',()=>{
  assert.equal(typeof dialogue.lifecycleSummary,'function');
  const event={type:'lifecycle',text:'add-member: member A (area): English original role'};
  const original=JSON.stringify(event);
  assert.equal(dialogue.lifecycleSummary(event),'成员 A 加入团队');
  assert.equal(JSON.stringify(event),original);
  assert.equal(dialogue.lifecycleSummary({type:'lifecycle',text:'created: team 中文验收团队'}),'团队已创建 · 中文验收团队');
  assert.equal(dialogue.lifecycleSummary({type:'lifecycle',text:'custom: 原始内容\n第二行'}),'custom: 原始内容 第二行');
  assert.equal(eventPresentation(event).layout,'hint');
  assert.equal(eventPresentation({type:'blocker',from:'A',text:'依赖尚未就绪'}).layout,'blocker');
  assert.equal(eventPresentation({type:'progress',from:'A'}).layout,'compact');
  assert.equal(eventPresentation({type:'message',from:'A'}).layout,'dialogue');
});

test('only actual message records become dialogue; other events keep their factual category',()=>{
  assert.equal(eventPresentation({type:'message',from:'A'}).kind,'dialogue');
  for(const type of ['lifecycle','status','progress','verification','assignment','blocker']) {
    assert.equal(eventPresentation({type,from:'leader'}).kind,'system');
  }
  assert.equal(eventPresentation({type:'lifecycle',from:'leader'}).speaker,'');
  assert.equal(eventPresentation({type:'progress',from:'B'}).speaker,'B');
});

test('archive hints describe persisted records and preserve source text',()=>{
  for(const [text,expected] of [
    ['archive: team demo','团队记录已归档'],
    ['archive: member B','成员 B 记录已归档'],
    ['archive-member: member B','成员 B 记录已归档'],
    ['set-status: member B -> archived','成员 B记录已归档'],
  ]){
    const event={type:'lifecycle',text};assert.equal(dialogue.lifecycleSummary(event),expected);assert.equal(event.text,text);
  }
});

test('portrait loading coalesces refreshes and suppresses automatic retries after failure',async()=>{
  let calls=0;const loader=createPortraitLoader(async()=>{calls++;throw new Error('unavailable');});
  await assert.rejects(loader.load('team1',['A']),/unavailable/);
  assert.equal(await loader.load('team1',['A']),false);
  assert.equal(calls,1);
  await assert.rejects(loader.load('team1',['A'],true),/unavailable/);
  assert.equal(calls,2);
});

test('stale portrait responses cannot commit after a team change or invalidate newer work',async()=>{
  const pending=[];const loader=createPortraitLoader(()=>new Promise(resolve=>pending.push(resolve)));
  const first=loader.load('old',['A']);
  const same=loader.load('old',['A']);
  assert.equal(pending.length,1);
  const second=loader.load('new',['B']);
  pending[0]();assert.equal(await first,false);assert.equal(await same,false);
  pending[1]();assert.equal(await second,true);
  assert.equal(await loader.load('new',['B']),false);
  const third=loader.load('third',['C']);loader.invalidate();pending[2]();
  assert.equal(await third,false);
});
