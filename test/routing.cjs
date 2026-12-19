const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const code = fs.readFileSync(__dirname+'/../extension/routing.js','utf8');
function harness() {
  const timers=new Map(), sent=[], events={};
  let next=0;
  const {create}=vm.runInNewContext(code+';IPRouting',{
    setTimeout: cb=>{timers.set(++next,cb);return next;},
    clearTimeout: id=>timers.delete(id),
  });
  const routing=create({tabs:{sendMessage:async (tab,m,options)=>sent.push({tab,...m,frame:options?.frameId}), ...Object.fromEntries(['onActivated','onRemoved','onUpdated'].map(name=>[name,{addListener: cb=>events[name]=cb}]))}});
  const msg=(tab,frame,m)=>routing.handle(m,{tab:{id:tab,windowId:1},frameId:frame});
  const lookup=(tab,frame)=>{msg(tab,frame,{type:'shortcut',command:'lookup'});return sent.at(-1).requestId};
  const candidate=(tab,frame,id,quality,seenAt)=>msg(tab,frame,{type:'lookup-candidate',requestId:id,quality,seenAt});
  const flush=()=>{for(const [id,cb] of [...timers]){timers.delete(id);cb()}};
  const present=()=>sent.filter(m=>m.command==='present').map(m=>[m.tab,m.frame,m.requestId]);
  return {sent,msg,lookup,candidate,flush,present,events};
}
test('multi-frame lookup elects one actual IP and does not present the no-IP hint',()=>{
  const h=harness(),id=h.lookup(1,0);
  h.candidate(1,0,id,0,999);
  h.candidate(1,4,id,2,100);
  h.candidate(1,5,id,1,900);
  assert.equal(h.present().length,0);
  h.flush();
  assert.deepEqual(h.present(),[[1,4,id]]);
  h.candidate(1,6,id,2,9999);h.flush();
  assert.deepEqual(h.present(),[[1,4,id]]);
});
test('latest hovered IP wins over a stale IP even with keyboard focus elsewhere',()=>{
  const h=harness(),id=h.lookup(3,0);
  h.candidate(3,0,id,2,100);
  h.candidate(3,9,id,2,200);
  h.candidate(3,2,id,2,150);
  h.flush();assert.deepEqual(h.present(),[[3,9,id]]);
});
test('rapid lookups supersede older requests and Escape cancels pending work',()=>{
  const h=harness(),old=h.lookup(1,0);
  h.candidate(1,7,old,2,10);
  const current=h.lookup(1,0);
  h.candidate(1,7,old,2,99);
  h.candidate(1,2,current,2,11);
  h.flush();assert.deepEqual(h.present(),[[1,2,current]]);
  const cancel=h.lookup(1,0);h.candidate(1,2,cancel,2,12);
  h.msg(1,0,{type:'shortcut',command:'close'});
  h.flush();assert.deepEqual(h.present(),[[1,2,current]]);
  assert.equal(h.sent.at(-1).command,'close');
});
test('tabs are isolated and hints are allowed only from the top-level frame',()=>{
  const h=harness(),id1=h.lookup(1,0),id2=h.lookup(2,1),id3=h.lookup(3,0);
  h.candidate(1,0,id1,0,10);
  h.candidate(2,8,id2,0,10);
  h.candidate(3,4,id3,2,20);
  h.candidate(2,5,id3,2,99);
  h.flush();assert.deepEqual(h.present(),[[1,0,id1],[3,4,id3]]);
  h.msg(3,0,{type:'shortcut',command:'summary'});
  assert.equal(h.sent.at(-1).command,'summary');
});

test('leaving a tab dismisses its visible popup and cancels any pending election',()=>{
  const h=harness(),id=h.lookup(1,0);h.candidate(1,4,id,2,1);h.flush();
  assert.equal(h.present().length,1);
  h.events.onActivated({tabId:2,windowId:1});
  assert.equal(h.sent.at(-1).command,'close');assert.equal(h.sent.at(-1).tab,1);
  const next=h.lookup(2,0);h.candidate(2,2,next,2,2);
  h.events.onActivated({tabId:3,windowId:1});h.flush();
  assert.equal(h.present().length,1);
  assert.equal(h.sent.at(-1).tab,2);
});
test('removing a tab cancels pending elections and navigation dismisses popup',()=>{
  const h=harness(),id=h.lookup(1,0);h.candidate(1,2,id,2,2);
  h.events.onRemoved(1);h.flush();assert.equal(h.present().length,0);
  const next=h.lookup(2,0);h.candidate(2,3,next,2,3);
  h.events.onUpdated(2,{status:'loading'});h.flush();
  assert.equal(h.present().length,0);assert.equal(h.sent.at(-1).command,'close');
});
