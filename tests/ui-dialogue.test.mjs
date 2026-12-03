import test from 'node:test';
import assert from 'node:assert/strict';
import { eventPresentation, createPortraitLoader } from '../ui/dialogue.js';

test('only actual message records become dialogue; other events keep their factual category',()=>{
  assert.equal(eventPresentation({type:'message',from:'A'}).kind,'dialogue');
  for(const type of ['lifecycle','status','progress','verification','assignment','blocker']) {
    assert.equal(eventPresentation({type,from:'leader'}).kind,'system');
  }
  assert.equal(eventPresentation({type:'lifecycle',from:'leader'}).speaker,'');
  assert.equal(eventPresentation({type:'progress',from:'B'}).speaker,'B');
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
