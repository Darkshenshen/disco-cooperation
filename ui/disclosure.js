export function createDisclosureState(){
  let scopeKey=null,generation=0;const expanded=new Set();
  return {
    setScope(scope){
      const keys=['workspace','teamId','conversationId','token'];
      const next=scope&&keys.every(key=>typeof scope[key]==='string'&&scope[key])?JSON.stringify(keys.map(key=>scope[key])):null;
      if(next!==scopeKey){scopeKey=next;generation++;expanded.clear();}
    },
    bind(id){const captured=generation;const current=()=>scopeKey!==null&&captured===generation;
      return {get expanded(){return current()&&expanded.has(id);},toggle(collapsible){
        if(!current()||!collapsible)return false;
        if(expanded.has(id))expanded.delete(id);else expanded.add(id);
        return expanded.has(id);
      }};
    },
  };
}

const transitions=new WeakMap();
export function cancelDisclosure(element){
  const previous=transitions.get(element);transitions.delete(element);previous?.animation?.cancel();element.style.height='';
}
export function animateDisclosure(element,from,to,{reducedMotion=false,onFinish=()=>{}}={}){
  cancelDisclosure(element);
  const transition={animation:null};transitions.set(element,transition);
  const finish=()=>{if(transitions.get(element)!==transition)return;transitions.delete(element);onFinish();element.style.height='';};
  if(reducedMotion||typeof element.animate!=='function'||Math.abs(to-from)<1){finish();return;}
  element.style.height=`${to}px`;
  transition.animation=element.animate([{height:`${from}px`},{height:`${to}px`}],{duration:210,easing:'cubic-bezier(.2,.7,.2,1)'});
  transition.animation.onfinish=finish;
}
