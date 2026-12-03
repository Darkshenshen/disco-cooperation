import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
async function helpers(){assert.equal(await access(new URL('../ui/swarm-graph.js',import.meta.url)).then(()=>true,()=>false),true,'dossier graph helper exists');return import('../ui/swarm-graph.js');}
const snapshot={team:{id:'t',status:'active'},members:[{id:'A',name:'Alpha',status:'reported'},{id:'B',name:'Beta',status:'complete'}]};
const messages=[{id:'m1',seq:1,at:'2026-12-03T10:00:00Z',type:'message',from:'leader',to:['A'],text:'First'},{id:'m2',seq:2,at:'2026-12-03T10:00:01Z',type:'message',from:'A',to:['B'],text:'Second'}];
test('dossier includes coordinator and real workstreams even without messages',async()=>{const {buildSwarmGraph}=await helpers();const model=buildSwarmGraph(snapshot,[],{live:true});assert.deepEqual(model.nodes.map(n=>n.id),['leader','A','B']);assert.deepEqual(model.edges,[]);assert.equal(model.nodes[0].x,0);assert.equal(model.nodes[0].y,0);assert.equal(model.nodes[1].status,'reported');assert.equal(model.nodes[2].status,'complete');assert.equal(new Set(model.nodes.map(n=>`${n.x},${n.y}`)).size,3);});
test('graph derives only filtered replay edges and does not leak current statuses into history',async()=>{const {buildSwarmGraph}=await helpers();const model=buildSwarmGraph(snapshot,messages.slice(0,1),{live:false});assert.deepEqual(model.edges.map(e=>[e.from,e.to,e.count]),[['leader','A',1]]);assert.equal(model.nodes.find(n=>n.id==='B').status,'unknown');const historical=buildSwarmGraph(snapshot,[{...messages[0],from:'former-member'}],{live:true});assert.equal(historical.nodes.find(n=>n.id==='former-member').historical,true);});
test('new message activity is finite and never retriggered by unchanged polling or filter changes',async()=>{const {buildSwarmGraph,graphMotion}=await helpers();const before=buildSwarmGraph(snapshot,messages.slice(0,1),{live:true}),after=buildSwarmGraph(snapshot,messages,{live:true});const options={active:true,live:true,motionKey:'t',now:Date.parse('2026-12-03T10:00:02Z')};assert.deepEqual(graphMotion(null,after,options).messages,[]);const previous={model:before,motionKey:'t',active:true};assert.deepEqual(graphMotion(previous,after,options).messages.map(m=>m.id),['m2']);assert.deepEqual(graphMotion({model:after,motionKey:'t',active:true},after,options).messages,[]);assert.deepEqual(graphMotion(previous,after,{...options,motionKey:'filtered'}).messages,[]);assert.deepEqual(graphMotion(previous,after,{...options,reducedMotion:true}).messages,[]);assert.deepEqual(graphMotion(previous,after,{...options,active:false}).messages,[]);assert.deepEqual(graphMotion(previous,after,{...options,now:Date.parse('2026-12-04T10:00:00Z')}).messages,[]);assert.deepEqual(graphMotion(previous,after,{...options,live:false,now:Date.parse('2026-12-04T10:00:00Z')}).messages.map(m=>m.id),['m2']);});
test('roster movement keeps keyed identities and has a nonoverlapping dossier layout',async()=>{const {buildSwarmGraph,graphMotion}=await helpers();const roster={...snapshot,members:Array.from({length:20},(_,i)=>({id:`M${i}`}))};const before=buildSwarmGraph(roster,[],{live:true});assert.equal(new Set(before.nodes.map(n=>`${n.x},${n.y}`)).size,21);const after=buildSwarmGraph({...roster,members:[...roster.members].reverse()},[],{live:true});const motion=graphMotion({model:before,motionKey:'t',active:true},after,{active:true,live:true,motionKey:'t'});assert.ok(motion.moved.length>0);assert.deepEqual(new Set(before.nodes.map(n=>n.id)),new Set(after.nodes.map(n=>n.id)));});
test('dossier arrows avoid every opaque card including intervening rows',async()=>{
  const {buildSwarmGraph,edgeCurve}=await helpers();
  const roster={...snapshot,members:Array.from({length:8},(_,i)=>({id:`M${i}`}))};
  for(const columns of [1,2]){
    const model=buildSwarmGraph(roster,[],{columns});
    if(columns===1)assert.equal(new Set(model.nodes.map(n=>n.x)).size,1,'narrow panels use a single readable column');
    for(const a of model.nodes)for(const b of model.nodes){
      const curve=edgeCurve(a,b,true);
      for(let step=0;step<=100;step++){
        const p=curve.point(step/100);
        for(const node of model.nodes)assert.ok(Math.abs(p.x-node.x)>110||Math.abs(p.y-node.y)>54,`${a.id} → ${b.id} must not cross ${node.id}`);
      }
    }
  }
});
test('reciprocal arrows use distinct routes and every route fits the canvas',async()=>{
  const {buildSwarmGraph,edgeCurve}=await helpers();
  const events=[...messages,{...messages[0],id:'back',from:'A',to:['leader']},{...messages[0],id:'long',from:'B',to:['leader']},{...messages[0],id:'self',from:'A',to:['A']}];
  for(const columns of [1,2]){
    const model=buildSwarmGraph(snapshot,events,{columns}),[left,top,width,height]=model.viewBox;
    const a=model.nodes[0],b=model.nodes[1];
    assert.notDeepEqual(edgeCurve(a,b,true).point(.5),edgeCurve(b,a,true).point(.5));
    for(const edge of model.edges){const curve=edgeCurve(model.nodes.find(n=>n.id===edge.from),model.nodes.find(n=>n.id===edge.to),true);for(let step=0;step<=100;step++){const p=curve.point(step/100);assert.ok(p.x>=left&&p.x<=left+width&&p.y>=top&&p.y<=top+height);}}
  }
});
test('live graph honors targeted completion evidence without leaking it into earlier replay',async()=>{const {buildSwarmGraph}=await helpers();const completion={id:'done',seq:3,at:'2026-12-03T10:00:03Z',type:'verification',from:'leader',to:[],memberId:'A',status:'completed',text:'Accepted'};const full={...snapshot,events:[...messages,completion]};assert.equal(buildSwarmGraph(full,messages,{live:true}).nodes.find(n=>n.id==='A').status,'completed');assert.equal(buildSwarmGraph(full,messages,{live:false}).nodes.find(n=>n.id==='A').status,'unknown');});
test('historical blocked evidence is visible and self-message loops stay within the canvas',async()=>{const {buildSwarmGraph,edgeCurve}=await helpers();const events=[{id:'blocked',seq:1,at:'2026-12-03T10:00:00Z',type:'status',memberId:'B',from:'leader',to:[],status:'blocked',text:'Needs input'},{...messages[1],from:'B',to:['B']}];const model=buildSwarmGraph(snapshot,events,{live:false}),member=model.nodes.find(n=>n.id==='B'),curve=edgeCurve(member,member,false);assert.equal(member.status,'blocked');const [left,top,width,height]=model.viewBox;for(let t=0;t<=1;t+=.1){const p=curve.point(t);assert.ok(p.x>=left&&p.x<=left+width&&p.y>=top&&p.y<=top+height,'self-message path must not be clipped');}});
