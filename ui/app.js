import { App, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import { panelConfig, panelToolName } from './panel-config.js';
import { orderedEvents, filterEvents, replayEvents, decodeToolResult, validateSnapshot } from './graph.js';
import { portraitFor as resolvePortrait, ensurePortraits } from './portraits.js';
import { communicationCounts, communicationLabel, eventPresentation, lifecycleSummary, createPortraitLoader } from './dialogue.js';
import { buildOverview, latestSpeakerMessage, createRecordTracker, effectiveMemberStatus, memberRecentActivity } from './overview.js';
import { createDisplayRequest } from './display.js';
import { renderSwarmGraph } from './swarm-graph.js';
import { createDisclosureState, animateDisclosure, cancelDisclosure } from './disclosure.js';
import { createMemberHistoryView } from './member-history.js';
import { createMemberChatOpener } from './member-chat.js';
import { createTranscriptScroll } from './dialogue-scene.js';
import { applyPanelScope, validPanelScope, validateScopedList, validateScopedSnapshot, missingScopeMessage } from './scope.js';

const $ = id => document.getElementById(id);
const state = { teams: [], snapshot: null, tab: 'overview', query: '', member: '', connected: false, loading: false, live: true, cursor: 0, limit: 100, error: '', portraitError: '', warnings: [], lastRefresh: null, generation: 0, selectedKey: '', playTimer: null, expandedStreams:new Set(), progressExpanded:false, enteringEvents:new Set(), enteringMembers:new Set(), memberActivityIds:new Set() };
const eventTracker=createRecordTracker(),memberTracker=createRecordTracker();
const messageDisclosures=createDisclosureState();
const transcriptScroll=createTranscriptScroll();
const memberChatFeedback=new Map();
let boardDisclosureCleanups=[],nextMessageId=0,nextChatStatus=0;
const labels = {active:'进行中',working:'进行中',pending:'待开始',reported:'已汇报',blocked:'有阻塞',archived:'记录已归档',complete:'已完成',completed:'已完成',waiting:'等待中',idle:'空闲'};
const types = {message:'消息',status:'状态',assignment:'分派',progress:'进展',blocker:'阻塞',verification:'验证',lifecycle:'团队事件'};
const str = value => typeof value === 'string' ? value : '';
function node(tag, className, text) { const el = document.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = String(text); return el; }
function time(at, full = false) { const date = new Date(at); return Number.isNaN(date.getTime()) ? '时间未记录' : date.toLocaleString('zh-CN',full ? {month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false} : {hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}); }
function name(id) { return id === 'leader' ? '主协调者' : state.snapshot?.members.find(m => m.id === id)?.name || id || '团队'; }
function badge(status) { return node('span', `badge ${/^[a-z]+$/.test(status) ? status : ''}`, labels[status] || status || '未登记'); }
const portraitFor=id=>resolvePortrait(id,state.scope?.conversationId);
function avatar(id) {
  const portrait=portraitFor(id),teamKey=state.selectedKey;const box=node('span','avatar skill-portrait');
  const fallback=node('span','portrait-fallback',id==='leader'?'主':String(id||'·').slice(0,2));
  fallback.setAttribute('aria-hidden','true');box.append(fallback);box.title=`${name(id)} · ${portrait.name}`;
  if(portrait.src){const img=node('img','portrait-image');img.width=720;img.height=1000;img.alt=`${name(id)}的${id==='leader'?'角色':'技能'}头像：${portrait.name}`;img.decoding='async';img.onload=()=>{fallback.hidden=true;};img.onerror=()=>{img.hidden=true;fallback.hidden=false;if(box.isConnected&&teamKey===state.selectedKey)portraitDisplayError();};img.src=portrait.src;box.append(img);}
  return box;
}
function showPortraitNotice(){ $('portrait-notice').hidden=!state.portraitError;$('portrait-error').textContent=state.portraitError;$('retry-portraits').disabled=!state.connected; }
function portraitDisplayError(){state.portraitError='部分头像无法显示，成员身份仍以名称为准。';showPortraitNotice();}
function empty(title, body, icon = '✳') { const el = node('div','empty'); el.append(node('div','empty-icon',icon),node('h2','',title),node('p','',body)); return el; }
function sectionLabel(left, right) { const el = node('div','section-label'); el.append(node('span','',left),node('span','',right)); return el; }
function showNotice() { const messages = [state.error,...state.warnings.map(w => typeof w === 'string' ? w : w.message || JSON.stringify(w))].filter(Boolean); $('notice').hidden = !messages.length; $('notice').textContent = messages.join('\n'); }
function stopReplay() { clearInterval(state.playTimer); state.playTimer = null; $('play').textContent = '▶'; $('play').setAttribute('aria-label','播放时间线'); }
function filtered(events = state.snapshot?.events || []) { return filterEvents(events, {query:state.query,member:state.member,participants:Object.fromEntries([['leader','主协调者'],...(state.snapshot?.members||[]).map(m=>[m.id,m.name])])}); }
function openDialog(title, content) { state.returnFocus = document.activeElement; $('dialog-title').textContent = title; $('dialog-body').replaceChildren(content); $('dialog-backdrop').hidden = false; $('close-dialog').focus(); }
function closeDialog() { $('dialog-backdrop').hidden = true; const target=state.returnFocus?.isConnected?state.returnFocus:[...document.querySelectorAll('[data-focus-key]')].find(el=>el.dataset.focusKey===state.returnFocus?.dataset?.focusKey);target?.focus(); }
function eventDetails(event) { const content = node('div'); content.append(node('p','detail-meta',`${name(event.from)}${event.to?.length ? ` → ${event.to.map(name).join('、')}` : ''} · ${time(event.at,true)} · ${types[event.type] || event.type}`),node('p','detail-text',event.text)); openDialog('记录详情', content); }
function showMemberHistory(memberId){if(!state.snapshot)return;openDialog(`${name(memberId)} · 本会话记录`,createMemberHistoryView({snapshot:state.snapshot,memberId,document,name,formatTime:at=>time(at,true)}));}
function updateMemberChatControls(){
  for(const button of document.querySelectorAll('[data-chat-member]')){
    const status=memberChat.status(button.dataset.chatMember);
    button.setAttribute('aria-busy',String(status.busy));button.setAttribute('aria-disabled',String(status.busy));
    if(button.dataset.chatLabel==='true')button.textContent=status.busy?'正在打开…':status.status==='error'?'重试打开':'查看详情';
  }
  for(const note of document.querySelectorAll('[data-chat-status]')){
    const status=memberChat.status(note.dataset.chatStatus);note.textContent=status.message;note.hidden=!status.message||memberChatFeedback.get(note.dataset.chatStatus)!==note.dataset.chatOwner;note.classList.toggle('is-error',status.status==='error');
  }
}
function bindMemberChat(button,memberId,label=false){
  button.type='button';button.dataset.chatMember=memberId;button.dataset.chatLabel=String(label);
  button.setAttribute('aria-label',`打开${name(memberId)}的真实聊天`);
  button.onclick=()=>{if(!memberChat.status(memberId).busy){memberChatFeedback.set(memberId,button.dataset.focusKey);void memberChat.open(memberId);}};
  const note=node('span','member-chat-status');note.id=`chat-status-${++nextChatStatus}`;note.dataset.chatStatus=memberId;note.dataset.chatOwner=button.dataset.focusKey;note.setAttribute('role','status');note.setAttribute('aria-live','polite');button.setAttribute('aria-describedby',note.id);return note;
}
function memberRecordButton(memberId,focusKey){const button=node('button','text-button member-records','本会话记录');button.type='button';button.dataset.focusKey=focusKey;button.setAttribute('aria-label',`查看${name(memberId)}的本会话记录`);button.onclick=()=>showMemberHistory(memberId);return button;}

function chooseMember(id,{board=false}={}){state.member=id;$('member-filter').value=id;state.limit=100;if(board){state.query='';$('search').value='';setTab('board');return;}renderViews();}
function takeEntrance(ids,id,active){if(!active||!ids.has(id))return '';ids.delete(id);return ' is-entering';}
function renderOverview(){
  const root=$('overview');root.replaceChildren();
  if(!state.snapshot){root.append(state.error?empty('无法读取团队总览','查看上方错误信息后重试。'):empty(state.connected?'还没有团队记录':'等待宿主连接','团队登记后，这里显示目标、成员进展和工作流。'));return;}
  const overview=buildOverview(state.snapshot),{goal,progress}=overview;
  const goalCard=node('section','overview-goal');goalCard.append(node('span','overview-kicker','目标'),node('h2','',goal.title));if(goal.description)goalCard.append(node('p','',goal.description));root.append(goalCard);
  const progressCard=node('details','overview-progress');progressCard.open=state.progressExpanded;
  const summary=node('summary','progress-summary');summary.dataset.focusKey='progress-summary';summary.append(node('span','',progress.total?`${progress.completed} / ${progress.total} 位成员已记录完成`:'尚无已登记成员'));
  if(progress.total){const track=node('span','progress-track');track.setAttribute('role','progressbar');track.setAttribute('aria-label','已记录完成的成员');track.setAttribute('aria-valuemin','0');track.setAttribute('aria-valuemax',String(progress.total));track.setAttribute('aria-valuenow',String(progress.completed));const fill=node('span','progress-fill');fill.style.width=`${progress.ratio*100}%`;track.append(fill);summary.append(track);}
  const breakdown=node('div','progress-breakdown');for(const [key,label] of [['completed','已完成'],['active','进行中'],['reported','已汇报'],['blocked','有阻塞'],['pending','待处理'],['archived','记录已归档'],['other','其他状态']])if(progress[key])breakdown.append(node('span','',`${label} ${progress[key]}`));if(!progress.total)breakdown.append(node('span','','成员登记后显示进展。'));breakdown.append(node('p','detail-meta','结合成员登记状态与明确验收记录统计；已汇报、记录已归档分别列出。'));
  progressCard.append(summary,breakdown);progressCard.ontoggle=()=>{if(progressCard.isConnected)state.progressExpanded=progressCard.open;};root.append(progressCard);
  root.append(sectionLabel('工作流',`${overview.workstreams.length} 位成员职责`));const streams=node('div','workstream-list');
  const visible=overview.workstreams.filter(member=>!state.member||member.id===state.member);
  if(!visible.length)streams.append(node('p','detail-meta',state.member==='leader'?'当前选择主协调者，协调记录见下方。':'当前选择没有对应的成员工作流。'));
  for(const member of visible){
    const stream=node('details','workstream');stream.open=state.expandedStreams.has(member.id);
    const heading=node('summary','workstream-summary');heading.dataset.focusKey=`stream:${member.id}`;heading.append(node('span','workstream-name',member.name||member.id),node('span','workstream-status',labels[member.status]||member.status||'未登记'),node('span','workstream-count',`${member.recordCount} 条记录`),node('span','workstream-focus',member.focus||member.deliverable||'职责未记录'));
    const body=node('div','workstream-body'),fields=node('dl','detail-fields');for(const [label,value] of [['职责',member.focus],['交付物',member.deliverable]])fields.append(node('dt','',label),node('dd','',value||'未记录'));body.append(fields);
    if(member.latest){body.append(node('p','detail-meta',`最近相关记录 · ${time(member.latest.at,true)}`),node('p','workstream-latest',member.latest.text));}
    const view=node('button','text-button','查看相关对话');view.dataset.focusKey=`stream-view:${member.id}`;view.onclick=()=>chooseMember(member.id,{board:true});body.append(view);stream.append(heading,body);stream.ontoggle=()=>{if(stream.isConnected){if(stream.open)state.expandedStreams.add(member.id);else state.expandedStreams.delete(member.id);}};streams.append(stream);
  }
  root.append(streams,sectionLabel('团队成员',`${state.snapshot.members.length+1} 位 · 含主协调者`));
  const coordinator=node('button','coordinator-card');coordinator.dataset.focusKey='coordinator-overview';const copy=node('span','coordinator-copy');copy.append(node('strong','','主协调者'),node('span','coordinator-preview',overview.coordinator.latest?.text||'尚无已记录的协调者发言或分派。'));coordinator.append(avatar('leader'),copy);const coordinatorActions=node('div','member-chat-actions');coordinatorActions.append(memberRecordButton('leader','coordinator-records'),bindMemberChat(coordinator,'leader'));root.append(coordinator,coordinatorActions);
  const selector=node('div','member-selector');selector.setAttribute('role','group');selector.setAttribute('aria-label','按成员筛选工作流');
  for(const member of [{id:'',name:'全部'},{id:'leader',name:'主协调者'},...state.snapshot.members]){const button=node('button','member-chip'+takeEntrance(state.enteringMembers,member.id,state.tab==='overview'));button.dataset.focusKey=`chip:${member.id}`;button.setAttribute('aria-pressed',String(state.member===member.id));button.setAttribute('aria-label',`查看${member.name||member.id}的工作流`);button.append(member.id?avatar(member.id):node('span','member-all-icon','◎'),node('span','member-chip-caption',member.name||member.id));button.onclick=()=>chooseMember(member.id);selector.append(button);}root.append(selector);
}

function mountMessageDisclosure({frame,text,portrait,toggle,event}){
  const handle=messageDisclosures.bind(event.id);let collapsible=false,fullHeight=0,collapsedHeight=0,lastWidth=-1;
  const buttons=[portrait,toggle];
  const update=()=>{
    const expanded=handle.expanded&&collapsible;
    frame.classList.toggle('is-collapsed',collapsible&&!expanded);frame.classList.toggle('is-expanded',expanded);
    frame.classList.toggle('is-collapsible',collapsible);toggle.hidden=!collapsible;portrait.disabled=!collapsible;
    toggle.textContent=expanded?'收起':'展开全文';
    for(const control of [frame,...buttons]){
      if(collapsible){control.setAttribute('aria-expanded',String(expanded));control.setAttribute('aria-controls',text.id);}
      else{control.removeAttribute('aria-expanded');control.removeAttribute('aria-controls');}
    }
    if(collapsible){frame.setAttribute('role','button');frame.tabIndex=0;portrait.setAttribute('aria-label',`${expanded?'收起':'展开'}${name(event.from)}的消息`);}
    else{frame.removeAttribute('role');frame.removeAttribute('tabindex');portrait.setAttribute('aria-label',`${name(event.from)}的头像`);}
  };
  const measure=()=>{
    if(!frame.isConnected||!frame.getBoundingClientRect().width)return;
    cancelDisclosure(frame);frame.classList.remove('is-collapsed');
    fullHeight=text.getBoundingClientRect().height;collapsedHeight=parseFloat(getComputedStyle(text).lineHeight)*3;
    collapsible=fullHeight>collapsedHeight+1;update();
  };
  const activate=()=>{
    if(!collapsible)return;const from=frame.getBoundingClientRect().height;handle.toggle(true);
    update();frame.classList.remove('is-collapsed');
    animateDisclosure(frame,from,handle.expanded?fullHeight:collapsedHeight,{reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,onFinish:update});
  };
  portrait.onclick=toggle.onclick=activate;
  frame.onclick=()=>{const selection=window.getSelection();if(selection&&!selection.isCollapsed&&frame.contains(selection.anchorNode))return;activate();};
  frame.onkeydown=e=>{if(collapsible&&(e.key==='Enter'||e.key===' ')){e.preventDefault();activate();}};
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(entries=>{const width=entries[0]?.contentRect.width;if(width!==lastWidth){lastWidth=width;measure();}}):null;
  observer?.observe(frame);measure();
  return ()=>{observer?.disconnect();cancelDisclosure(frame);};
}
function renderBoard() {
  const previous=$('dialogue-scroll');if(previous)transcriptScroll.capture(previous.dataset.viewKey,previous);
  const scrollKey=JSON.stringify([state.selectedKey,state.query,state.member]);
  for(const cleanup of boardDisclosureCleanups)cleanup();boardDisclosureCleanups=[];
  const root = $('board'); root.replaceChildren();
  if (!state.snapshot) { root.append(state.error ? empty(state.connected?'无法读取团队记录':'宿主桥不可用',state.connected?'查看上方错误信息。修复记录来源后，点击刷新重试。':`请从 Codex 的 ${panelConfig.name} 原生侧栏重新打开此视图。`) : empty(state.connected ? '还没有团队记录' : '等待宿主连接',state.connected ? '在主会话中登记工作目录后，点击刷新即可查看团队。' : `请从 Codex 的 ${panelConfig.name} 原生侧栏打开此视图。`)); return; }
  const events=filtered();
  const {delivered,peer,unconfirmed}=communicationCounts(events);
  const summary=delivered||unconfirmed
    ? `已送达 ${delivered} · 其中成员互发 ${peer}${unconfirmed?' · 未送达或待确认 '+unconfirmed:''}`
    : state.snapshot.source?.kind==='codex-swarm'&&events.length&&!events.some(e=>e.type==='message')
      ? '只有任务事件，未登记成员对话' : `${events.length} 条记录 · 时间正序`;
  root.append(sectionLabel('团队对话',summary));
  if (!events.length) { root.append(empty(state.snapshot.events.length ? '没有匹配的记录' : '团队尚无事件',state.snapshot.events.length ? '试试其他关键词或切换成员筛选。' : '成员记录进展或消息后，会在这里显示。','☷')); return; }
  const stage=node('div','dialogue-stage');const surface=node('div','dialogue-surface');surface.setAttribute('aria-hidden','true');
  const scroll=node('div','dialogue-scroll');scroll.id='dialogue-scroll';scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','成员对话记录');scroll.dataset.viewKey=scrollKey;scroll.dataset.firstRecord=events.slice(-state.limit)[0]?.id||'';scroll.onscroll=()=>transcriptScroll.capture(scrollKey,scroll);
  const list = node('div','event-list dialogue-list');
  const latestMessageId=events.filter(event=>event.type==='message').at(-1)?.id;
  for (const event of events.slice(-state.limit)) {
    const presentation=eventPresentation(event,{compactSystemEvents:state.snapshot.source?.kind==='codex-swarm'});const isDialogue=presentation.kind==='dialogue';
    if(presentation.layout==='hint'){
      const summary=event.type==='lifecycle'?lifecycleSummary(event):`${types[event.type]||event.type} · ${lifecycleSummary(event)}`;
      const row=node('div','system-hint'),button=node('button','system-hint-button');button.dataset.focusKey=`event:${event.id}`;button.setAttribute('aria-label',`${summary}，查看原始详情`);
      button.append(node('span','system-hint-text',`— ${summary} —`),node('time','system-hint-time',time(event.at,true)));button.onclick=()=>eventDetails(event);row.append(button);list.append(row);continue;
    }
    const row = node('div',`event-row ${isDialogue?`dialogue-turn${event.id===latestMessageId?' is-latest-dialogue':''}`:`system-note compact-note${presentation.layout==='blocker'?' is-blocker':''}`}${takeEntrance(state.enteringEvents,event.id,state.tab==='board')}`); const card = node('article','event-card'); const top = node('div','event-top');
    if(isDialogue){
      const frame=node('div','message-preview'),text=node('p','event-text');text.id=`message-body-${++nextMessageId}`;text.append(node('strong','event-author',name(presentation.speaker)+(event.type==='outbox'?'（'+communicationLabel(event)+'）':'')),document.createTextNode(` — ${event.text||'无附加说明'}`));frame.append(text);frame.dataset.focusKey=`preview:${event.id}`;card.append(frame);
      const bottom=node('div','event-bottom dialogue-meta');
      const label=communicationLabel(event);
      const target=event.to?.length?'→ '+event.to.map(id=>name(id)).join('、'):'';
      if(target||label)bottom.append(node('span','event-target',[event.type==='outbox'?'':label,target].filter(Boolean).join(' ')));
      const meta=node('span','event-meta-right'),stamp=node('time','event-time',time(event.at));stamp.title=time(event.at,true);stamp.setAttribute('datetime',event.at);meta.append(node('span','event-sequence',`#${event.seq??'—'}`),stamp);bottom.append(meta);
      if(event.status)bottom.append(badge(event.status));
      const toggle=node('button','message-toggle text-button','展开全文');toggle.hidden=true;toggle.dataset.focusKey=`expand:${event.id}`;
      const details=node('button','event-details text-button','查看详情');details.dataset.focusKey=`event:${event.id}`;const chatStatus=bindMemberChat(details,presentation.speaker,true);bottom.append(toggle,details,memberRecordButton(presentation.speaker,`records:${event.id}`),chatStatus);card.append(bottom);
      const portrait=node('button','message-portrait');portrait.type='button';portrait.dataset.focusKey=`portrait:${event.id}`;portrait.append(avatar(presentation.speaker));row.append(portrait,card);list.append(row);
      const ready=()=>{if(frame.isConnected)boardDisclosureCleanups.push(mountMessageDisclosure({frame,text,portrait,toggle,event}));};queueMicrotask(ready);continue;
    }
    top.append(node('span','event-author',isDialogue?`@${name(presentation.speaker)}`:`${types[event.type]||event.type}${presentation.speaker?` · ${name(presentation.speaker)}`:''}`));
    if (event.to?.length) top.append(node('span','event-target',`→ ${event.to.map(id=>`@${name(id)}`).join(' ')}`));
    const meta=node('span','event-meta-right');meta.append(node('span','event-sequence',`#${event.seq ?? '—'}`),node('time','event-time',time(event.at,true)));top.append(meta);card.append(top);
    card.append(node('p','event-text',event.text || '无附加说明')); const bottom = node('div','event-bottom');if(event.status) bottom.append(badge(event.status));const details=node('button','event-details text-button','查看详情');details.dataset.focusKey=`event:${event.id}`;details.setAttribute('aria-label',`查看记录 ${event.seq ?? event.id} 的详情`);details.onclick=()=>eventDetails(event);bottom.append(details);card.append(bottom);if(isDialogue)row.append(avatar(presentation.speaker));row.append(card);list.append(row);
  }
  if(events.length > state.limit) { const more=node('button','load-more',`显示更早记录（还有 ${events.length-state.limit} 条）`); more.dataset.focusKey='more';more.onclick=()=>{state.limit+=100;renderBoard();updateMemberChatControls();};scroll.append(more); }
  scroll.append(list);stage.append(surface,scroll);root.append(stage);
  const latest=node('button','jump-latest','↓ 跳至最新');latest.dataset.focusKey='jump-latest';latest.onclick=()=>scroll.scrollTo({top:scroll.scrollHeight,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});stage.append(latest);
  queueMicrotask(()=>{if(scroll.isConnected)transcriptScroll.restore(scrollKey,scroll);});
}
function renderMembers() {
  const root=$('members'); root.replaceChildren(); $('members-count').textContent='共 0';$('members-count').title='尚无成员记录'; if(!state.snapshot) { root.append(empty('等待团队记录','连接后选择团队，即可查看成员职责与交付物。')); return; }
  const query=state.query.trim().toLocaleLowerCase();const all=[{id:'leader',name:'主协调者',focus:'协调团队',coordinator:true},...state.snapshot.members];
  const members=all.filter(m=>(!state.member||m.id===state.member)&&(!query||[m.name,m.id,m.focus,m.deliverable,m.agentPath,latestSpeakerMessage(m.id,state.snapshot.events)?.text].join(' ').toLocaleLowerCase().includes(query)));
  const isFiltered=Boolean(state.member||query),summary=`显示 ${members.length} 人 / 共 ${all.length} 人（含主协调者）`;
  $('members-count').textContent=isFiltered?`${members.length} / ${all.length}`:`共 ${all.length}`;$('members-count').title=summary;
  const heading=sectionLabel('成员列表',summary);root.append(heading);
  if(isFiltered){const reset=node('button','text-button','显示全部成员');reset.type='button';reset.dataset.focusKey='reset-member-filter';reset.onclick=()=>{state.member='';state.query='';state.limit=100;$('member-filter').value='';$('search').value='';renderViews();};heading.append(reset);}
  if(!members.length){root.append(empty('没有匹配的成员','清除筛选或在团队中登记成员。','◎'));return;}
  for(const member of members){
    const latest=latestSpeakerMessage(member.id,state.snapshot.events);const card=node('button','member-row'+(member.coordinator?' coordinator-row':'')+takeEntrance(state.enteringMembers,member.id,state.tab==='members'));card.dataset.focusKey=`member:${member.id}`;
    const copy=node('span','member-row-copy'),head=node('span','member-row-head');head.append(node('strong','member-name',`@${member.name||member.id}`),node('span','member-role',member.focus||'职责未记录'));
    const meta=node('span','member-meta-inline');if(member.model)meta.append(node('span','',member.model));if(latest)meta.append(node('span','',`#${latest.seq ?? '—'}`));if(!member.coordinator)meta.append(badge(effectiveMemberStatus(member,state.snapshot.events)));if(memberRecentActivity(latest)){const activity=node('span','recorded-active'+(state.tab==='members'&&state.memberActivityIds.delete(latest.id)?' is-recent':''),'近期活跃');activity.title='该成员在最近 60 秒内有自己的已记录消息；不代表实时调度状态。';meta.append(activity);}head.append(meta);
    copy.append(head,node('span','member-preview',latest?.text||'暂无已记录发言'));card.append(avatar(member.id),copy);const actions=node('div','member-chat-actions');actions.append(memberRecordButton(member.id,`member-records:${member.id}`),bindMemberChat(card,member.id));root.append(card,actions);
  }
}
function renderGraph() {
  const all=orderedEvents(state.snapshot?.events||[]),count=state.live?all.length:Math.min(state.cursor,all.length),events=filtered(replayEvents(all,count));
  $('timeline').max=all.length;$('timeline').value=count;$('timeline').disabled=!all.length;$('play').disabled=!all.length;$('live').classList.toggle('active',state.live);$('live').textContent=state.live?'最新记录':'返回最新';$('replay-position').textContent=`${count} / ${all.length}`;$('replay-time').textContent=count?`${state.live?'截至':'回放至'} ${time(all[count-1].at,true)}`:'时间线起点';
  renderSwarmGraph({root:$('graph'),details:$('edge-details'),snapshot:state.snapshot,events,portraitFor,name,live:state.live,cutoffAt:count?all[count-1].at:null,active:state.tab==='graph',selectedMember:state.member,motionKey:JSON.stringify([state.selectedKey,state.query,state.member]),onSelect:id=>chooseMember(id),onPortraitError:portraitDisplayError,onEdge:edge=>{const detail=node('div');for(const event of edge.events)detail.append(node('p','detail-meta',[communicationLabel(event),time(event.at,true)].filter(Boolean).join(' · ')),node('p','detail-text',event.text),node('hr'));openDialog(`${name(edge.from)} → ${name(edge.to)}`,detail);}});
}
function renderViews(){
  const focusKey=document.activeElement?.dataset?.focusKey;
  renderOverview();renderBoard();renderMembers();state.memberActivityIds.clear();renderGraph();updateMemberChatControls();
  $('board-count').textContent=state.snapshot?.events.length||0;
  const afterRenderFocus=document.activeElement,generation=state.generation;
  // Disclosure measurement enables keyboard controls in an earlier microtask.
  if(focusKey)queueMicrotask(()=>{
    if(generation===state.generation&&document.activeElement===afterRenderFocus&&$('dialog-backdrop').hidden)
      [...document.querySelectorAll('[data-focus-key]')].find(el=>el.dataset.focusKey===focusKey)?.focus({preventScroll:true});
  });
}
function renderOptions(){$('conversation-title').textContent=state.snapshot?`当前对话 · ${state.snapshot.team.name}`:state.scope?'当前对话 · 正在读取团队':'当前对话 · 尚未绑定团队';const member=$('member-filter');member.replaceChildren(new Option('全部成员',''),new Option('主协调者','leader'));for(const m of state.snapshot?.members||[])member.append(new Option(m.name||m.id,m.id));if(state.member && ![...member.options].some(o=>o.value===state.member))state.member='';member.value=state.member;$('team-status').replaceWith(Object.assign(badge(state.snapshot?.team.status),{id:'team-status'}));}
function setTab(tab,animate=true){const changed=state.tab!==tab;if(changed&&tab==='members'){state.member='';state.query='';state.limit=100;$('member-filter').value='';$('search').value='';}state.tab=tab;for(const button of document.querySelectorAll('[data-tab]')){const selected=button.dataset.tab===tab;button.setAttribute('aria-selected',String(selected));button.tabIndex=selected?0:-1;const panel=$(`panel-${button.dataset.tab}`);panel.hidden=!selected;panel.classList.remove('panel-enter');if(selected&&changed&&animate){void panel.offsetWidth;panel.classList.add('panel-enter');}}$('filters').hidden=tab==='overview';$('search').placeholder=tab==='members'?'搜索成员、职责、发言…':'搜索消息、职责、成员…';renderViews();}

const bridge = new App({name:panelConfig.name,version:panelConfig.version},{availableDisplayModes:['fullscreen']});
const memberChat=createMemberChatOpener({
  resolve:args=>{if(!state.connected)throw new Error('宿主未连接，请重新打开面板后重试');return call(panelToolName('member_chat'),args,25000);},
  openLink:args=>bridge.openLink(args,{timeout:10000}),
  onChange:updateMemberChatControls,
});
const requestDisplay=createDisplayRequest(bridge);
const portraitLoader=createPortraitLoader(ids=>ensurePortraits(bridge,ids,state.scope?.conversationId));
async function requestPortraits(retry=false){
  if(!state.connected||!state.snapshot)return;
  const generation=state.generation,key=state.selectedKey;
  if(retry){state.portraitError='';showPortraitNotice();}
  try{const changed=await portraitLoader.load(key,['leader',...state.snapshot.members.map(m=>m.id)],retry);if(changed&&generation===state.generation&&key===state.selectedKey&&state.connected){state.portraitError='';renderViews();showPortraitNotice();}}
  catch(error){if(generation===state.generation&&key===state.selectedKey&&state.connected){state.portraitError=`头像加载失败：${error.message}。成员记录仍可阅读。`;showPortraitNotice();}}
}
function applyContext(context){if(context?.theme)applyDocumentTheme(context.theme);if(context?.styles?.variables)applyHostStyleVariables(context.styles.variables);}
async function call(name,args={},timeout=15000) {return decodeToolResult(await bridge.callServerTool({name,arguments:args},{timeout}));}
async function refresh(){
  if(!state.connected || state.loading || !validPanelScope(state.scope))return;
  state.loading=true;const generation=state.generation,scope=state.scope;
  const current=()=>generation===state.generation&&state.connected;
  $('refresh').disabled=true;$('app').setAttribute('aria-busy','true');
  try {
    const list=validateScopedList(await call(panelToolName('list'),{scope}),scope);
    if(!current())return;
    const snapshot=validateScopedSnapshot(validateSnapshot(await call(panelToolName('snapshot'),{scope})),scope);
    if(!current())return;
    state.teams=list.teams;state.selectedKey=JSON.stringify([scope.conversationId,scope.workspace,scope.teamId]);state.snapshot=snapshot;
    const newEvents=eventTracker.update(state.selectedKey,snapshot.events.map(e=>e.id));state.memberActivityIds=state.tab==='members'?new Set(newEvents):new Set();
    for(const id of newEvents)state.enteringEvents.add(id);
    for(const id of memberTracker.update(state.selectedKey,snapshot.members.map(m=>m.id)))state.enteringMembers.add(id);
    state.warnings=[...new Set([...(list.warnings||[]),...(snapshot.warnings||[])])];state.error='';state.lastRefresh=new Date().toISOString();
    $('connection-text').textContent=`已连接 · ${time(state.lastRefresh)} 更新`;$('source-note').textContent=`当前对话记录 · ${time(state.lastRefresh)}`;
  }catch(error){if(current()){clearVisibleHistory();state.error=`读取失败：${error.message}`;$('connection-text').textContent='更新失败 · 可点击刷新重试';}}
  finally{if(current()){state.loading=false;$('refresh').disabled=!state.scope;$('app').setAttribute('aria-busy','false');renderOptions();renderViews();showNotice();if(!state.error)void requestPortraits();}}
}
function clearVisibleHistory(){state.snapshot=null;state.teams=[];state.warnings=[];state.lastRefresh=null;stopReplay();$('dialog-backdrop').hidden=true;$('dialog-body').replaceChildren();$('dialog-title').textContent='详情';$('source-note').textContent='当前对话记录';}
function receiveScope(scope){
  memberChat.setScope(scope);
  messageDisclosures.setScope(scope);
  if(applyPanelScope(state,scope)){memberChatFeedback.clear();transcriptScroll.clear();portraitLoader.invalidate();eventTracker.update(null,[]);memberTracker.update(null,[]);clearVisibleHistory();$('search').value='';$('member-filter').value='';}
  if(!state.scope)state.error=missingScopeMessage;
  $('refresh').disabled=!state.connected||!state.scope;$('app').setAttribute('aria-busy','false');renderOptions();renderViews();showNotice();showPortraitNotice();
}
bridge.onhostcontextchanged=applyContext;
bridge.onclose=()=>{state.connected=false;receiveScope(null);state.error=`宿主连接已关闭，请重新打开 ${panelConfig.name} 侧栏。`;$('connection').classList.remove('connected');$('connection-text').textContent='宿主连接已关闭';showNotice();};
// SDK-supported tool result notification; register before connect, including early host delivery.
bridge.ontoolresult=result=>{try{receiveScope(decodeToolResult(result).scope);}catch{receiveScope(null);}if(state.connected&&state.scope)void refresh();};
bridge.onteardown=async()=>{clearInterval(pollTimer);stopReplay();return {};};
async function connect(){try{if(window.parent===window)throw new Error('此视图需要 Codex 原生 MCP App 宿主');await bridge.connect(undefined,{timeout:12000});state.connected=true;applyContext(bridge.getHostContext());$('connection').classList.add('connected');void requestDisplay().then(result=>{$('display-note').textContent=result.note||'';$('display-note').hidden=!result.note;});receiveScope(state.scope);await refresh();}catch(error){state.connected=false;receiveScope(null);state.error=`无法连接宿主：${error.message}。请从 Codex 原生侧栏重新打开。`;$('connection-text').textContent='宿主桥不可用';showNotice();}}
$('refresh').onclick=()=>{void refresh();if(state.portraitError)void requestPortraits(true);};$('retry-portraits').onclick=()=>void requestPortraits(true);$('search').oninput=()=>{state.query=$('search').value;state.limit=100;renderViews();};$('member-filter').onchange=()=>{state.member=$('member-filter').value;state.limit=100;renderViews();};
for(const tab of document.querySelectorAll('[data-tab]')){tab.onclick=()=>setTab(tab.dataset.tab);tab.onkeydown=event=>{if(['ArrowRight','ArrowLeft','Home','End'].includes(event.key)){event.preventDefault();const tabs=['overview','board','members','graph'];const index=event.key==='Home'?0:event.key==='End'?3:(tabs.indexOf(state.tab)+(event.key==='ArrowRight'?1:3))%4;setTab(tabs[index]);$(`tab-${tabs[index]}`).focus();}};}
$('timeline').oninput=()=>{stopReplay();state.live=false;state.cursor=Number($('timeline').value);renderGraph();};$('live').onclick=()=>{stopReplay();state.live=true;renderGraph();};$('play').onclick=()=>{if(state.playTimer){stopReplay();return;}const total=state.snapshot?.events.length||0;if(!total)return;state.cursor=state.live||state.cursor>=total?0:state.cursor;state.live=false;$('play').textContent='Ⅱ';$('play').setAttribute('aria-label','暂停回放');renderGraph();state.playTimer=setInterval(()=>{state.cursor++;renderGraph();if(state.cursor>=(state.snapshot?.events.length||0))stopReplay();},900);};
$('close-dialog').onclick=closeDialog;$('dialog-backdrop').onclick=e=>{if(e.target===$('dialog-backdrop'))closeDialog();};document.addEventListener('keydown',event=>{if($('dialog-backdrop').hidden)return;if(event.key==='Escape')closeDialog();if(event.key==='Tab'){const focusables=[...$('dialog-backdrop').querySelectorAll('button:not(:disabled),a[href],textarea,input,select,[tabindex="0"]')];const first=focusables[0],last=focusables.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}});
$('artwork-credit').onclick=()=>{
  const body=node('div'),fields=node('dl','detail-fields');
  for(const [label,value] of [
    ['作品','Disco Elysium · 哈利·杜博阿与 24 张技能原画'],
    ['作者','Aleksander Rostov（来源相册署名）'],
    ['图像','主协调者使用游戏默认肖像 The Expression（368 × 512），子智能体使用技能原画（720 × 1000）。'],
    ['归属','原画版权归原权利人，不适用本项目原创代码的 MIT 许可。提供来源与署名不代表另行取得商用或再分发授权。'],
    ['来源','哈利头像来自 Disco Elysium Wiki，技能原画来自 Imgur 相册。随包清单保留原图来源和校验信息。'],
  ])fields.append(node('dt','',label),node('dd','',value));
  const url='https://imgur.com/a/disco-elysium-skills-art-aleksander-rostov-Lc9Lzew';
  const link=node('a','text-button','查看来源相册 ↗');link.href=url;link.target='_blank';link.rel='noopener noreferrer';
  const status=node('p','detail-meta');status.setAttribute('role','status');let opening=false;
  link.onclick=async event=>{
    event.preventDefault();if(opening)return;opening=true;link.setAttribute('aria-busy','true');status.textContent='正在请求宿主打开来源相册…';
    try{if(!state.connected)throw new Error('宿主未连接');const result=await bridge.openLink({url},{timeout:10000});if(result.isError)throw new Error('宿主未接受打开链接的请求');status.textContent='已请求宿主打开来源相册。';}
    catch(error){status.textContent=`无法打开来源相册：${error.message}。可复制下方网址在浏览器打开。`;}
    finally{opening=false;link.removeAttribute('aria-busy');}
  };
  body.append(fields,link,node('p','detail-meta',url),status);openDialog('原画版权',body);
};
const pollTimer=setInterval(()=>{if($('auto-refresh').checked&&!document.hidden)void refresh();},5000);
setTab('overview',false);void connect();
