export function createTranscriptScroll(){
 let saved=null;
 return {
  capture(key,element){if(!element?.clientHeight)return;saved={key,top:element.scrollTop,height:element.scrollHeight,first:element.dataset.firstRecord,end:element.scrollHeight-element.clientHeight-element.scrollTop<=4};},
  restore(key,element){if(!element?.clientHeight)return;let top=0;if(saved?.key===key){top=saved.end?element.scrollHeight-element.clientHeight:saved.top+(saved.first!==element.dataset.firstRecord?element.scrollHeight-saved.height:0);}element.scrollTop=Math.max(0,top);},
  clear(){saved=null;},
 };
}
