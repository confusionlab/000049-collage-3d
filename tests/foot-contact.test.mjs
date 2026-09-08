import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from 'three';
import {readGLB} from '../scripts/gltf-node.mjs';
import {normalizeCharacter} from '../src/character-rig.js';
import {MotionController} from '../src/motion-controller.js';

async function character(id='eric') {
  const model=(await readGLB(`public/models/${id}.glb`)).scene;
  normalizeCharacter(model);
  const actor=new THREE.Group();actor.add(model);
  const data=JSON.parse(await fs.readFile(`public/motions/${id}-organic.json`,'utf8'));
  return {actor,controller:new MotionController(model,data)};
}
const world=bone=>bone.getWorldPosition(new THREE.Vector3());
const horizontalDistance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

for(const id of ['eric','carla','claudia'])for(const motion of ['idle','talk','walk','run']) {
  test(`${id} ${motion}: stance locks reduce captured foot drift while preserving the legs`,async()=>{
    const {actor,controller}=await character(id);
    const correction=controller.ground.apply.bind(controller.ground);
    let frame=0,previous={};
    const measured={rawDrift:0,correctedDrift:0,contacts:0,releases:0,swings:0};
    controller.ground.apply=(weights,dt)=>{
      const raw={},lengths={};
      const hip=world(controller.bones.hip);
      for(const side of ['l','r']) {
        const upper=world(controller.bones['upperleg_'+side]);
        const lower=world(controller.bones['lowerleg_'+side]);
        raw[side]=world(controller.bones['foot_'+side]);
        lengths[side]=[upper.distanceTo(lower),lower.distanceTo(raw[side])];
      }
      correction(weights,dt);
      assert.ok(world(controller.bones.hip).distanceTo(hip)<1e-10,'contact correction cannot move the pelvis');
      for(const side of ['l','r']) {
        const foot=world(controller.bones['foot_'+side]);
        const upper=world(controller.bones['upperleg_'+side]);
        const lower=world(controller.bones['lowerleg_'+side]);
        assert.ok(Math.abs(upper.distanceTo(lower)-lengths[side][0])<1e-6,'thigh length must remain unchanged within floating-point rig precision');
        assert.ok(Math.abs(lower.distanceTo(foot)-lengths[side][1])<1e-6,'shin length must remain unchanged within floating-point rig precision');
        assert.ok(foot.toArray().every(Number.isFinite));
        const state=controller.ground.contacts[side],last=previous[side];
        if(frame>=60&&last) {
          if(state.planted&&last.planted&&state.weight>.95) {
            measured.rawDrift+=horizontalDistance(raw[side],last.raw);
            measured.correctedDrift+=horizontalDistance(foot,last.foot);
            measured.contacts++;
          }
          if(!state.planted&&last.planted)measured.releases++;
          if(!state.planted&&state.weight<.05&&horizontalDistance(raw[side],last.raw)>.01)measured.swings++;
        }
        previous[side]={raw:raw[side],foot,planted:state.planted};
      }
    };
    try {
      controller.setMotion(motion);
      for(frame=0;frame<240;frame++) {
        actor.position.z+=(motion==='walk'?.94:motion==='run'?2:0)/60;
        actor.updateMatrixWorld(true);
        controller.update(1/60);
      }
      assert.ok(measured.contacts>20,'the capture must establish meaningful stance periods');
      assert.ok(measured.correctedDrift<measured.rawDrift*.35+.001,
        `stance drift should fall substantially: raw ${measured.rawDrift}, corrected ${measured.correctedDrift}`);
      if(motion==='walk'||motion==='run') {
        assert.ok(measured.releases>=3,'locomotion must release contact anchors across repeated steps');
        assert.ok(measured.swings>20,'swing feet must remain free to advance through the stride');
        assert.ok(actor.position.z>3.5,'the test must exercise real world travel rather than in-place walking');
      }
    } finally {controller.dispose();}
  });
}

test('paused contacts preserve their timers and anchors; teleports and reset release them',async()=>{
  const {actor,controller}=await character();
  try {
    for(let frame=0;frame<90;frame++)controller.update(1/60);
    const before=JSON.stringify(controller.ground.contacts);
    const pose=Object.values(controller.bones).map(bone=>bone.quaternion.toArray());
    for(let frame=0;frame<60;frame++)controller.update(0);
    assert.equal(JSON.stringify(controller.ground.contacts),before,'pause must not advance contact acquisition, release, or velocity history');
    Object.values(controller.bones).forEach((bone,index)=>{
      assert.ok(bone.quaternion.clone().normalize().angleTo(new THREE.Quaternion().fromArray(pose[index]).normalize())<1e-7,'paused IK pose must remain stable');
    });
    actor.position.x+=3;actor.updateMatrixWorld(true);controller.update(1/60);
    for(const state of Object.values(controller.ground.contacts)) {
      assert.equal(state.planted,false,'a teleported actor must not pull against an old foot anchor');
      assert.equal(state.anchor,null);
      assert.equal(state.weight,0);
    }
    controller.ground.reset();
    for(const state of Object.values(controller.ground.contacts)) {
      assert.equal(state.previous,null);assert.equal(state.anchor,null);assert.equal(state.age,0);
    }
  } finally {controller.dispose();}
});

test('a turning actor releases planted feet before twisting the legs around fixed anchors',async()=>{
  const {actor,controller}=await character();
  try {
    for(let frame=0;frame<60;frame++)controller.update(1/60);
    let released=0;
    let before=Object.values(controller.ground.contacts).map(state=>state.planted);
    for(let frame=0;frame<90;frame++) {
      actor.rotation.y+=Math.PI/180;
      actor.updateMatrixWorld(true);controller.update(1/60);
      const after=Object.values(controller.ground.contacts).map(state=>state.planted);
      after.forEach((planted,index)=>{if(!planted&&before[index])released++;});
      before=after;
    }
    assert.ok(released>=2,'both feet must be able to leave their old anchors through a quarter turn');
  } finally {controller.dispose();}
});
