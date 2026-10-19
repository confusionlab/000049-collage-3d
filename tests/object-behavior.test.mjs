import test from 'node:test';import assert from 'node:assert/strict';
import {ObjectBehavior,normalizeBehavior,sampleTransition,IDENTITY_POSE,flushBehaviorSignals,pathHandle,makeBezier,insertTransitionKey} from '../src/object-behavior.js';
import {validateWorld} from '../src/world-document.js';import {copySelection,pasteSelection} from '../src/world-selection.js';
const states=['closed','opening','open'].map((id,i)=>({id,name:id,media:{type:'image',src:'/images/a.png'},trigger:i?{type:'proximity',radius:2}:{type:'default'}}));
const rule=(override={})=>({id:'open',from:'closed',to:'open',event:'interact',duration:1,mediaState:'opening',...override});
function object(transitions,extra={}){return {id:'door',x:0,z:0,width:2,rotation:0,src:'/images/a.png',states,behavior:normalizeBehavior({initial:'closed',transitions,...extra},states)};}
const tick=(machine,dt=1,p={x:0,z:0},extra={})=>machine.update(dt,p,{ready:true,...extra});
test('door remembers open state, switches transition media, and needs no movement channels',()=>{
 const layer=object([rule()]),original=JSON.stringify(layer),machine=new ObjectBehavior(layer);assert.equal(machine.interact({x:0,z:0}),true);assert.equal(machine.visualStateId,'opening');tick(machine,.5);assert.deepEqual(machine.pose,IDENTITY_POSE);assert.equal(machine.stateId,'closed');tick(machine,.5);assert.equal(machine.stateId,'open');tick(machine,100,{x:100,z:0});assert.equal(machine.stateId,'open');assert.equal(JSON.stringify(layer),original);
});
test('interaction rejects distant characters and repeated triggers during an action',()=>{
 const m=new ObjectBehavior(object([rule()]));assert.equal(m.interact({x:10,z:0}),false);assert.equal(m.interact({x:0,z:0}),true);assert.equal(m.interact({x:0,z:0}),false);tick(m,.25);assert.equal(m.active.time,.25);
});
test('movement retains its endpoint, detects proximity at the moved location and can return',()=>{
 const move=rule({id:'fly',event:'proximity.enter',channels:['position'],keys:[{t:0,x:0,z:0},{t:1,x:6,z:-2}]});
 const back=rule({id:'back',from:'open',to:'closed',event:'proximity.enter',channels:['position'],keys:[{t:0,x:6,z:-2},{t:1,x:0,z:0}]});
 const m=new ObjectBehavior(object([move,back]));tick(m,.1);assert.equal(m.active.transition.id,'fly');tick(m,1);assert.equal(m.pose.x,6);tick(m,.1);assert.equal(m.active,null);tick(m,.1,{x:6,z:-2});assert.equal(m.active.transition.id,'back');tick(m,1,{x:6,z:-2});assert.equal(m.pose.x,0);assert.equal(m.stateId,'closed');
});
test('proximity requires a new crossing and does not retrigger after a state switch',()=>{
 const m=new ObjectBehavior(object([rule({event:'proximity.enter'}),rule({id:'again',from:'open',to:'closed',event:'proximity.enter'})]));tick(m,.1);tick(m,1);tick(m,1);assert.equal(m.stateId,'open');assert.equal(m.active,null);tick(m,.1,{x:3,z:0});tick(m,.1,{x:0,z:0});assert.equal(m.active.transition.id,'again');
});
test('paused or undecoded media cannot consume the first proximity event or advance motion',()=>{
 const m=new ObjectBehavior(object([rule({event:'proximity.enter'})]));tick(m,0);tick(m,1,{x:0,z:0},{ready:false});assert.equal(m.active,null);tick(m,.1);assert.ok(m.active);tick(m,0);assert.equal(m.active.time,0);
});
test('timer and one-shot media completion transition independently',()=>{
 const m=new ObjectBehavior(object([rule({event:'timer',delay:2,duration:0})]));tick(m,1);assert.equal(m.stateId,'closed');tick(m,1);assert.equal(m.stateId,'open');
 const n=new ObjectBehavior(object([rule({event:'animation.finished',duration:0})]));tick(n,2,undefined,{duration:1,loop:true});assert.equal(n.stateId,'closed');tick(n,.1,undefined,{duration:1,loop:false});assert.equal(n.stateId,'open');
});
test('named events connect independent objects without synchronous recursion',()=>{
 const sender=new ObjectBehavior(object([rule({duration:0,emit:'door-opened'})]));
 const receiver=new ObjectBehavior(object([rule({event:'signal',signal:'door-opened',duration:0,emit:'response'})]));sender.interact({x:0,z:0});flushBehaviorSignals([{behavior:sender},{behavior:receiver}]);assert.equal(receiver.stateId,'closed');tick(receiver,.1);assert.equal(receiver.stateId,'open');assert.deepEqual(receiver.outbox,['response']);
});
test('timeline channels leave unspecified properties alone and preserve start continuity',()=>{
 const t=object([rule({channels:['position','opacity'],path:'linear',easing:'linear',keys:[{t:0,x:0,z:0,opacity:1},{t:.5,x:2,z:-1,opacity:.5},{t:1,x:4,z:0,opacity:0}]})]).behavior.transitions[0];
 assert.equal(sampleTransition(t,.5).x,2);assert.equal(sampleTransition(t,.5).opacity,.5);const pose=sampleTransition(t,0,{...IDENTITY_POSE,x:9,rotation:1});assert.equal(pose.x,9);assert.equal(pose.rotation,1);assert.equal(sampleTransition(t,1,pose).x,4);
});
test('reset restores initial state, timelines and world offsets',()=>{const m=new ObjectBehavior(object([rule()]));m.interact({x:0,z:0});tick(m,1);m.reset();assert.equal(m.stateId,'closed');assert.equal(m.active,null);assert.deepEqual(m.pose,IDENTITY_POSE);assert.equal(m.mediaTime,0);});
test('validation rejects dangling states, invalid event names, bad timeline times and nonfinite values',()=>{
 for(const t of [rule({to:'missing'}),rule({event:'eval'}),rule({duration:NaN}),rule({keys:[{t:0},{t:0}]}),rule({channels:['script']}),rule({event:'signal',signal:''})])assert.throws(()=>object([t]));
});
test('behavior survives world validation and linked duplication with independent definitions',()=>{
 const layer=object([rule({channels:['position']})]),doc=validateWorld({version:1,images:[layer],attention:[],spawn:{x:0,z:0}});const packet=copySelection(doc,new Set(['door']));const pasted=pasteSelection(doc,packet,.3,()=> 'copy').document.images[1];assert.deepEqual(pasted.behavior,layer.behavior);assert.equal(pasted.states[0].media.src,layer.states[0].media.src);pasted.behavior.transitions[0].keys[1].x=9;assert.equal(layer.behavior.transitions[0].keys[1].x,0);
});

test('distinct keyframe animations chain through states when the previous animation finishes',()=>{
 const layer=object([
  rule({id:'lift',to:'opening',mediaState:null,channels:['position'],keys:[{t:0,x:0},{t:1,x:4}]}),
  rule({id:'turn',from:'opening',to:'open',event:'transition.finished',mediaState:null,duration:2,channels:['rotation'],keys:[{t:0,rotation:0},{t:1,rotation:1}]}),
  rule({id:'return',from:'open',to:'closed',event:'transition.finished',mediaState:null,channels:['position'],keys:[{t:0,x:4},{t:1,x:0}]}),
 ]),machine=new ObjectBehavior(layer),original=JSON.stringify(layer);
 assert.equal(machine.interact({x:0,z:0}),true);tick(machine,1);assert.equal(machine.stateId,'opening');assert.equal(machine.pose.x,4);
 tick(machine,.01);assert.equal(machine.active.transition.id,'turn');assert.equal(machine.pose.x,4);tick(machine,2);assert.equal(machine.stateId,'open');assert.equal(machine.pose.rotation,1);assert.equal(machine.pose.x,4);
 tick(machine,.01);assert.equal(machine.active.transition.id,'return');tick(machine,1);assert.equal(machine.stateId,'closed');assert.equal(machine.pose.x,0);assert.equal(machine.pose.rotation,1);
 tick(machine,1);assert.equal(machine.active,null);assert.equal(JSON.stringify(layer),original);
});
test('animation completion waits through pause and loading, then is consumed once',()=>{
 const machine=new ObjectBehavior(object([rule({id:'first',duration:0}),rule({id:'next',from:'open',to:'open',event:'transition.finished'})]));
 machine.interact({x:0,z:0});tick(machine,0);tick(machine,1,undefined,{ready:false});assert.equal(machine.active,null);assert.equal(machine.completed,true);
 tick(machine,.01);assert.equal(machine.active.transition.id,'next');assert.equal(machine.completed,false);
 machine.reset();tick(machine,1);assert.equal(machine.active,null);assert.equal(machine.completed,false);
});
test('zero-duration state cycles take one transition per tick and respect rule priority',()=>{
 const machine=new ObjectBehavior(object([
  rule({id:'start',duration:0}),
  rule({id:'first-match',from:'open',to:'opening',duration:0,event:'transition.finished'}),
  rule({id:'later-match',from:'open',to:'closed',duration:0,event:'transition.finished'}),
  rule({id:'cycle',from:'opening',to:'open',duration:0,event:'transition.finished'}),
 ]));
 machine.interact({x:0,z:0});for(let i=0;i<100;i++){tick(machine,.01);assert.equal(machine.stateId,i%2?'open':'opening');}
});
test('objects own separate state and animation clocks even when they share definitions',()=>{
 const layer=object([rule({channels:['position'],keys:[{t:0,x:0},{t:1,x:3}]}),rule({id:'back',from:'open',to:'closed',event:'transition.finished'})]);
 const first=new ObjectBehavior(layer),second=new ObjectBehavior(layer);first.interact({x:0,z:0});tick(first,.5);tick(second,.5);assert.ok(first.pose.x>0);assert.equal(second.pose.x,0);assert.equal(second.stateId,'closed');assert.equal(second.active,null);
 tick(first,.5);tick(first,.01);assert.equal(first.active.transition.id,'back');assert.equal(second.completed,false);
});


test('Bézier position uses control handles in previews and state-machine playback',()=>{
 const layer=object([rule({path:'bezier',easing:'linear',channels:['position'],keys:[{t:0,x:0,z:0,out:{x:0,z:-4}},{t:1,x:4,z:0,in:{x:0,z:-4}}]})]);
 const t=layer.behavior.transitions[0];assert.deepEqual(sampleTransition(t,.5),{...IDENTITY_POSE,x:2,z:-3});
 const m=new ObjectBehavior(layer);m.interact({x:0,z:0});tick(m,.5);assert.equal(m.pose.z,-3);tick(m,.5);assert.equal(m.pose.x,4);assert.equal(m.pose.z,0);
});
test('converting automatic curves and straight paths to Bézier preserves their shapes',()=>{
 for(const path of ['smooth','linear']){
  const t=object([rule({path,channels:['position'],keys:[{t:0,x:0,z:1},{t:.4,x:2,z:-3},{t:1,x:5,z:0}]})]).behavior.transitions[0];
  const expected=Array.from({length:101},(_,i)=>sampleTransition(t,i/100));makeBezier(t);
  for(let i=0;i<=100;i++){const actual=sampleTransition(t,i/100);assert.ok(Math.abs(actual.x-expected[i].x)<1e-10);assert.ok(Math.abs(actual.z-expected[i].z)<1e-10);}
 }
});
test('adding a key splits a Bézier curve without changing its shape',()=>{
 const t=object([rule({path:'bezier',easing:'linear',channels:['position'],keys:[{t:0,x:0,z:0,out:{x:2,z:-4}},{t:1,x:5,z:0,in:{x:-2,z:-3}}]})]).behavior.transitions[0];
 const expected=Array.from({length:101},(_,i)=>sampleTransition(t,i/100)),key={t:.3,...sampleTransition(t,.3)};insertTransitionKey(t,key);
 for(let i=0;i<=100;i++){const actual=sampleTransition(t,i/100);assert.ok(Math.abs(actual.x-expected[i].x)<1e-10);assert.ok(Math.abs(actual.z-expected[i].z)<1e-10);}
 assert.ok(key.in&&key.out);assert.equal(t.keys.length,3);
});
test('Bézier handles survive validation and copying, and reject malformed coordinates',()=>{
 const layer=object([rule({path:'bezier',channels:['position'],keys:[{t:0,out:{x:2,z:-3}},{t:1,x:4,in:{x:-1,z:-2}}]})]);
 const doc=validateWorld({version:1,images:[layer],attention:[],spawn:{x:0,z:0}}),pasted=pasteSelection(doc,copySelection(doc,new Set(['door'])),.3,()=> 'bezier-copy').document.images[1];
 assert.deepEqual(pasted.behavior,layer.behavior);pasted.behavior.transitions[0].keys[0].out.z=5;assert.equal(layer.behavior.transitions[0].keys[0].out.z,-3);
 for(const handle of [null,[],{x:NaN},{z:Infinity},{x:3000}])assert.throws(()=>object([rule({path:'bezier',keys:[{t:0,out:handle},{t:1}]})]));
 const t=layer.behavior.transitions[0],before=pathHandle(t,0,'out');t.keys[0].x+=3;assert.deepEqual(pathHandle(t,0,'out'),before,'Handles stay relative when their anchor moves');
});
