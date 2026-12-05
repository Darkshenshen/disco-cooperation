import { panelConfig } from './panel-config.js';
export const missingScopeMessage=`当前对话尚未绑定团队，请在本对话中启动或重新打开 ${panelConfig.name}。`;

export function validPanelScope(scope) {
  return !!scope && ['workspace','teamId','conversationId','token'].every(key=>typeof scope[key]==='string' && scope[key].length>0);
}

export function applyPanelScope(state, value) {
  const scope=validPanelScope(value)?{workspace:value.workspace,teamId:value.teamId,conversationId:value.conversationId,token:value.token}:null;
  if(JSON.stringify(state.scope??null)===JSON.stringify(scope))return false;
  clearInterval(state.playTimer);
  Object.assign(state,{scope,generation:state.generation+1,loading:false,teams:[],snapshot:null,selectedKey:'',query:'',member:'',live:true,cursor:0,limit:100,error:'',portraitError:'',warnings:[],lastRefresh:null,playTimer:null,progressExpanded:false,returnFocus:null});
  for(const key of ['expandedStreams','enteringEvents','enteringMembers','memberActivityIds'])state[key].clear();
  return true;
}

export function validateScopedList(list,scope) {
  if(!validPanelScope(scope) || !Array.isArray(list?.teams) || list.teams.length!==1 || list.teams.some(team=>team?.workspace!==scope.workspace || team?.teamId!==scope.teamId))throw new Error('团队列表不属于当前面板范围');
  return list;
}

export function validateScopedSnapshot(snapshot,scope) {
  if(!validPanelScope(scope) || snapshot?.team?.workspace!==scope.workspace || snapshot?.team?.id!==scope.teamId || snapshot?.conversationId!==scope.conversationId)throw new Error('团队记录不属于当前面板范围');
  return snapshot;
}
