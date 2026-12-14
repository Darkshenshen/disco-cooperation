// Preserve source event semantics: a lifecycle or progress record is not a spoken message.
export function eventPresentation(event, {compactSystemEvents=false}={}) {
  if(event.type==='outbox')return {kind:'dialogue',layout:'dialogue',speaker:event.from};
  return {
    kind: event.type === 'message' ? 'dialogue' : 'system',
    layout: event.type==='message'?'dialogue':compactSystemEvents||event.type==='lifecycle'?'hint':event.type==='blocker'?'blocker':'compact',
    speaker: event.type === 'lifecycle' ? '' : (event.from || event.memberId || ''),
  };
}

export function communicationCounts(events) {
  let delivered=0,peer=0,unconfirmed=0;
  for(const event of events){
    if(event.type==='outbox')unconfirmed++;
    else if(event.type==='message'&&event.deliveryStatus==='delivered'){
      delivered++;
      if(event.from!=='leader'&&event.to?.some(id=>id!=='leader'&&id!==event.from))peer++;
    }
  }
  return {delivered,peer,unconfirmed};
}

export function communicationLabel(event) {
  if(event.type==='outbox')return ({pending:'待确认送达',unknown:'送达未知',failed:'发送失败'})[event.deliveryStatus]||'未确认送达';
  return event.deliveryStatus==='delivered'?'已送达':'';
}

// Presentation-only labels: the durable event text remains unchanged and available in details.
export function lifecycleSummary(event) {
  const text=String(event.text||'团队状态已更新').replace(/\s+/g,' ').trim();
  const [operation,...rest]=text.split(': '),detail=rest.join(': '),member=detail.match(/^member (\S+)/)?.[1];
  if(operation==='created')return `团队已创建${detail?` · ${detail.replace(/^team /,'')}`:''}`;
  if(operation==='add-member'&&member)return `成员 ${member} 加入团队`;
  if(['bind-agent','bind-thread'].includes(operation)&&member)return `成员 ${member} 已连接`;
  if(operation==='set-status'&&member){const status=detail.match(/ -> ([a-z]+)/)?.[1];const labels={active:'开始工作',reported:'已汇报',blocked:'遇到阻塞',archived:'记录已归档',pending:'等待开始'};return `成员 ${member}${labels[status]||'状态已更新'}`;}
  if(operation==='set-language')return '团队协作语言已更新';
  if(['archive','archive-member'].includes(operation))return member?`成员 ${member} 记录已归档`:'团队记录已归档';
  return text;
}

// Keep portrait errors separate from team data and prevent stale completions from repainting it.
export function createPortraitLoader(ensure) {
  let generation = 0;
  let current = null;
  return {
    invalidate() { generation++; current = null; },
    load(teamKey, memberIds, retry = false) {
      const ids = [...new Set(memberIds)].sort();
      const key = JSON.stringify([teamKey, ids]);
      if (current?.key === key) {
        if (current.status === 'pending') return current.promise;
        if (!retry) return Promise.resolve(false);
      }
      const token = ++generation;
      const request = { key, status: 'pending', promise: null };
      current = request;
      request.promise = (async () => {
        try {
          await ensure(ids);
          if (token !== generation) return false;
          request.status = 'loaded';
          return true;
        } catch (error) {
          if (token !== generation) return false;
          request.status = 'failed';
          throw error;
        }
      })();
      return request.promise;
    },
  };
}
