import { orderedEvents, filterEvents } from './graph.js';

const text=value=>typeof value==='string'?value:'';
export function latestSpeakerMessage(id,events) { return orderedEvents(events).filter(event=>event.type==='message'&&event.from===id).at(-1)||null; }
export function createRecordTracker() {
  let teamKey=null,seen=new Set();
  return {update(key,ids){if(key!==teamKey){teamKey=key;seen=new Set(ids);return new Set();}const added=new Set(ids.filter(id=>!seen.has(id)));for(const id of ids)seen.add(id);return added;}};
}
export function memberRecentActivity(latest,now=Date.now()) {
  const age=now-Date.parse(latest?.at);
  return latest?.type==='message'&&Number.isFinite(age)&&age>=0&&age<=60000;
}
export function effectiveMemberStatus(member,events) {
  let status=member.status,hasAcceptance=false;
  const eventsOnly=member.status===undefined||member.status==='unknown';
  for(const event of orderedEvents(events)){
    const targeted=event.memberId===member.id;
    if(targeted&&['status','verification'].includes(event.type)&&['complete','completed'].includes(event.status)){status='completed';hasAcceptance=true;}
    else if(eventsOnly&&targeted&&['status','verification','blocker'].includes(event.type)&&['active','working','blocked','pending','reported','archived','waiting','idle'].includes(event.status)){status=event.status;}
    else if((hasAcceptance||eventsOnly)&&event.type==='assignment'&&(targeted||event.to?.includes(member.id))){status='active';}
    else if((hasAcceptance||eventsOnly)&&targeted&&['status','verification','blocker'].includes(event.type)&&['active','working','blocked','pending'].includes(event.status)){status=event.status;}
  }
  return status;
}
export function buildOverview(snapshot) {
  const members=Array.isArray(snapshot?.members)?snapshot.members:[];
  const events=orderedEvents(snapshot?.events);
  const assignment=events.find(event=>event.type==='assignment'&&event.from==='leader');
  const goal={title:text(snapshot?.team?.name)||text(snapshot?.team?.id),description:text(snapshot?.team?.goal)||text(snapshot?.team?.description)||assignment?.text||''};
  const progress={total:members.length,completed:0,reported:0,archived:0,blocked:0,active:0,pending:0,other:0,ratio:0};
  for(const member of members){
    const status=effectiveMemberStatus(member,events);
    const category=['complete','completed'].includes(status)?'completed':['active','working'].includes(status)?'active':['pending','waiting','idle'].includes(status)?'pending':['reported','archived','blocked'].includes(status)?status:'other';
    progress[category]++;
  }
  progress.ratio=members.length?progress.completed/members.length:0;
  const workstreams=members.map(member=>{const related=filterEvents(events,{member:member.id});return {...member,status:effectiveMemberStatus(member,events),latest:related.at(-1)||null,recordCount:related.length};});
  return {goal,progress,workstreams,coordinator:{latest:events.filter(event=>event.from==='leader'&&event.type!=='lifecycle').at(-1)||null}};
}
