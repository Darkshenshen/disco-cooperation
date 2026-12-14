import { communicationLabel } from './dialogue.js';
import { orderedEvents } from './graph.js';

const types={outbox:'未确认送达',message:'消息',assignment:'分派',progress:'进展',blocker:'阻塞',verification:'验证',status:'状态'};
const statuses={active:'进行中',working:'进行中',pending:'待开始',reported:'已汇报',blocked:'有阻塞',archived:'记录已归档',complete:'已完成',completed:'已完成',waiting:'等待中',idle:'空闲'};

// The caller supplies the already validated conversation snapshot. No global lookup
// or agentPath matching is allowed: regenerated teams have distinct member IDs.
export function buildMemberHistory(snapshot,memberId){
  if(!snapshot || !Array.isArray(snapshot.members) || !Array.isArray(snapshot.events) || typeof memberId!=='string' || !memberId)return {member:null,events:[]};
  const member=memberId==='leader'?{id:'leader',name:'主协调者',focus:'协调团队'}:snapshot.members.find(member=>member.id===memberId);
  if(!member)return {member:null,events:[]};
  const events=orderedEvents(snapshot.events).filter(event=>Object.hasOwn(types,event.type) &&
    (event.from===memberId || event.memberId===memberId || (Array.isArray(event.to)&&event.to.includes(memberId))));
  return {member,events};
}

export function createMemberHistoryView({snapshot,memberId,document,name,formatTime}){
  const {member,events}=buildMemberHistory(snapshot,memberId);
  const node=(tag,className,text)=>{const element=document.createElement(tag);element.className=className;if(text!==undefined)element.textContent=String(text);return element;};
  const root=node('section','member-history');
  if(!member){root.append(node('p','member-history-empty','当前对话中没有该成员。'));return root;}
  const memberName=id=>name?.(id) || (id==='leader'?'主协调者':snapshot.members.find(member=>member.id===id)?.name) || id || '未记录';
  const timestamp=at=>formatTime?.(at,true) || at || '时间未记录';
  root.append(node('p','member-history-note','当前对话中已记录的往来与进度'));
  const profile=node('dl','member-history-profile');
  for(const [label,value] of [['成员',member.name||member.id],['职责',member.focus],['交付物',member.deliverable],['状态',statuses[member.status]||member.status],['模型',member.model]]){
    if(value){profile.append(node('dt','',label),node('dd','',value));}
  }
  root.append(profile);
  if(!events.length){root.append(node('p','member-history-empty','暂无已记录的往来与进度。'));return root;}
  const list=node('ol','member-history-list');
  for(const event of events){
    const record=node('li','member-history-record');
    const meta=node('div','member-history-meta');
    meta.append(node('span','member-history-type',communicationLabel(event)||types[event.type]));
    const time=node('time','member-history-time',timestamp(event.at));if(event.at)time.setAttribute('datetime',event.at);meta.append(time);
    meta.append(node('span','member-history-participants',`发件人：${memberName(event.from)} · 收件人：${Array.isArray(event.to)&&event.to.length?event.to.map(memberName).join('、'):'未记录'}`));
    if(event.memberId)meta.append(node('span','member-history-subject',`关联成员：${memberName(event.memberId)}`));
    if(event.status)meta.append(node('span','member-history-status',`状态：${statuses[event.status]||event.status}`));
    record.append(meta,node('p','member-history-text',event.text??''));list.append(record);
  }
  root.append(list);return root;
}
