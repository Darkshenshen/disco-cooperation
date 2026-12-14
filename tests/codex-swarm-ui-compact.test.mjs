import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {communicationCounts,communicationLabel,eventPresentation,lifecycleSummary} from '../ui/dialogue.js';
import {createTranscriptScroll} from '../ui/dialogue-scene.js';

const protocolTypes=['assignment','progress','verification','status','lifecycle','blocker'];
const events=protocolTypes.map((type,index)=>Object.freeze({id:`event-${index}`,type,from:'A',to:[],text:`原始 ${type}\n第二行完整内容`,at:'2026-12-05T00:00:00Z',seq:index}));

test('Swarm non-message protocol events become hints without rewriting their source semantics',()=>{
  for(const event of events){
    const before=JSON.stringify(event),presentation=eventPresentation(event,{compactSystemEvents:true});
    assert.equal(presentation.kind,'system');assert.equal(presentation.layout,'hint');assert.equal(JSON.stringify(event),before);
  }
  const message={type:'message',from:'B',text:'完整消息'};
  assert.deepEqual(eventPresentation(message,{compactSystemEvents:true}),{kind:'dialogue',layout:'dialogue',speaker:'B'});
});

test('legacy default keeps compact protocol cards, clear blockers and lifecycle hints',()=>{
  for(const type of ['assignment','progress','verification','status'])assert.equal(eventPresentation({type}).layout,'compact');
  assert.equal(eventPresentation({type:'blocker'}).layout,'blocker');assert.equal(eventPresentation({type:'lifecycle'}).layout,'hint');
});

class Element {
  constructor(tag,className='',text=''){this.tagName=tag;this.className=className;this.ownText=String(text);this.children=[];this.dataset={};this.attributes={};}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
  setAttribute(key,value){this.attributes[key]=value;}
  get textContent(){return this.ownText+this.children.map(child=>child.textContent).join('');}
}
const all=element=>[element,...element.children.flatMap(all)];
async function render(kind,records){
  // Execute the actual board renderer against a small DOM surface; this checks
  // that the snapshot source selects the option, not just the helper in isolation.
  const source=await fs.readFile(new URL('../ui/app.js',import.meta.url),'utf8');
  const board=source.slice(source.indexOf('function renderBoard()'),source.indexOf('\nfunction renderMembers()'));
  const message=Object.freeze({id:'message',type:'message',from:'B',to:['A'],text:'保留消息全文。'.repeat(100),at:'2026-12-05T00:00:00Z'});
  const snapshot={source:{kind},events:records??[...events,message]},root=new Element('div'),opened=[];
  const node=(tag,className,text)=>new Element(tag,className,text);
  const context={state:{snapshot,tab:'board',limit:100,enteringEvents:new Set()},transcriptScroll:createTranscriptScroll(),boardDisclosureCleanups:[],nextMessageId:0,
    $:()=>root,node,filtered:()=>snapshot.events,sectionLabel:(left,right)=>node('div','label',left+right),communicationCounts,communicationLabel,eventPresentation,lifecycleSummary,
    time:()=> '00:00',eventDetails:event=>opened.push(event),takeEntrance:()=>'',name:id=>id,types:{assignment:'分派',progress:'进展',verification:'验证',status:'状态',lifecycle:'团队事件',blocker:'阻塞'},
    bindMemberChat:()=>node('span'),memberRecordButton:()=>node('button'),avatar:()=>node('span','avatar skill-portrait'),queueMicrotask:()=>{},
    document:{createTextNode:text=>node('#text','',text)},badge:()=>node('span')};
  vm.runInNewContext(board+'\nrenderBoard();',context);
  return {elements:all(root),opened,snapshot,message};
}

test('Swarm board renders one-line clickable hints while messages retain portrait and disclosure controls',async()=>{
  const {elements,opened,snapshot,message}=await render('codex-swarm');
  const hints=elements.filter(el=>el.className==='system-hint');assert.equal(hints.length,6);
  assert.equal(elements.filter(el=>el.className==='event-card').length,1,'only the real message occupies a card');
  const buttons=elements.filter(el=>el.className==='system-hint-button');buttons.forEach(button=>button.onclick());
  assert.deepEqual(opened,events,'detail controls retain the exact original event objects and multiline text');
  assert.match(hints.at(-1).textContent,/阻塞/);
  assert.equal(elements.filter(el=>el.className==='message-portrait').length,1);
  assert.equal(elements.filter(el=>el.className==='message-toggle text-button').length,1);
  assert.ok(elements.some(el=>el.className==='event-text'&&el.textContent.includes(message.text)));
  assert.equal(snapshot.events[0].type,'assignment');
  const stage=elements.find(el=>el.className==='dialogue-stage');
  assert.deepEqual(stage.children.map(el=>el.className),['dialogue-surface','dialogue-scroll','jump-latest']);
  const scroll=stage.children[1];assert.equal(scroll.attributes['aria-label'],'成员对话记录');
  assert.ok(scroll.children.some(el=>el.className==='event-list dialogue-list'),'only transcript is inside scrolling region');
});

test('board separates leader messages, peer messages and pending recipients',async()=>{
  const peer={id:'sent',type:'message',from:'A',to:['B'],channel:'native',deliveryStatus:'delivered',text:'请确认接口'};
  const {elements}=await render('codex-swarm',[peer,
    {...peer,id:'waiting',type:'outbox',to:['leader'],deliveryStatus:'pending'},
    {...peer,id:'job',from:'leader',to:['A'],text:'检查接口'}]);
  assert.match(elements[0].textContent,/已送达 2 · 其中成员互发 1 · 未送达或待确认 1/);
  assert.match(elements[0].textContent,/A（待确认送达）/);
  assert.deepEqual(elements.filter(e=>e.className==='event-target').map(e=>e.textContent),['已送达 → B','→ leader','已送达 → A']);
  assert.match((await render('codex-swarm',events)).elements[0].textContent,/只有任务事件，未登记成员对话/);
});

test('legacy board keeps its existing default layout when the source is not Codex Swarm',async()=>{
  const {elements}=await render('teammode');
  assert.equal(elements.filter(el=>el.className==='system-hint').length,1);
  assert.equal(elements.filter(el=>el.className==='event-card').length,6);
});
