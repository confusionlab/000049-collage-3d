import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {readGLB} from '../scripts/gltf-node.mjs';
import {normalizeCharacter} from '../src/character-rig.js';
import {MotionController} from '../src/motion-controller.js';
import {PoseHistory} from '../src/pose-history.js';
import {CaptureCadence} from '../src/cut-contour.js';
import {MotionActivity,adaptiveCaptureRate} from '../src/adaptive-capture.js';
import {shutterSamples} from '../src/shutter-sampling.js';

test('held photographs and shutter replay do not advance or corrupt the animation mixer',async()=>{
 const data=JSON.parse(await fs.readFile('public/motions/eric.json'));
 async function make(){const model=(await readGLB('public/models/eric.glb')).scene;normalizeCharacter(model);const c=new MotionController(model,data);c.blinkIn=Infinity;return c;}
 const baseline=await make(),replayed=await make();
 const history=new PoseHistory(replayed.model),cadence=new CaptureCadence(.5);
 try{
  for(let frame=0;frame<360;frame++){
   if(frame===120){baseline.setMotion('walk');replayed.setMotion('walk');}
   if(frame===240){baseline.setMotion('sit');replayed.setMotion('sit');}
   baseline.update(1/60);replayed.update(1/60);history.record(1/60);
   cadence.fps=frame<120?.5:12;
   const exposure=cadence.tick(1/60);
   if(exposure!==null){for(const sample of shutterSamples(exposure*.48,frame))history.apply((sample.time-1)*exposure*.48);history.restore();}
   assert.equal(replayed.elapsed,baseline.elapsed,'shutter sampling must not change simulation time');
   for(const name of ['hip','head','hand_l','foot_l','foot_r']){
    assert.ok(replayed.bones[name].position.distanceTo(baseline.bones[name].position)<1e-10);
    const a=replayed.bones[name].quaternion.toArray(),b=baseline.bones[name].quaternion.toArray();a.forEach((value,i)=>assert.ok(Math.abs(value-b[i])<1e-10,'history replay must restore contact-corrected pose exactly'));
   }
  }
 }finally{baseline.dispose();replayed.dispose();}
});

test('movement wakes a half-fps camera before its next two-second photograph',()=>{
 const activity=new MotionActivity(),cadence=new CaptureCadence(.5);let lastCapture=0,firstMovingCapture=null;
 for(let frame=0;frame<240;frame++){
  const time=frame/60,moving=time>=2.3;
  activity.observe([moving?(time-2.3)*1.5:0,1,0],1/60);
  cadence.fps=adaptiveCaptureRate(6,activity.energy,1);
  if(cadence.tick(1/60)!==null){lastCapture=time;if(moving&&firstMovingCapture===null)firstMovingCapture=time;}
 }
 assert.ok(firstMovingCapture!==null&&firstMovingCapture-2.3<.2,'continuous movement detection must not wait for the next idle exposure');
 assert.ok(lastCapture>3.8);
});
