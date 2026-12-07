import test from 'node:test';
import assert from 'node:assert/strict';
import {createScenePreferences,createTranscriptScroll} from '../ui/dialogue-scene.js';
const scope={workspace:'C:/project',conversationId:'chat-a',teamId:'generation-1',token:'token-1'};
const memory=()=>{const data=new Map();return {getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)};};
test('scene preferences persist per chat and workspace, across team generations and tokens',()=>{
 const storage=memory(),prefs=createScenePreferences(storage);
 assert.equal(prefs.get(scope),'auto');prefs.set(scope,'rooftops');
 assert.equal(createScenePreferences(storage).get({...scope,teamId:'generation-2',token:'token-2'}),'rooftops');
 assert.equal(prefs.get({...scope,conversationId:'chat-b'}),'auto');
 assert.equal(prefs.get({...scope,workspace:'C:/other'}),'auto');
 prefs.set(scope,'bad-url');assert.equal(prefs.get(scope),'auto');
 assert.equal(prefs.set(null,'coast'),'auto');assert.equal(prefs.get(null),'auto');
});
test('unavailable browser storage retains the choice in this panel without breaking rendering',()=>{
 const prefs=createScenePreferences({getItem(){throw Error('denied');},setItem(){throw Error('denied');}});
 prefs.set(scope,'interior');assert.equal(prefs.get(scope),'interior');
 assert.equal(prefs.get({...scope,conversationId:'other'}),'auto');
});
const viewport=(top=0,height=2000,first='first')=>({scrollTop:top,scrollHeight:height,clientHeight:500,dataset:{firstRecord:first}});
test('refresh and tab switching preserve reading position without following new messages',()=>{
 const scroll=createTranscriptScroll(),before=viewport(340);scroll.capture('chat/filter',before);
 scroll.capture('chat/filter',{...before,clientHeight:0,scrollTop:0});
 const after=viewport(0,2400);scroll.restore('chat/filter',after);assert.equal(after.scrollTop,340);
 scroll.restore('other-chat',after);assert.equal(after.scrollTop,0);
 scroll.clear();scroll.restore('chat/filter',after);assert.equal(after.scrollTop,0);
});
test('loading earlier records preserves the visible passage and latest view follows appended messages',()=>{
 const scroll=createTranscriptScroll();scroll.capture('chat',viewport(320,2000,'old-first'));
 const earlier=viewport(0,2600,'earlier-first');scroll.restore('chat',earlier);assert.equal(earlier.scrollTop,920);
 scroll.capture('chat',viewport(1500,2000));const latest=viewport(0,2400);scroll.restore('chat',latest);assert.equal(latest.scrollTop,1900);
});
