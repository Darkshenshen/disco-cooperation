import { graphEdges, orderedEvents } from './graph.js';
import { effectiveMemberStatus } from './overview.js';

const CARD_WIDTH=220,CARD_HEIGHT=108,COLUMN_GAP=300,ROW_GAP=164,SVG='http://www.w3.org/2000/svg';
const labels={active:'进行中',working:'进行中',pending:'待开始',reported:'已汇报',blocked:'有阻塞',archived:'记录已归档',complete:'已完成',completed:'已完成',waiting:'等待中',idle:'空闲',unknown:'未记录'};
const kinds={message:'消息',progress:'进展',status:'状态',verification:'验证',blocker:'阻塞',assignment:'分派',lifecycle:'团队事件'};
function coordinates(count,columns){
  return Array.from({length:count},(_,index)=>({x:(index%columns)*COLUMN_GAP,y:Math.floor(index/columns)*ROW_GAP+(index%columns)*22}));
}
export function buildSwarmGraph(snapshot,events=[],{live=true,columns=2}={}){
  const ordered=orderedEvents(events),edges=graphEdges(ordered);
  const roster=[{id:'leader',name:'主协调者',status:snapshot?.team?.status??'unknown'},...(snapshot?.members||[]).filter(m=>m.id!=='leader')];
  const known=new Set(roster.map(m=>m.id));
  for(const id of new Set(edges.flatMap(e=>[e.from,e.to])))if(!known.has(id)){roster.push({id,name:id,status:'unknown',historical:true});known.add(id);}
  const positions=coordinates(roster.length,columns===1?1:2);
  const nodes=roster.map((member,index)=>{
    const related=ordered.filter(e=>e.from===member.id||e.memberId===member.id||e.to?.includes(member.id));
    const status=effectiveMemberStatus(live?member:{...member,status:'unknown'},live?(snapshot?.events||ordered):ordered)||'unknown';
    return {...member,...positions[index],status,last:related.at(-1)};
  });
  const routes=edges.flatMap(edge=>edgeCurve(nodes.find(n=>n.id===edge.from),nodes.find(n=>n.id===edge.to),true).points);
  const left=Math.min(-144,...nodes.map(n=>n.x-CARD_WIDTH/2),...routes.map(p=>p.x))-24,right=Math.max(columns===1?144:444,...nodes.map(n=>n.x+CARD_WIDTH/2),...routes.map(p=>p.x))+24;
  const top=Math.min(...nodes.map(n=>n.y-CARD_HEIGHT/2),...routes.map(p=>p.y))-24,bottom=Math.max(...nodes.map(n=>n.y+CARD_HEIGHT/2),...routes.map(p=>p.y))+24;
  return {nodes,edges,messages:ordered.filter(e=>e.type==='message'),viewBox:[left,top,right-left,bottom-top]};
}

export function graphMotion(previous,model,{active=true,live=true,motionKey='',reducedMotion=false,now=Date.now()}={}){
  const none={messages:[],moved:[],added:[]};
  if(!previous||!active||!previous.active||reducedMotion||previous.motionKey!==motionKey)return none;
  const oldIds=new Set(previous.model.messages.map(e=>e.id));
  const oldNodes=new Map(previous.model.nodes.map(n=>[n.id,n]));
  return {
    messages:model.messages.filter(e=>!oldIds.has(e.id)&&(!live||(now-Date.parse(e.at)>=-5000&&now-Date.parse(e.at)<=60000))).slice(-4),
    moved:model.nodes.filter(n=>oldNodes.has(n.id)&&(oldNodes.get(n.id).x!==n.x||oldNodes.get(n.id).y!==n.y)).map(n=>({id:n.id,from:oldNodes.get(n.id),to:n})),
    added:model.nodes.filter(n=>!oldNodes.has(n.id)).map(n=>n.id),
  };
}

const renderStates=new WeakMap();let nextGraph=0;
const svg=(tag,attrs={},text)=>{const el=document.createElementNS(SVG,tag);for(const [key,value] of Object.entries(attrs))el.setAttribute(key,String(value));if(text!==undefined)el.textContent=text;return el;};
const html=(tag,className,text)=>{const el=document.createElement(tag);el.className=className;if(text!==undefined)el.textContent=text;return el;};
const trim=(value,length=17)=>{const text=String(value||'');return text.length>length?text.slice(0,length-1)+'…':text;};
const shortTime=at=>{const date=new Date(at);return Number.isNaN(date.getTime())?'':date.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});};
function animate(el,frames,options){if(typeof el?.animate==='function')el.animate(frames,options);}
export function edgeCurve(a,b,reverse){
  // Editorial annotation lines stay in the margins, including long and reciprocal links.
  const side=a.x===0?-1:1,port=CARD_WIDTH/2+7;
  let points;
  if(a.id===b.id){const x=a.x+side*port,lane=a.x+side*(port+32);points=[{x,y:a.y-22},{x:lane,y:a.y-22},{x:lane,y:a.y+22},{x,y:a.y+22}];}
  else if(a.x===b.x){const offset=reverse?(a.y<b.y?-9:9):0,x=a.x+side*port,lane=a.x+side*(port+28+(offset>0?18:0));points=[{x,y:a.y+offset},{x:lane,y:a.y+offset},{x:lane,y:b.y+offset},{x,y:b.y+offset}];}
  else{const direction=Math.sign(b.x-a.x),offset=reverse?direction*10:0,lane=(a.x+b.x)/2+offset;points=[{x:a.x+direction*port,y:a.y+offset},{x:lane,y:a.y+offset},{x:lane,y:b.y+offset},{x:b.x-direction*port,y:b.y+offset}];}
  const lengths=points.slice(1).map((p,i)=>Math.hypot(p.x-points[i].x,p.y-points[i].y)),total=lengths.reduce((sum,length)=>sum+length,0);
  return {points,d:points.map((p,i)=>`${i?'L':'M'} ${p.x} ${p.y}`).join(' '),point:t=>{
    let distance=Math.max(0,Math.min(1,t))*total;
    for(let i=0;i<lengths.length;i++){if(distance<=lengths[i]||i===lengths.length-1){const fraction=lengths[i]?distance/lengths[i]:0;return {x:points[i].x+(points[i+1].x-points[i].x)*fraction,y:points[i].y+(points[i+1].y-points[i].y)*fraction};}distance-=lengths[i];}
    return points[0];
  }};
}
function packet(layer,curve){
  const dot=svg('circle',{r:4,class:'swarm-packet','aria-hidden':'true'});layer.append(dot);let start;
  const frame=now=>{if(!dot.isConnected)return;start??=now;const progress=Math.min(1,(now-start)/1100),p=curve.point(progress);dot.setAttribute('cx',p.x);dot.setAttribute('cy',p.y);if(progress<1)requestAnimationFrame(frame);else dot.remove();};
  requestAnimationFrame(frame);
}

export function renderSwarmGraph(options){
  const {root,details,snapshot,events=[],portraitFor,name=id=>id,onSelect=()=>{},onEdge=()=>{},onPortraitError=()=>{},live=true,active=true,motionKey='',selectedMember=''}=options;
  if(!snapshot){renderStates.get(root)?.observer?.disconnect();root.replaceChildren(html('p','graph-summary','连接当前对话的团队后，显示成员档案与真实通信。'));details.replaceChildren();renderStates.delete(root);return;}
  let state=renderStates.get(root);
  if(!state||state.svg.parentNode!==root){
    state?.observer?.disconnect();
    const markerId=`swarm-arrow-${++nextGraph}`,canvas=svg('svg',{class:'swarm-graph-canvas',role:'group','aria-label':'团队工作流和已记录通信'}),defs=svg('defs');
    const marker=svg('marker',{id:markerId,viewBox:'0 0 10 10',refX:8,refY:5,markerWidth:6,markerHeight:6,orient:'auto'});marker.append(svg('path',{d:'M 0 0 L 10 5 L 0 10 z',fill:'currentColor'}));defs.append(marker);
    const links=svg('g',{class:'swarm-links'}),cells=svg('g',{class:'swarm-cells'}),packets=svg('g',{class:'swarm-packets'});canvas.append(defs,links,cells,packets);root.replaceChildren(canvas);
    state={svg:canvas,links,cells,packets,markerId,nodes:new Map(),previous:null,revision:0};renderStates.set(root,state);
    if(typeof ResizeObserver==='function'){state.observer=new ResizeObserver(()=>{if(root.isConnected&&root.clientWidth&&state.columns!==(root.clientWidth<560?1:2))renderSwarmGraph(state.options);});state.observer.observe(root);}
  }
  state.options=options;state.columns=root.clientWidth?(root.clientWidth<560?1:2):(state.columns||2);
  const revision=++state.revision;
  const model=buildSwarmGraph(snapshot,events,{live,columns:state.columns}),reducedMotion=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;
  const motion=graphMotion(state.previous,model,{active,live,motionKey,reducedMotion});
  if(!active||reducedMotion||state.previous?.motionKey!==motionKey)state.packets.replaceChildren();
  state.svg.setAttribute('viewBox',model.viewBox.join(' '));state.svg.setAttribute('aria-label',`${snapshot.members.length} 个已登记成员档案，${model.edges.length} 条通信关系`);
  const nodes=new Map(model.nodes.map(n=>[n.id,n])),curves=new Map();state.links.replaceChildren();
  for(const edge of model.edges){
    const curve=edgeCurve(nodes.get(edge.from),nodes.get(edge.to),model.edges.some(e=>e.from===edge.to&&e.to===edge.from));curves.set(JSON.stringify([edge.from,edge.to]),curve);
    const path=svg('path',{d:curve.d,class:'swarm-link','marker-end':`url(#${state.markerId})`});path.append(svg('title',{},`${name(edge.from)} → ${name(edge.to)}：${edge.count} 条消息`));state.links.append(path);
    const mid=curve.point(.5);state.links.append(svg('text',{x:mid.x,y:mid.y-7,class:'swarm-link-count','text-anchor':'middle'},edge.count));
  }
  for(const [id,element] of state.nodes)if(!nodes.has(id)){element.remove();state.nodes.delete(id);}
  for(const member of model.nodes){
    let cell=state.nodes.get(member.id);
    if(!cell){cell=svg('g',{role:'button',tabindex:0});state.nodes.set(member.id,cell);state.cells.append(cell);}
    state.cells.append(cell);
    cell.setAttribute('class',`swarm-cell${member.id==='leader'?' is-leader':''}${member.historical?' is-historical':''}${selectedMember===member.id?' is-selected':''}`);
    cell.setAttribute('data-status',member.status);cell.setAttribute('transform',`translate(${member.x},${member.y})`);cell.dataset.focusKey=`graph:${member.id}`;
    cell.setAttribute('aria-label',`筛选 ${name(member.id)} 的记录，${labels[member.status]||member.status}`);
    cell.setAttribute('aria-pressed',String(selectedMember===member.id));
    const select=()=>onSelect(member.id);cell.onclick=select;cell.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select();}};
    cell.replaceChildren();
    cell.append(svg('rect',{x:-110,y:-54,width:220,height:108,class:'swarm-cell-outline'}));
    cell.append(svg('line',{x1:-45,x2:-45,y1:-36,y2:38,class:'swarm-cell-rule'}));
    cell.append(svg('title',{},[name(member.id),member.focus,member.deliverable,member.historical?'历史消息参与者':'已登记工作流',labels[member.status]||member.status,member.last?.text].filter(Boolean).join('\n')));
    cell.append(svg('text',{x:-98,y:-42,class:'swarm-cell-index'},String(model.nodes.indexOf(member)+1).padStart(2,'0')));
    cell.append(svg('text',{x:-38,y:-22,class:'swarm-cell-title'},trim(name(member.id),11)));
    const fallback=svg('text',{x:-74,y:8,'text-anchor':'middle',class:'swarm-cell-fallback'},member.id==='leader'?'主':trim(member.id,3));cell.append(fallback);
    const portrait=portraitFor?.(member.id);
    if(portrait?.src){const image=svg('image',{href:portrait.src,x:-98,y:-32,width:48,height:67,preserveAspectRatio:'xMidYMid meet',class:'swarm-cell-portrait'});image.append(svg('title',{},portrait.name||name(member.id)));image.addEventListener('load',()=>fallback.setAttribute('visibility','hidden'));image.addEventListener('error',()=>{const relevant=image.isConnected&&state.revision===revision;image.remove();fallback.removeAttribute('visibility');if(relevant)onPortraitError();});cell.append(image);}
    cell.append(svg('text',{x:-38,y:2,class:'swarm-cell-status'},`${live?'':'回放 · '}${labels[member.status]||trim(member.status,10)}`));
    cell.append(svg('text',{x:-38,y:21,class:'swarm-cell-recent'},member.last?`${kinds[member.last.type]||'记录'} · ${shortTime(member.last.at)}`:member.historical?'历史消息参与者':'暂无相关记录'));
    cell.append(svg('text',{x:-38,y:39,class:'swarm-cell-identifier'},member.id==='leader'?'协调 / LEAD':trim(member.id,12)));
  }
  for(const movement of motion.moved)animate(state.nodes.get(movement.id),[{transform:`translate(${movement.from.x}px,${movement.from.y}px)`},{transform:`translate(${movement.to.x}px,${movement.to.y}px)`}],{duration:500,easing:'cubic-bezier(.2,.7,.2,1)'});
  for(const id of motion.added)animate(state.nodes.get(id),[{opacity:0},{opacity:1}],{duration:420});
  const activeIds=new Set();
  for(const event of motion.messages){activeIds.add(event.from);for(const to of new Set(event.to||[])){activeIds.add(to);const curve=curves.get(JSON.stringify([event.from,to]));if(curve)packet(state.packets,curve);}}
  for(const id of activeIds){const cell=state.nodes.get(id);animate(cell?.querySelector('.swarm-cell-outline'),[{strokeOpacity:.35},{strokeOpacity:1},{strokeOpacity:.65},{strokeOpacity:1}],{duration:1200});}
  details.replaceChildren(html('p','swarm-legend','档案：成员工作流 · 箭头：已记录消息 · 光点：新增消息或回放步进'));
  details.append(html('p','graph-summary',model.edges.length?`${model.messages.length} 条消息 · ${model.edges.length} 条定向关系 · 点击下方查看内容`:'当前范围没有定向消息；工作流来自成员名册，不会补造通信。'));
  const list=html('div','edge-list');for(const edge of model.edges){const row=html('button','edge-row');row.type='button';row.dataset.focusKey=`edge:${edge.from}:${edge.to}`;row.append(html('span','',`${name(edge.from)} → ${name(edge.to)}`),html('span','edge-count',`${edge.count} 条`));row.onclick=()=>onEdge(edge);list.append(row);}details.append(list);
  state.previous={model,motionKey,active};return model;
}
