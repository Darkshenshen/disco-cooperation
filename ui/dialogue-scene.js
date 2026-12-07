const choices=new Set(['auto','street','coast','rooftops','interior']);
const normalize=value=>choices.has(value)?value:'auto';
const scopeKey=scope=>scope?.workspace&&scope?.conversationId?`disco-cooperation:scene:${JSON.stringify([scope.workspace,scope.conversationId])}`:null;
export function createScenePreferences(storage){
 const local=new Map();
 return {
  get(scope){const key=scopeKey(scope);if(!key)return 'auto';if(local.has(key))return local.get(key);try{return normalize(storage?.getItem(key));}catch{return 'auto';}},
  set(scope,value){const key=scopeKey(scope);if(!key)return 'auto';const choice=normalize(value);local.set(key,choice);try{storage?.setItem(key,choice);}catch{}return choice;},
 };
}
export function createTranscriptScroll(){
 let saved=null;
 return {
  capture(key,element){if(!element?.clientHeight)return;saved={key,top:element.scrollTop,height:element.scrollHeight,first:element.dataset.firstRecord,end:element.scrollHeight-element.clientHeight-element.scrollTop<=4};},
  restore(key,element){if(!element?.clientHeight)return;let top=0;if(saved?.key===key){top=saved.end?element.scrollHeight-element.clientHeight:saved.top+(saved.first!==element.dataset.firstRecord?element.scrollHeight-saved.height:0);}element.scrollTop=Math.max(0,top);},
  clear(){saved=null;},
 };
}
