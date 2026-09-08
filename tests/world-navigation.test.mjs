import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from 'three';
import {WorldNavigation} from '../src/world-navigation.js';
import {readGLB} from '../scripts/gltf-node.mjs';
import {normalizeCharacter} from '../src/character-rig.js';
import {MotionController} from '../src/motion-controller.js';
import {PoseHistory} from '../src/pose-history.js';

function fakeController(){
 return {speed:1,auto:true,desired:'idle',phase:'idle',restPose:false,motionWeights:{walk:0},transition:null,
  setMotion(name){this.auto=false;this.desired=this.phase=name;this.transition={time:0,start:this.motionWeights.walk,end:name==='walk'?1:0};},
  update(dt){if(!this.transition||this.restPose)return;const t=this.transition;t.time+=dt*this.speed;const u=Math.min(1,t.time/.7);this.motionWeights.walk=t.start+(t.end-t.start)*u*u*(3-2*u);if(u===1)this.transition=null;},
 };
}
function simulate(nav,controller,seconds,dt=1/60){
 for(let t=0;t<seconds-1e-9;t+=dt){controller.update(dt);nav.update(dt,controller);}
}

test('clicking requests walking, preserves altitude, and follows animation speed and weight',()=>{
 const actor=new THREE.Group(),controller=fakeController(),nav=new WorldNavigation(actor);
 actor.position.y=2;
 const target=new THREE.Vector3(0,999,10);
 assert.equal(nav.moveTo(target,controller),true);
 assert.equal(controller.auto,false);assert.equal(controller.desired,'walk');
 target.z=0;assert.equal(nav.destination.z,10,'destination must not alias the caller’s vector');
 nav.update(.1,controller);assert.equal(actor.position.z,0,'zero walking weight cannot translate the actor');
 controller.motionWeights.walk=1;controller.speed=2;
 nav.update(.1,controller);assert.ok(Math.abs(actor.position.z-.188)<1e-9);
 controller.motionWeights.walk=.5;nav.update(.1,controller);assert.ok(Math.abs(actor.position.z-.282)<1e-9);
 assert.equal(actor.position.y,2);
});

test('arrival slows with the idle fade and reaches its exact point without overshooting',()=>{
 const results=[];
 for(const dt of [1/30,1/60,1/120]){
  const actor=new THREE.Group(),controller=fakeController(),nav=new WorldNavigation(actor);
  nav.moveTo(new THREE.Vector3(0,0,2),controller);
  let previous=0,lateSteps=[];
  for(let i=0;i<Math.ceil(6/dt);i++){
   controller.update(dt);nav.update(dt,controller);
   assert.ok(actor.position.z>=previous-1e-9&&actor.position.z<=2+1e-9);
   if(controller.desired==='idle'&&nav.destination)lateSteps.push(actor.position.z-previous);
   previous=actor.position.z;
  }
  assert.ok(lateSteps.length>5);
  assert.ok(lateSteps.at(-1)<lateSteps[0]*.1,'final travel must taper rather than stop at full speed');
  assert.equal(nav.destination,null);assert.equal(controller.desired,'idle');
  assert.ok(controller.motionWeights.walk<1e-8);
  results.push(actor.position.z);
 }
 assert.deepEqual(results,[2,2,2]);
});

test('new destinations steer smoothly using the shortest yaw and cancel cleanly',()=>{
 const actor=new THREE.Group(),controller=fakeController(),nav=new WorldNavigation(actor);
 actor.rotation.y=THREE.MathUtils.degToRad(179);
 const direction=THREE.MathUtils.degToRad(-179);
 nav.moveTo(new THREE.Vector3(Math.sin(direction)*5,0,Math.cos(direction)*5),controller);
 controller.motionWeights.walk=1;
const before=actor.rotation.y;
 nav.update(1/60,controller);
 const forward=new THREE.Vector3(0,0,1).applyQuaternion(actor.quaternion),after=Math.atan2(forward.x,forward.z);
 const turn=Math.atan2(Math.sin(after-before),Math.cos(after-before));
 assert.ok(turn>0&&turn<.02,'crossing ±π must take the short turn');
 const position=actor.position.clone(),yaw=actor.rotation.y;
 nav.moveTo(new THREE.Vector3(4,0,4),controller);
 assert.deepEqual(actor.position,position);assert.equal(actor.rotation.y,yaw,'retargeting cannot snap orientation');
 simulate(nav,controller,14);
 assert.equal(nav.destination,null);assert.ok(actor.position.distanceTo(new THREE.Vector3(4,0,4))<1e-7);
 nav.moveTo(new THREE.Vector3(-2,0,0),controller);nav.cancel();
 assert.equal(nav.destination,null);assert.equal(controller.desired,'idle');
});

test('pause, rest pose and seated transitions hold the actor still; bad points cannot corrupt it',()=>{
 const actor=new THREE.Group(),controller=fakeController(),nav=new WorldNavigation(actor);
 nav.moveTo(new THREE.Vector3(5,0,5),controller);controller.motionWeights.walk=1;
 nav.update(0,controller);assert.equal(actor.position.length(),0);assert.equal(actor.rotation.y,0);
 controller.restPose=true;nav.update(.1,controller);assert.equal(actor.position.length(),0);assert.equal(actor.rotation.y,0);
 controller.restPose=false;
 for(const phase of ['sit','sitTalk','sitDown','standUp']){controller.phase=phase;nav.update(.1,controller);assert.equal(actor.position.length(),0);}
 assert.equal(nav.moveTo(new THREE.Vector3(Infinity,0,1),controller),false);
 assert.equal(nav.moveTo(new THREE.Vector3(NaN,0,1),controller),false);
 nav.moveTo(new THREE.Vector3(100,0,100),controller);assert.ok(Math.abs(nav.destination.length()-30)<1e-8);
 assert.ok(actor.position.toArray().every(Number.isFinite));
});

test('an actual organic seated character rises before beginning world travel',async()=>{
 const model=(await readGLB('public/models/eric.glb')).scene;
 normalizeCharacter(model);
 const actor=new THREE.Group();actor.add(model);
 const data=JSON.parse(await fs.readFile('public/motions/eric-organic.json','utf8'));
 const controller=new MotionController(model,data),nav=new WorldNavigation(actor);
 try{
  controller.setMotion('sit');
  for(let i=0;i<240;i++)controller.update(1/60);
  assert.equal(controller.phase,'sit');
  nav.moveTo(new THREE.Vector3(0,0,2),controller);
  assert.equal(controller.phase,'standUp');
  let sawWalking=false;
  for(let i=0;i<420;i++){
   controller.update(1/60);
   const before=actor.position.clone();
   nav.update(1/60,controller);
   if(controller.phase==='standUp')assert.deepEqual(actor.position,before,'rising cannot slide the actor across the ground');
   if(controller.motionWeights.walk>.1&&actor.position.z>0)sawWalking=true;
   assert.ok(actor.position.toArray().every(Number.isFinite));
  }
  assert.equal(sawWalking,true);assert.equal(nav.destination,null);
  assert.ok(Math.abs(actor.position.z-2)<1e-7);assert.equal(controller.phase,'idle');
 }finally{controller.dispose();}
});

test('short side and rear targets finish rather than orbiting while the gait runs forever',()=>{
 // Exercise the production order: world movement, then animation/contact solve.
 for(const distance of [.026,.05,.1,.2,.5,2])for(const degrees of [0,30,60,90,120,150,180])for(const initialWeight of [0,1]){
  const actor=new THREE.Group(),controller=fakeController(),nav=new WorldNavigation(actor);
  controller.motionWeights.walk=initialWeight;
  const angle=THREE.MathUtils.degToRad(degrees),target=new THREE.Vector3(Math.sin(angle)*distance,0,Math.cos(angle)*distance);
  nav.moveTo(target,controller);
  for(let i=0;i<900;i++){nav.update(1/60,controller);controller.update(1/60);}
  assert.equal(nav.destination,null,`${distance}m target at ${degrees}° must complete`);
  assert.equal(controller.phase,'idle');assert.ok(controller.motionWeights.walk<1e-8);
  assert.ok(actor.position.distanceTo(target)<1e-7);
  assert.ok(Math.abs(actor.rotation.y)<Math.PI*3,'arrival must not accumulate endless turns');
 }
});

test('changing a target during the stop fade resumes and then finishes on the new point',()=>{
 const actor=new THREE.Group(),controller=fakeController(),nav=new WorldNavigation(actor);
 nav.moveTo(new THREE.Vector3(0,0,.4),controller);
 for(let i=0;i<300&&!nav.stop;i++){nav.update(1/60,controller);controller.update(1/60);}
 assert.ok(nav.stop,'the first destination should enter a stop fade');
 const target=actor.position.clone().add(new THREE.Vector3(-.06,0,-.04));
 nav.moveTo(target,controller);
 assert.equal(nav.stop,null);assert.equal(controller.desired,'walk');
 for(let i=0;i<600;i++){nav.update(1/60,controller);controller.update(1/60);}
 assert.equal(nav.destination,null);assert.equal(controller.phase,'idle');
 assert.ok(controller.motionWeights.walk<1e-8);assert.ok(actor.position.distanceTo(target)<1e-7);
});

test('a real organic controller finishes a nearby rear click and remains standing',async()=>{
 const model=(await readGLB('public/models/eric.glb')).scene;normalizeCharacter(model);
 const actor=new THREE.Group();actor.add(model);
 const data=JSON.parse(await fs.readFile('public/motions/eric-organic.json','utf8'));
 const controller=new MotionController(model,data),nav=new WorldNavigation(actor,{walkSpeed:data.report.clips.walk.rootSpeed});
 try{
  nav.moveTo(new THREE.Vector3(.08,0,-.04),controller);
  for(let i=0;i<600;i++){nav.update(1/60,controller);actor.updateMatrixWorld(true);controller.update(1/60);}
  assert.equal(nav.destination,null);assert.equal(controller.desired,'idle');assert.equal(controller.phase,'idle');
  assert.ok(controller.motionWeights.walk<1e-8);assert.ok(controller.motionWeights.idle>.999);
  const arrived=actor.position.clone(),yaw=actor.rotation.y;
  for(let i=0;i<120;i++){nav.update(1/60,controller);controller.update(1/60);}
  assert.deepEqual(actor.position,arrived);assert.equal(actor.rotation.y,yaw);
 }finally{controller.dispose();}
});

test('shutter pose-history quaternion restoration cannot trap a rear destination at 90 degrees',async()=>{
 const model=(await readGLB('public/models/eric.glb')).scene;normalizeCharacter(model);
 const actor=new THREE.Group();actor.add(model);
 const data=JSON.parse(await fs.readFile('public/motions/eric-organic.json','utf8'));
 const controller=new MotionController(model,data),nav=new WorldNavigation(actor,{walkSpeed:data.report.clips.walk.rootSpeed});
 const history=new PoseHistory(model,{extraObjects:[actor]});
 try{
  const target=new THREE.Vector3(0,0,-1.176);
  nav.moveTo(target,controller);
  let reachedRearHeading=false;
  for(let i=0;i<480;i++){
   nav.update(1/60,controller);actor.updateMatrixWorld(true);controller.update(1/60);history.record(1/60);
   if(i%10===0){history.apply(-.08);history.apply(-.04);history.apply(0);history.restore();}
   const forward=new THREE.Vector3(0,0,1).applyQuaternion(actor.quaternion);
   if(forward.z<-.8)reachedRearHeading=true;
  }
  assert.equal(reachedRearHeading,true,'the figure must turn past the Euler ±90° branch');
  assert.equal(nav.destination,null);assert.equal(controller.phase,'idle');assert.ok(controller.motionWeights.idle>.999);
  assert.ok(actor.position.distanceTo(target)<1e-7,'history playback must not undo world navigation');
 }finally{controller.dispose();}
});
