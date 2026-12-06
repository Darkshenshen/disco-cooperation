import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
class Element{
 constructor(tag,cls='',text=''){this.tagName=tag;this.className=cls;this.ownText=String(text);this.children=[];this.dataset={};this.attributes={};this.value='';}
 append(...items){this.children.push(...items);}
 replaceChildren(...items){this.children=items;}
 setAttribute(key,value){this.attributes[key]=value;}
 get textContent(){return this.ownText+this.children.map(x=>x.textContent).join('');}
 set textContent(value){this.ownText=String(value);this.children=[];}
}
const all=root=>[root,...root.children.flatMap(all)];
async function fixture(){
 const source=await fs.readFile(new URL('../ui/app.js',import.meta.url),'utf8');
 const members=source.slice(source.indexOf('function renderMembers()'),source.indexOf('\nfunction renderGraph()'));
 const tabs=source.slice(source.indexOf('function setTab('),source.indexOf('\nconst bridge ='));
 const elements=Object.fromEntries(['members','members-count','member-filter','search','filters'].map(id=>[id,new Element('div')]));
 const state={tab:'members',member:'',query:'',limit:100,snapshot:{members:['A','B','C','D102'].map(id=>({id,name:id,focus:'验收员'})),events:[]},enteringMembers:new Set(),memberActivityIds:new Set()};
 const node=(tag,cls,text)=>new Element(tag,cls,text);
 const context={state,$:id=>elements[id],node,sectionLabel:(a,b)=>node('div','section-label',a+' '+b),empty:(a,b)=>node('div','empty',a+b),takeEntrance:()=>'',latestSpeakerMessage:()=>null,effectiveMemberStatus:()=> 'completed',memberRecentActivity:()=>false,badge:()=>node('span'),avatar:()=>node('span'),bindMemberChat:()=>node('span'),memberRecordButton:()=>node('button','record'),document:{querySelectorAll:()=>[]}};
 vm.createContext(context);vm.runInContext(members+'\n'+tabs,context);context.renderViews=()=>vm.runInContext('renderMembers()',context);
 return {state,elements,render:context.renderViews,tab:value=>context.setTab(value),cards:()=>all(elements.members).filter(x=>x.className.includes('member-row')&&x.tagName==='button')};
}
test('member list counts the same five visible identities including coordinator',async()=>{
 const f=await fixture();f.render();assert.equal(f.cards().length,5);
 assert.match(f.elements.members.textContent,/显示 5 人 \/ 共 5 人（含主协调者）/);
 assert.equal(f.elements['members-count'].textContent,'共 5');
});
test('member and search filtering report shown versus total and can reset together',async()=>{
 const f=await fixture();f.state.member='D102';f.state.query='验收员';f.render();
 assert.equal(f.cards().length,1);assert.match(f.elements.members.textContent,/显示 1 人 \/ 共 5 人/);
 assert.equal(f.elements['members-count'].textContent,'1 / 5');
 f.render();assert.equal(f.cards().length,1,'refresh preserves intentional filter');
 all(f.elements.members).find(x=>x.textContent==='显示全部成员').onclick();
 assert.equal(f.state.member,'');assert.equal(f.state.query,'');assert.equal(f.cards().length,5);
});
test('zero search matches still show total and a usable reset',async()=>{
 const f=await fixture();f.state.query='不存在';f.render();assert.equal(f.cards().length,0);
 assert.match(f.elements.members.textContent,/显示 0 人 \/ 共 5 人/);
 assert.equal(f.elements['members-count'].textContent,'0 / 5');
 all(f.elements.members).find(x=>x.textContent==='显示全部成员').onclick();assert.equal(f.cards().length,5);
});
test('entering members clears inherited filters but rerendering that tab preserves explicit choices',async()=>{
 const f=await fixture();f.state.tab='board';f.state.member='D102';f.state.query='旧关键词';f.elements.search.value=f.state.query;f.elements['member-filter'].value='D102';
 f.tab('members');assert.equal(f.state.member,'');assert.equal(f.state.query,'');assert.equal(f.elements.search.value,'');assert.equal(f.elements['member-filter'].value,'');assert.equal(f.cards().length,5);
 f.state.member='A';f.tab('members');assert.equal(f.cards().length,1);
 f.tab('graph');f.tab('members');assert.equal(f.cards().length,5);
});
