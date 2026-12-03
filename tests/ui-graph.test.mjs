import test from 'node:test';
import assert from 'node:assert/strict';
import { orderedEvents, filterEvents, graphEdges, replayEvents, memberLastUpdate, decodeToolResult, validateSnapshot } from '../ui/graph.js';

const events = [
  { id: '3', seq: 3, at: '2026-12-03T01:03:00Z', type: 'message', from: 'B', to: ['A'], text: 'Review complete' },
  { id: '1', seq: 1, at: '2026-12-03T01:01:00Z', type: 'message', from: 'leader', to: ['A', 'B', 'A'], text: '实现界面' },
  { id: '2', seq: 2, at: '2026-12-03T01:02:00Z', type: 'status', from: 'A', to: [], memberId: 'A', status: 'active', text: 'Working' },
  { id: '4', seq: 4, at: '2026-12-03T01:04:00Z', type: 'message', from: 'leader', to: ['A'], text: 'Check UI' },
];
test('orders replay by durable sequence without mutating the source', () => {
  assert.deepEqual(orderedEvents(events).map(e => e.id), ['1', '2', '3', '4']);
  assert.equal(events[0].id, '3');
});
test('filters a recipient and case-insensitive text together', () => {
  assert.deepEqual(filterEvents(events, { member: 'A', query: 'REVIEW' }).map(e => e.id), ['3']);
  assert.equal(filterEvents(events, { member: 'B', query: '实现' }).length, 1);
});
test('search resolves human member names as well as durable IDs', () => {
  assert.deepEqual(filterEvents(events,{query:'sidebar',participants:{A:'native-sidebar'}}).map(e=>e.id), ['1','2','3','4']);
});
test('graph counts actual directed messages and deduplicates recipients', () => {
  assert.deepEqual(graphEdges(events).map(({from,to,count}) => ({from,to,count})), [
    {from:'leader',to:'A',count:2}, {from:'leader',to:'B',count:1}, {from:'B',to:'A',count:1},
  ]);
  assert.deepEqual(graphEdges([{type:'status',from:'A',to:['B']}]), []);
});
test('replay never leaks future edges and clamps slider bounds', () => {
  assert.equal(replayEvents(events, 0).length, 0);
  assert.equal(replayEvents(events, 99).length, 4);
  assert.deepEqual(graphEdges(replayEvents(events, 2)).map(e=>e.count), [1,1]);
});
test('later lifecycle events cannot jump before earlier messages during replay', () => {
  const mixed = [...events, {id:'archive',seq:-10,at:'2026-12-03T01:05:00Z',type:'lifecycle',text:'Archived'}];
  assert.equal(orderedEvents(mixed).at(-1).id, 'archive');
  assert.equal(replayEvents(mixed, 1)[0].id, '1');
});
test('last member update is backed by a related record', () => {
  assert.equal(memberLastUpdate('A', events), '2026-12-03T01:04:00Z');
  assert.equal(memberLastUpdate('missing', events), null);
});
test('tool errors and malformed data cannot become empty state', () => {
  assert.throws(() => decodeToolResult({ isError:true, content:[{type:'text',text:'Access denied'}] }), /Access denied/);
  assert.throws(() => decodeToolResult({content:[{type:'text',text:'invalid'}]}), /有效/);
  assert.deepEqual(decodeToolResult({structuredContent:{teams:[]}}), {teams:[]});
  assert.deepEqual(decodeToolResult({content:[{type:'text',text:'{"teams":[]}'}]}), {teams:[]});
});
test('invalid snapshots are explicit errors and malformed recipient arrays do not crash helpers', () => {
  assert.throws(() => validateSnapshot({team:{},members:[],events:{}}), /记录格式/);
  assert.throws(() => validateSnapshot({team:{id:'x'},members:[],events:[{type:{}}]}), /记录格式/);
  assert.deepEqual(graphEdges([{type:'message',from:'A',to:'B'}]), []);
  assert.deepEqual(filterEvents([{type:'unknown',to:null}], {member:'B'}), []);
  assert.throws(() => validateSnapshot({team:{id:'x'},members:[],events:[{id:'bad',type:'message',text:'x',from:{id:'A'},to:[]}]}), /记录格式/);
  assert.deepEqual(graphEdges([{type:'message',from:{id:'A'},to:['B']}]), []);
});
