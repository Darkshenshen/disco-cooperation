import test from 'node:test';
import assert from 'node:assert/strict';

async function api(){const module=await import('../ui/member-history.js').catch(error=>{if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;return null;});assert.ok(module,'member history module must exist');return module;}
const event=(id,type,extra={})=>({id,type,at:'2026-12-04T08:00:00Z',from:'A',to:[],text:`原文 ${id}`,...extra});
const snapshot={team:{id:'current'},members:[{id:'A',name:'界面',focus:'布局',deliverable:'完整面板'},{id:'B',name:'验证'},{id:'old:A',name:'旧成员',sourceTeamId:'old'}],events:[
  event('later','message',{at:'2026-12-04T08:02:00Z',to:['B']}),
  event('incoming','assignment',{from:'leader',to:['A'],seq:1}),
  event('progress','progress',{seq:2}),event('blocker','blocker',{seq:3}),
  event('verified','verification',{from:'leader',memberId:'A',seq:4}),
  event('status','status',{from:'leader',memberId:'A',seq:5}),
  event('unrelated','message',{from:'B',to:['leader']}),
  event('old','message',{from:'old:A',to:['leader']}),
  event('life','lifecycle'),event('tool','tool-call'),event('thought','analysis'),
]};

test('member history includes recorded incoming, outgoing and targeted progress in chronological order',async()=>{
  const {buildMemberHistory}=await api(),before=JSON.stringify(snapshot);
  const result=buildMemberHistory(snapshot,'A');
  assert.equal(result.member.name,'界面');
  assert.deepEqual(result.events.map(e=>e.id),['incoming','progress','blocker','verified','status','later']);
  assert.equal(JSON.stringify(snapshot),before,'does not reorder or change snapshot data');
  assert.equal(result.events.at(-1).text,'原文 later');
});

test('exact member identities isolate old teams and reject unknown, missing and partial member IDs',async()=>{
  const {buildMemberHistory}=await api();
  assert.deepEqual(buildMemberHistory(snapshot,'old:A').events.map(e=>e.id),['old']);
  for(const id of ['missing','old','',null])assert.deepEqual(buildMemberHistory(snapshot,id),{member:null,events:[]});
  assert.deepEqual(buildMemberHistory(null,'leader'),{member:null,events:[]});
  const other={team:{id:'other'},members:[{id:'A'}],events:[event('other-chat','message')]};
  assert.deepEqual(buildMemberHistory(other,'A').events.map(e=>e.id),['other-chat']);
});

test('leader history only includes records involving leader, and a member can have no records',async()=>{
  const {buildMemberHistory}=await api();
  const result=buildMemberHistory(snapshot,'leader');
  assert.equal(result.member.id,'leader');assert.equal(result.member.name,'主协调者');
  assert.deepEqual(new Set(result.events.map(e=>e.id)),new Set(['incoming','verified','status','unrelated','old']));
  assert.deepEqual(buildMemberHistory({...snapshot,events:[]},'A').events,[]);
});

class Element{
  constructor(tag){this.tagName=tag;this.children=[];this.attributes={};this.ownText='';}
  append(...children){this.children.push(...children);}
  setAttribute(key,value){this.attributes[key]=value;}
  set textContent(value){this.ownText=String(value);this.children=[];}
  get textContent(){return this.ownText+this.children.map(child=>child.textContent).join('');}
}
const document={createElement:tag=>new Element(tag)};
function all(node){return [node,...node.children.flatMap(all)];}

test('history DOM exposes full original text, participants, date, type and honest scope without HTML interpretation',async()=>{
  const {createMemberHistoryView}=await api();
  const original='<img src=x onerror=alert(1)>\n'+ '很长的原始消息。'.repeat(250);
  const view=createMemberHistoryView({snapshot:{...snapshot,events:[event('full','message',{to:['B'],text:original})]},memberId:'A',document,name:id=>({A:'界面',B:'验证'}[id]||id),formatTime:at=>`完整时间 ${at}`});
  assert.match(view.textContent,/当前对话中已记录的往来与进度/);
  for(const text of [original,'界面','验证','完整时间 2026-12-04T08:00:00Z','消息','布局','完整面板'])assert.ok(view.textContent.includes(text),text.slice(0,70));
  assert.equal(all(view).some(el=>['img','a'].includes(el.tagName)),false);
  assert.equal(all(view).find(el=>el.className==='member-history-text').textContent,original);
});

test('missing member fails closed and empty history has an explicit empty state',async()=>{
  const {createMemberHistoryView}=await api();
  const missing=createMemberHistoryView({snapshot,memberId:'unknown',document});
  assert.match(missing.textContent,/当前对话中没有该成员/);assert.ok(!missing.textContent.includes('原文'));
  const empty=createMemberHistoryView({snapshot:{...snapshot,events:[]},memberId:'A',document});
  assert.match(empty.textContent,/暂无已记录的往来与进度/);
});

test('archived member and event status are explicitly record state, without rewriting original text',async()=>{
  const {createMemberHistoryView}=await api();const original='原始说明：已归档';
  const data={...snapshot,members:[{id:'A',status:'archived'}],events:[event('archive','status',{status:'archived',text:original})]};
  const view=createMemberHistoryView({snapshot:data,memberId:'A',document});
  assert.equal(all(view).find(el=>el.className==='member-history-status').textContent,'状态：记录已归档');
  assert.equal(all(view).find(el=>el.className==='member-history-text').textContent,original);
  assert.ok(all(view).some(el=>el.tagName==='dd'&&el.textContent==='记录已归档'));
});
