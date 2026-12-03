import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOverview, latestSpeakerMessage, createRecordTracker, effectiveMemberStatus, memberRecentActivity } from '../ui/overview.js';

test('recorded progress distinguishes complete from reported, archived and blocked members',()=>{
  const snapshot={team:{id:'t',name:'Real team'},members:['complete','completed','reported','archived','blocked','active','pending','unknown'].map((status,i)=>({id:String(i),status})),events:[]};
  const {progress,workstreams}=buildOverview(snapshot);
  assert.deepEqual(progress,{total:8,completed:2,reported:1,archived:1,blocked:1,active:1,pending:1,other:1,ratio:0.25});
  assert.equal(workstreams.length,8);
  assert.equal(workstreams.every(w=>w.latest===null),true);
});

test('goal and coordinator summary use recorded text, while workstreams remain actual roster members',()=>{
  const events=[
    {id:'late',seq:3,at:'2026-12-03T08:03:00Z',type:'message',from:'leader',to:['A'],text:'Please verify'},
    {id:'goal',seq:1,at:'2026-12-03T08:01:00Z',type:'assignment',from:'leader',to:['A'],text:'Build the requested layout'},
    {id:'archive',seq:4,at:'2026-12-03T08:04:00Z',type:'lifecycle',from:'leader',to:[],text:'Archived log'},
    {id:'old-complete',seq:2,at:'2026-12-03T08:02:00Z',type:'status',from:'A',memberId:'A',status:'completed',text:'Old completion record'},
  ];
  const result=buildOverview({team:{id:'t',name:'Layout'},members:[{id:'A',name:'UI',focus:'Interface',deliverable:'Working view',status:'reported'}],events});
  assert.equal(result.goal.title,'Layout');assert.equal(result.goal.description,'Build the requested layout');
  assert.equal(result.coordinator.latest.id,'late');
  assert.equal(result.workstreams[0].latest.id,'late');
  assert.equal(result.workstreams[0].recordCount,3);
  assert.equal(result.progress.completed,1,'explicit targeted completed evidence persists through an unrelated later message');
  assert.equal(result.workstreams[0].deliverable,'Working view');
});

test('explicit acceptance can complete a reported member, but later targeted work reopens it',()=>{
  const member={id:'A',status:'reported'};
  const completed={id:'done',seq:1,type:'verification',memberId:'A',status:'completed',text:'Accepted'};
  assert.equal(effectiveMemberStatus(member,[completed]),'completed');
  assert.equal(effectiveMemberStatus(member,[completed,{id:'active',seq:2,type:'status',memberId:'A',status:'active'}]),'active');
  assert.equal(effectiveMemberStatus(member,[completed,{id:'assignment',seq:2,type:'assignment',to:['A'],text:'New slice'}]),'active');
  assert.equal(effectiveMemberStatus(member,[{...completed,memberId:undefined,to:['A']}]),'reported');
  assert.equal(effectiveMemberStatus({id:'A',status:'archived'},[]),'archived');
  assert.equal(effectiveMemberStatus(member,[{id:'text',type:'message',from:'leader',to:['A'],text:'Completed'}]),'reported');
  assert.equal(effectiveMemberStatus(member,[{id:'initial',type:'assignment',to:['A'],text:'Initial assignment'}]),'reported','old initial assignment cannot overwrite the current reported roster state');
});

test('empty or missing goal data is explicit and never manufactures task counts',()=>{
  const result=buildOverview({team:{id:'t'},members:[],events:[]});
  assert.equal(result.goal.title,'t');assert.equal(result.goal.description,'');
  assert.equal(result.progress.total,0);assert.equal(result.progress.ratio,0);
  assert.equal(result.coordinator.latest,null);assert.deepEqual(result.workstreams,[]);
  assert.equal(buildOverview({team:{id:'t',name:'Named',goal:'Explicit goal'},members:[],events:[]}).goal.description,'Explicit goal');
});

test('replay status uses only targeted evidence when its roster baseline is unknown',()=>{
  const member={id:'A',status:'unknown'};
  const active={id:'active',seq:1,type:'status',memberId:'A',status:'active'};
  const blocked={id:'blocked',seq:2,type:'blocker',memberId:'A',status:'blocked'};
  assert.equal(effectiveMemberStatus(member,[]),'unknown');
  assert.equal(effectiveMemberStatus(member,[active]),'active');
  assert.equal(effectiveMemberStatus(member,[active,blocked]),'blocked');
  for(const status of ['reported','archived','waiting','idle'])assert.equal(effectiveMemberStatus(member,[active,{id:'later',seq:3,type:'status',memberId:'A',status}]),status);
  assert.equal(effectiveMemberStatus(member,[{...active,memberId:'B'}]),'unknown');
  assert.equal(effectiveMemberStatus(member,[{...active,memberId:undefined,to:['A']}]),'unknown');
  assert.equal(effectiveMemberStatus(member,[{id:'assign',seq:1,type:'assignment',to:['A']}]),'active');
});

test('recent member activity reflects a valid own-message timestamp within sixty seconds',()=>{
  const now=Date.parse('2026-12-03T10:00:00Z');
  const events=[{id:'own',type:'message',from:'A',at:'2026-12-03T09:59:30Z'},{id:'incoming',type:'message',from:'leader',to:['B'],at:'2026-12-03T10:00:00Z'}];
  assert.equal(memberRecentActivity(latestSpeakerMessage('A',events),now),true);
  assert.equal(memberRecentActivity(latestSpeakerMessage('B',events),now),false);
  assert.equal(memberRecentActivity({...events[0],at:'2026-12-03T09:58:59Z'},now),false);
  assert.equal(memberRecentActivity({...events[0],at:'2026-12-03T10:00:01Z'},now),false);
  assert.equal(memberRecentActivity({...events[0],at:'invalid'},now),false);
});

test('member preview uses their own actual message, not incoming messages or lifecycle text',()=>{
  const events=[{id:'a',seq:1,type:'message',from:'A',text:'My report'},{id:'b',seq:2,type:'message',from:'leader',to:['A'],text:'Incoming'},{id:'c',seq:3,type:'lifecycle',from:'A',text:'Archive'}];
  assert.equal(latestSpeakerMessage('A',events).id,'a');
  assert.equal(latestSpeakerMessage('missing',events),null);
});

test('entrance tracking ignores the first snapshot and repeated polling, tracking only new IDs',()=>{
  const tracker=createRecordTracker();
  assert.deepEqual([...tracker.update('team1',['a','b'])],[]);
  assert.deepEqual([...tracker.update('team1',['a','b','c'])],['c']);
  assert.deepEqual([...tracker.update('team1',['a','b','c'])],[]);
  assert.deepEqual([...tracker.update('team2',['d'])],[]);
});
