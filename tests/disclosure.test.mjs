import test from 'node:test';
import assert from 'node:assert/strict';
const disclosure=await import('../ui/disclosure.js').catch(error=>{if(error.code==='ERR_MODULE_NOT_FOUND')return {};throw error;});
const scope={workspace:'C:/qa',teamId:'team-a',conversationId:'chat-a',token:'one'};
function state(){assert.equal(typeof disclosure.createDisclosureState,'function','原位展开状态尚未实现');return disclosure.createDisclosureState();}

test('same-scope refresh retains expanded messages while short messages stay unchanged',()=>{
  const s=state();s.setScope(scope);const long=s.bind('message-1');long.toggle(true);assert.equal(long.expanded,true);
  s.setScope({...scope});assert.equal(s.bind('message-1').expanded,true);
  const short=s.bind('short');assert.equal(short.toggle(false),false);assert.equal(short.expanded,false);
});
test('changing or clearing conversation scope resets expansion and invalidates old controls',()=>{
  const s=state();s.setScope(scope);const old=s.bind('shared-id');old.toggle(true);
  s.setScope({...scope,conversationId:'chat-b',token:'two'});assert.equal(s.bind('shared-id').expanded,false);
  old.toggle(true);assert.equal(s.bind('shared-id').expanded,false);
  s.bind('shared-id').toggle(true);s.setScope(null);assert.equal(s.bind('shared-id').expanded,false);
  assert.equal(s.bind('shared-id').toggle(true),false);
});
test('token replacement cannot carry disclosure state to a newly authorized panel',()=>{
  const s=state();s.setScope(scope);s.bind('x').toggle(true);s.setScope({...scope,token:'replacement'});assert.equal(s.bind('x').expanded,false);
});
test('reduced motion settles immediately without starting a height animation',()=>{
  assert.equal(typeof disclosure.animateDisclosure,'function');let settled=0;
  const element={style:{},animate(){assert.fail('reduced motion must not animate');}};
  disclosure.animateDisclosure(element,60,240,{reducedMotion:true,onFinish(){settled++;}});
  assert.equal(settled,1);assert.equal(element.style.height,'');
});
test('rapid toggles cancel the old animation and only the latest completion settles',()=>{
  assert.equal(typeof disclosure.animateDisclosure,'function');const animations=[];let settled='';
  const element={style:{},animate(){const animation={cancelled:false,cancel(){this.cancelled=true;}};animations.push(animation);return animation;}};
  disclosure.animateDisclosure(element,60,240,{onFinish(){settled='expanded';}});
  disclosure.animateDisclosure(element,100,60,{onFinish(){settled='collapsed';}});
  assert.equal(animations[0].cancelled,true);animations[0].onfinish();assert.equal(settled,'');
  animations[1].onfinish();assert.equal(settled,'collapsed');assert.equal(element.style.height,'');
});
