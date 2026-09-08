import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from 'three';
import {readGLB} from '../scripts/gltf-node.mjs';
import {normalizeCharacter} from '../src/character-rig.js';
import {MotionController} from '../src/motion-controller.js';

const angle = (a,b) => a.clone().normalize().angleTo(b.clone().normalize());

async function character(id) {
  const model=(await readGLB(`public/models/${id}.glb`)).scene;
  normalizeCharacter(model);
  return new MotionController(model,JSON.parse(await fs.readFile(`public/motions/${id}.json`)));
}

function advance(controller,seconds) {
  for(let i=0;i<Math.ceil(seconds*60);i++) {
    controller.update(1/60);
    const sum=Object.values(controller.motionWeights).reduce((a,b)=>a+b,0);
    assert.ok(Math.abs(sum-1)<1e-6,'base weights must remain normalized');
    for(const bone of Object.values(controller.bones))assert.ok(bone.matrixWorld.elements.every(Number.isFinite),'finite bone transforms');
  }
}

for(const id of ['eric','carla','claudia']) {
  test(`${id}: full-body states, sitting interruptions, contact, and pause`,async()=>{
    const c=await character(id);
    assert.equal(Object.keys(c.motionActions).length,8);
    c.setMotion('walk');advance(c,1);
    assert.equal(c.phase,'walk');
    c.setMotion('run');advance(c,1);
    assert.equal(c.phase,'run');
    c.setMotion('sit');advance(c,4);
    assert.equal(c.phase,'sit');
    const seatedHeight=c.bones.hip.getWorldPosition(new THREE.Vector3()).y;
    c.setMotion('walk');
    assert.equal(c.phase,'standUp','must stand up before walking');
    advance(c,3);
    assert.equal(c.phase,'walk');
    assert.ok(c.bones.hip.getWorldPosition(new THREE.Vector3()).y>seatedHeight+.2);
    c.setMotion('sit');advance(c,1.1);
    assert.equal(c.phase,'sitDown');
    c.setMotion('talk');advance(c,4);
    assert.equal(c.phase,'talk','latest request should win after safe sitting/standing sequence');

    // Real shoe vertices should stay above the floor, including through the walk loop.
    c.setMotion('walk');advance(c,1);
    const point=new THREE.Vector3();
    for(let frame=0;frame<90;frame++) {
      c.update(1/60);
      for(const side of ['l','r'])for(const probe of c.ground.probes[side]) {
        probe.mesh.getVertexPosition(probe.index,point).applyMatrix4(probe.mesh.matrixWorld);
        assert.ok(point.y>-.006,`shoe penetrated floor: ${point.y}`);
      }
    }
    const pose=Object.values(c.bones).map(b=>b.quaternion.clone());
    const times=Object.values(c.motionActions).map(a=>a.time);
    for(let i=0;i<20;i++)c.update(0);
    Object.values(c.bones).forEach((b,i)=>assert.ok(angle(b.quaternion,pose[i])<1e-5,'paused pose must not drift'));
    assert.deepEqual(Object.values(c.motionActions).map(a=>a.time),times);

    // Rest inspection is reversible even when paused.
    c.restPose=true;c.update(0);
    for(const [name,rotation] of Object.entries(c.rest))assert.ok(angle(c.bones[name].quaternion,rotation)<1e-5);
    c.restPose=false;c.update(0);
    Object.values(c.bones).forEach((b,i)=>assert.ok(angle(b.quaternion,pose[i])<1e-5));
    c.dispose();
  });
}

test('rapid changes preserve pose continuity and additive layers',async()=>{
  const c=await character('eric');
  const observed=['hip','head','hand_l','hand_r','foot_l','foot_r'];
  let last=observed.map(name=>c.bones[name].getWorldPosition(new THREE.Vector3()));
  let maxStep=0;
  for(const next of ['walk','run','idle','talk','sit','run','sit','idle']) {
    c.setMotion(next);
    // Changing intent alone must never snap the currently visible pose.
    observed.forEach((name,i)=>assert.ok(c.bones[name].getWorldPosition(new THREE.Vector3()).distanceTo(last[i])<1e-8));
    for(let frame=0;frame<23;frame++) {
      c.update(1/60);
      const now=observed.map(name=>c.bones[name].getWorldPosition(new THREE.Vector3()));
      now.forEach((p,i)=>{maxStep=Math.max(maxStep,p.distanceTo(last[i]));});
      last=now;
    }
  }
  assert.ok(maxStep<.13,`unexpected one-frame jump: ${maxStep}`);
  c.setMotion('idle');advance(c,4);
  c.weights={breath:0,gaze:0,posture:0};c.update(0);
  const heading=c.model.getWorldQuaternion(new THREE.Quaternion());
  const target=c.bones.head.getWorldPosition(new THREE.Vector3())
    .addScaledVector(c.attention.forward.clone().applyQuaternion(heading),3)
    .addScaledVector(c.attention.right.clone().applyQuaternion(heading),2);
  c.attention.setTargets([{id:'nearby-person',position:target,importance:1,motion:1,visible:true}]);
  advance(c,1);
  const before=c.bones.head.quaternion.clone();
  c.weights.gaze=1;c.update(0);
  assert.ok(c.bones.head.quaternion.angleTo(before)>.1,'gaze remains independent over a full-body base');
  c.dispose();
});
