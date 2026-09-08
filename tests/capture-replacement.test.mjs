import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from 'three';
import {readGLB} from '../scripts/gltf-node.mjs';
import {normalizeCharacter} from '../src/character-rig.js';
import {MotionController} from '../src/motion-controller.js';

async function fixture() {
  const model=(await readGLB('public/models/eric.glb')).scene;
  normalizeCharacter(model);
  const data=JSON.parse(await fs.readFile('public/motions/eric.json','utf8'));
  const controller=new MotionController(model,data);
  controller.blinkIn=1e6;
  const clips=['idle','talk','walk'].map(name=>THREE.AnimationClip.parse(data.clips.find(clip=>clip.name===name)));
  return {controller,clips};
}
const advance=(controller,frames)=>{for(let frame=0;frame<frames;frame++)controller.update(1/60);};
const pose=controller=>Object.values(controller.bones).map(bone=>({
  position:bone.position.clone(),quaternion:bone.quaternion.clone().normalize(),
}));
function samePose(controller,before) {
  Object.values(controller.bones).forEach((bone,index)=>{
    assert.ok(bone.position.distanceTo(before[index].position)<1e-8,'capture selection must not jump a bone position');
    assert.ok(bone.quaternion.clone().normalize().angleTo(before[index].quaternion)<1e-6,
      `capture selection must not jump ${bone.name}'s visible rotation`);
  });
}
function normalized(controller) {
  const weights=Object.values(controller.motionWeights);
  assert.ok(weights.every(weight=>Number.isFinite(weight)&&weight>=0&&weight<=1));
  assert.ok(Math.abs(weights.reduce((sum,value)=>sum+value,0)-1)<1e-8,'capture replacements must keep the full-body blend normalized');
}

test('replacing captures during a fade keeps the visible blend and releases obsolete mixer actions',async()=>{
  const {controller,clips}=await fixture();
  const baseline=controller.mixer.stats.actions.total;
  const originalNames=clips.map(clip=>clip.name),outgoing=[];
  try {
    controller.playCapture(clips[0],'First');advance(controller,12);
    for(let selection=0;selection<12;selection++) {
      const before=pose(controller);
      const additive=Object.fromEntries(Object.entries(controller.actions).map(([name,action])=>[name,action.getEffectiveWeight()]));
      const previous=controller.motionActions.capture;
      const previousWeight=previous.getEffectiveWeight();
      outgoing.push(previous);
      // Alternate clips and also reuse exactly the same caller-owned clip object.
      controller.playCapture(clips[Math.floor(selection/2)%clips.length],`Selection ${selection}`);
      assert.notEqual(controller.motionActions.capture,previous,'the incoming capture needs an independent mixer action');
      assert.equal(previous.getEffectiveWeight(),previousWeight,'outgoing contribution must not be discarded immediately');
      samePose(controller,before);normalized(controller);
      controller.update(0);
      samePose(controller,before);normalized(controller);
      for(const [name,weight] of Object.entries(additive)) {
        assert.ok(Math.abs(controller.actions[name].getEffectiveWeight()-weight)<1e-8,
          'replacing the capture must preserve additive attenuation across outgoing captures');
      }
      for(let frame=0;frame<6;frame++){controller.update(1/60);normalized(controller);}
    }
    advance(controller,60);
    assert.equal(controller.retiredCaptures.size,0,'completed fades must drop all retired capture references');
    assert.equal(controller.mixer.stats.actions.total,baseline+1,'repeated replacements must not accumulate cached mixer actions');
    assert.equal(Object.keys(controller.motionActions).length,9,'only the standard actions and latest capture remain');
    for(const action of outgoing) {
      assert.equal(action.isScheduled(),false,'obsolete actions must stop contributing');
      assert.equal(controller.mixer.existingAction(action.getClip(),controller.model),null,'obsolete action caches must be released');
    }
    assert.deepEqual(clips.map(clip=>clip.name),originalNames,'playing a capture must not rename caller-owned assets');
    assert.equal(controller.motionWeights.capture,1);
    assert.equal(controller.status,'Selection 11');
  } finally {controller.dispose();}
});

test('leaving an interrupted capture fade returns to base motion without hidden weighted actions',async()=>{
  const {controller,clips}=await fixture();
  const baseline=controller.mixer.stats.actions.total;
  try {
    controller.playCapture(clips[0],'First');advance(controller,60);
    const first=controller.motionActions.capture;
    controller.playCapture(clips[1],'Second');advance(controller,10);
    const second=controller.motionActions.capture;
    controller.playCapture(clips[2],'Third');advance(controller,7);
    controller.setMotion('idle');advance(controller,60);
    assert.equal(controller.motionWeights.idle,1);assert.equal(controller.motionWeights.capture,0);
    normalized(controller);
    assert.equal(controller.retiredCaptures.size,0);
    assert.equal(controller.mixer.stats.actions.total,baseline+1);
    assert.equal(controller.mixer.existingAction(first.getClip(),controller.model),null);
    assert.equal(controller.mixer.existingAction(second.getClip(),controller.model),null);
    for(const [name,action] of Object.entries(controller.motionActions)) {
      assert.equal(action.getEffectiveWeight(),name==='idle'?1:0,'no outgoing capture may keep an invisible unmanaged weight');
    }
  } finally {controller.dispose();}
});
