import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from 'three';
import {readGLB} from '../scripts/gltf-node.mjs';
import {normalizeCharacter} from '../src/character-rig.js';
import {MotionController} from '../src/motion-controller.js';

const names=['idle','walk','run','talk','sitDown','sit','sitTalk','standUp'];
const loops=new Set(['idle','walk','run','talk','sit','sitTalk']);
const readMotions=id=>fs.readFile(`public/motions/${id}-organic.json`,'utf8').then(JSON.parse);

for(const id of ['eric','carla','claudia']) {
  test(`${id}: organic clips retain source provenance and finite closed loop boundaries`,async()=>{
    const data=await readMotions(id);
    assert.equal(data.report.organic,true);
    assert.deepEqual(data.clips.map(clip=>clip.name).sort(),[...names].sort());
    for(const json of data.clips) {
      const clip=THREE.AnimationClip.parse(json);
      const provenance=data.report.clips[clip.name];
      assert.ok(provenance.source&&provenance.sourceName&&provenance.sourceUrl&&provenance.license?.credit,
        `${clip.name} must retain its source capture, source link, and license credit`);
      assert.ok(Number.isFinite(provenance.start)&&provenance.end>provenance.start,
        `${clip.name} must identify the original capture segment`);
      assert.ok(Number.isFinite(clip.duration)&&clip.duration>0,`${clip.name} must have a usable duration`);
      assert.ok(clip.tracks.length>0,`${clip.name} must animate the rig`);
      for(const track of clip.tracks) {
        assert.ok(track.times.length>=2,`${clip.name}/${track.name} must contain motion samples`);
        assert.ok(track.times.every(Number.isFinite)&&track.values.every(Number.isFinite),
          `${clip.name}/${track.name} must contain only finite samples`);
        for(let key=1;key<track.times.length;key++) {
          assert.ok(track.times[key]>=track.times[key-1],'keyframe time cannot run backward');
        }
        const size=track.getValueSize();
        if(track instanceof THREE.QuaternionKeyframeTrack) {
          for(let offset=0;offset<track.values.length;offset+=4) {
            assert.ok(Math.abs(Math.hypot(...track.values.slice(offset,offset+4))-1)<.001,
              `${clip.name}/${track.name} quaternion must stay normalized`);
          }
          if(loops.has(clip.name)) {
            const first=new THREE.Quaternion().fromArray(track.values).normalize();
            const last=new THREE.Quaternion().fromArray(track.values,track.values.length-4).normalize();
            assert.ok(first.angleTo(last)<.001,`${clip.name}/${track.name} must close without a rotation snap`);
          }
        } else if(loops.has(clip.name)) {
          for(let axis=0;axis<size;axis++) {
            assert.ok(Math.abs(track.values[axis]-track.values[track.values.length-size+axis])<1e-5,
              `${clip.name}/${track.name} must close without a position or scale snap`);
          }
        }
      }
    }
  });

  test(`${id}: organic locomotion blends, sits down, and physically stands back up`,async()=>{
    const data=await readMotions(id);
    const model=(await readGLB(`public/models/${id}.glb`)).scene;
    normalizeCharacter(model);
    const controller=new MotionController(model,data);
    const point=new THREE.Vector3();
    const hipHeight=()=>controller.bones.hip.getWorldPosition(point).y;
    let previousWeights={...controller.motionWeights};
    const step=()=>{
      controller.update(1/60);
      const weights=Object.values(controller.motionWeights);
      assert.ok(weights.every(weight=>Number.isFinite(weight)&&weight>=-1e-8&&weight<=1+1e-8));
      assert.ok(Math.abs(weights.reduce((a,b)=>a+b,0)-1)<1e-6,'base action weights must remain normalized');
      for(const name of names) {
        assert.ok(Math.abs(controller.motionWeights[name]-previousWeights[name])<.15,
          `${name} must fade continuously instead of snapping between frames`);
      }
      previousWeights={...controller.motionWeights};
      for(const bone of Object.values(controller.bones)) {
        assert.ok(bone.matrixWorld.elements.every(Number.isFinite),'retargeted bones must remain finite during transitions');
      }
    };
    const advance=seconds=>{for(let frame=0;frame<Math.ceil(seconds*60);frame++)step();};
    const request=name=>{
      const weights={...controller.motionWeights};
      const height=hipHeight();
      controller.setMotion(name);
      assert.deepEqual(controller.motionWeights,weights,'changing intent cannot immediately snap blend weights');
      assert.equal(hipHeight(),height,'changing intent cannot immediately move the character');
    };
    try {
      advance(2);
      const standingHeight=hipHeight();
      assert.ok(standingHeight>.65&&standingHeight<1.35,`standing hip height ${standingHeight} must fit a normalized human`);
      for(const motion of ['walk','run']) {
        request(motion);advance(1.2);
        assert.equal(controller.phase,motion);
        assert.ok(controller.motionWeights[motion]>.99);
      }
      request('sit');
      const sitDuration=controller.motionActions.sitDown.getClip().duration;
      advance(sitDuration+2);
      assert.equal(controller.phase,'sit','locomotion must settle, finish sitting down, and enter seated idle');
      assert.ok(controller.motionWeights.sit>.99);
      const seatedHeight=hipHeight();
      assert.ok(seatedHeight>.3&&seatedHeight<1.05,`seated hip height ${seatedHeight} must remain above the floor`);
      assert.ok(standingHeight-seatedHeight>.15,'sitting must physically lower the pelvis');
      assert.ok(standingHeight-seatedHeight<.8,'sitting must not drop the pelvis through the ground');
      request('idle');
      assert.equal(controller.phase,'standUp','leaving the chair must use the standing-up transition');
      const riseDuration=controller.motionActions.standUp.getClip().duration;
      advance(riseDuration+1);
      assert.equal(controller.phase,'idle','standing-up animation must finish and return to idle');
      assert.ok(controller.motionWeights.idle>.99);
      const risenHeight=hipHeight();
      assert.ok(risenHeight>seatedHeight+.15,'the character must actually rise, not only switch the state label');
      assert.ok(Math.abs(risenHeight-standingHeight)<.15,'standing up must return to the original standing height');
    } finally {
      controller.dispose();
    }
  });
}
