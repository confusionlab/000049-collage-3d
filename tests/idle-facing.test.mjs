import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Vector3} from 'three';
import {IdleFacing} from '../src/idle-facing.js';
import {WorldNavigation} from '../src/world-navigation.js';
import {PoseHistory} from '../src/pose-history.js';
import {validateSettings} from '../src/settings-document.js';
import defaults from '../src/default-settings.json' with {type:'json'};
const point=(id='important',x=3,z=0,importance=.9)=>({id,position:new Vector3(x,1.5,z),importance,visible:true});
const standing=()=>({desired:'idle',phase:'idle',speed:1,restPose:false,transition:null,motionWeights:{idle:1,walk:0,run:0},setMotion(name){this.desired=this.phase=name;}});
const heading=actor=>new Vector3(0,0,1).applyQuaternion(actor.quaternion);
const tick=(facing,controller,targets,seconds=3,hz=60,options={})=>{for(let i=0;i<seconds*hz;i++)facing.update(1/hz,controller,targets,{origin:new Vector3(0,1.5,0),...options});};

test('settled idle faces a qualifying point smoothly without moving its destination position',()=>{
 const actor=new Group(),facing=new IdleFacing(actor),controller=standing(),target=point();
 tick(facing,controller,[target],.2);assert.equal(facing.targetId,null);assert.deepEqual(heading(actor).toArray(),[0,0,1]);
 tick(facing,controller,[target],.1);assert.equal(facing.targetId,target.id);assert.ok(heading(actor).x>0&&heading(actor).x<.4);
 tick(facing,controller,[target]);assert.ok(heading(actor).dot(new Vector3(1,0,0))>.999);
 assert.deepEqual(actor.position.toArray(),[0,0,0]);assert.equal(controller.desired,'idle');
});

test('walking, arrival blend, seated motion, custom captures and rest pose retain heading ownership',()=>{
 for(const change of [{desired:'walk',phase:'walk'},{transition:{}},{motionWeights:{walk:.05}},{desired:'sit',phase:'sit'},{desired:'capture',phase:'capture'},{restPose:true}]){
  const actor=new Group(),facing=new IdleFacing(actor),controller=Object.assign(standing(),change);
  tick(facing,controller,[point()]);assert.equal(facing.targetId,null);assert.deepEqual(heading(actor).toArray(),[0,0,1]);
 }
 const actor=new Group(),facing=new IdleFacing(actor),controller=standing();tick(facing,controller,[point()],3,60,{traveling:true});assert.equal(facing.targetId,null);
});

test('visibility, attention range and adjustable inclusive importance threshold select eligible targets only',()=>{
 const actor=new Group(),facing=new IdleFacing(actor),controller=standing();
 const hidden={...point(),visible:false},far=point('far',17),under=point('under',2,0,.79),near=point('near',.1,0),vertical=point('vertical',0,0);
 tick(facing,controller,[hidden,far,under,near,vertical]);assert.equal(facing.targetId,null);
 const boundary=point('boundary',2,0,.8);tick(facing,controller,[boundary]);assert.equal(facing.targetId,'boundary');
 facing.threshold=.9;tick(facing,controller,[boundary],.1);assert.equal(facing.targetId,null);
});

test('equal-priority targets hold a stable choice; more important targets and removals retarget',()=>{
 const actor=new Group(),facing=new IdleFacing(actor),controller=standing();const a=point('a',2,0,.85),b=point('b',-3,0,.85);
 tick(facing,controller,[a,b]);assert.equal(facing.targetId,'a');b.position.x=-1;
 tick(facing,controller,[b,a]);assert.equal(facing.targetId,'a');b.importance=1;
 tick(facing,controller,[a,b]);assert.equal(facing.targetId,'b');tick(facing,controller,[a]);assert.equal(facing.targetId,'a');
 const stopped=actor.quaternion.clone();tick(facing,controller,[]);assert.equal(facing.targetId,null);assert.ok(actor.quaternion.angleTo(stopped)<1e-7);
});

test('navigation finishes first, then facing yields immediately to a new walking destination',()=>{
 const actor=new Group(),facing=new IdleFacing(actor),controller=standing(),nav=new WorldNavigation(actor);
 nav.moveTo(new Vector3(0,12,.4),controller);controller.motionWeights={walk:1};
 for(let i=0;i<240;i++){
  nav.update(1/60,controller);
  controller.motionWeights=controller.desired==='idle'?{idle:1,walk:0}:{walk:1};
  facing.update(1/60,controller,[point()],{traveling:!!nav.destination});
 }
 assert.equal(nav.destination,null);assert.equal(controller.desired,'idle');assert.equal(facing.targetId,'important');
 assert.ok(actor.position.distanceTo(new Vector3(0,0,.4))<1e-6);
 nav.moveTo(new Vector3(-4,0,0),controller);facing.update(1/60,controller,[point()],{traveling:!!nav.destination});
 assert.equal(facing.targetId,null);assert.equal(controller.desired,'walk');assert.ok(nav.destination);
});

test('rear turns survive shutter quaternion replay, pause and different display rates',()=>{
 const actors=[];
 for(const hz of [30,60,120]){
  const actor=new Group(),model=new Group();actor.add(model);const facing=new IdleFacing(actor),controller=standing();
  const history=new PoseHistory(model,{extraObjects:[actor]}),target=point('rear',-.2,-3);
  for(let i=0;i<hz*4;i++){facing.update(1/hz,controller,[target]);history.record(1/hz);history.apply(-.04);history.restore();}
  const settled=actor.quaternion.clone();facing.update(0,controller,[point('other',10,0)]);assert.ok(actor.quaternion.angleTo(settled)<1e-7);
  assert.ok(heading(actor).dot(new Vector3(-.2,0,-3).normalize())>.999);actors.push(actor);
 }
 assert.ok(actors[0].quaternion.angleTo(actors[2].quaternion)<.002);
});

test('importance threshold migrates, saves and rejects invalid values',()=>{
 const legacy=structuredClone(defaults);delete legacy.motion.faceThreshold;
 assert.equal(validateSettings(legacy).motion.faceThreshold,.8);
 for(const value of [0,.91,1]){legacy.motion.faceThreshold=value;assert.equal(validateSettings(legacy).motion.faceThreshold,value);}
 for(const value of [-1,1.1,null,'0.8',NaN]){legacy.motion.faceThreshold=value;assert.throws(()=>validateSettings(legacy));}
});
