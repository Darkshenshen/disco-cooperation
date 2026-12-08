import test from 'node:test';
import assert from 'node:assert/strict';
import {createTranscriptScroll} from '../ui/dialogue-scene.js';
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
