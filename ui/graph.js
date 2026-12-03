const recipients = event => Array.isArray(event.to) ? event.to.filter(v => typeof v === 'string') : [];
export function orderedEvents(events = []) {
  return (Array.isArray(events) ? events.filter(e => e && typeof e === 'object') : []).sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0) || (a.seq ?? 0) - (b.seq ?? 0) || String(a.id).localeCompare(String(b.id)));
}
export function filterEvents(events, { query = '', member = '', type = '', participants = {} } = {}) {
  const needle = query.trim().toLocaleLowerCase();
  return orderedEvents(events).filter(e => (!member || e.from === member || e.memberId === member || recipients(e).includes(member))
    && (!type || e.type === type)
    && (!needle || [e.text, e.from, ...recipients(e), participants[e.from], participants[e.memberId], ...recipients(e).map(id=>participants[id]), e.type, e.status].join(' ').toLocaleLowerCase().includes(needle)));
}
export function replayEvents(events, count) {
  return orderedEvents(events).slice(0, Math.max(0, Math.min(events.length, Math.floor(Number(count) || 0))));
}
export function graphEdges(events) {
  const edges = new Map();
  for (const event of orderedEvents(events)) {
    if (event.type !== 'message' || typeof event.from !== 'string' || !event.from) continue;
    for (const to of new Set(recipients(event))) {
      if (!to) continue;
      const key = JSON.stringify([event.from, to]);
      const edge = edges.get(key) || { from: event.from, to, count: 0, events: [] };
      edge.count += 1;
      edge.events.push(event);
      edges.set(key, edge);
    }
  }
  return [...edges.values()];
}
export function validateSnapshot(value) {
  if (!value || typeof value.team?.id !== 'string' || !Array.isArray(value.members) || !Array.isArray(value.events)
    || value.members.some(m => !m || typeof m.id !== 'string')
    || value.events.some(e => !e || typeof e.id !== 'string' || typeof e.type !== 'string' || typeof e.text !== 'string'
      || (e.from !== undefined && e.from !== null && typeof e.from !== 'string')
      || (e.to !== undefined && (!Array.isArray(e.to) || e.to.some(id => typeof id !== 'string'))))) {
    throw new Error('团队记录格式无效，请检查本地团队文件后重试');
  }
  return value;
}
export function memberLastUpdate(id, events) {
  return filterEvents(events, { member: id }).at(-1)?.at || null;
}
export function decodeToolResult(result) {
  const texts = (result?.content || []).filter(c => c.type === 'text').map(c => c.text);
  if (result?.isError) throw new Error(texts.join('\n') || '工具请求失败');
  if (result?.structuredContent && typeof result.structuredContent === 'object') return result.structuredContent;
  for (const text of texts) {
    try { const value = JSON.parse(text); if (value && typeof value === 'object') return value; } catch {}
  }
  throw new Error('服务未返回有效的团队数据');
}
