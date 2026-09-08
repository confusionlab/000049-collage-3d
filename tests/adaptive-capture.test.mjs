import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from 'three';
import {MotionActivity,adaptiveCaptureRate} from '../src/adaptive-capture.js';
import {CaptureCadence} from '../src/cut-contour.js';
import {readGLB} from '../scripts/gltf-node.mjs';
import {normalizeCharacter} from '../src/character-rig.js';
import {MotionController} from '../src/motion-controller.js';

test('stillness captures slowly and actual joint movement raises capture rate',()=>{
  const activity=new MotionActivity(),points=[0,1,0,0,1.6,0];
  for(let frame=0;frame<120;frame++)activity.observe(points,1/60);
  const idle=activity.energy;
  for(let frame=0;frame<60;frame++) {
    points[3]+=.03;
    activity.observe(points,1/60);
  }
  assert.equal(idle,0);
  assert.ok(activity.energy>.9,'a rapidly moving hand must be detected even when another joint stays still');
  assert.ok(adaptiveCaptureRate(6,activity.energy)>adaptiveCaptureRate(6,idle)+8);
});

test('zero response preserves the exact selected rate and full response stays within 0.5–12 fps',()=>{
  for(const base of [5,6,8])for(const activity of [-10,0,.15,.5,.8,1,10]) {
    assert.equal(adaptiveCaptureRate(base,activity,0),base);
    const rate=adaptiveCaptureRate(base,activity,1);
    assert.ok(rate>=.5&&rate<=12,`capture rate ${rate} outside supported bounds`);
  }
  assert.equal(adaptiveCaptureRate(6,0,1),.5);
  assert.equal(adaptiveCaptureRate(6,1,1),12);
  for(const activity of [0,.4,1]) {
    const full=adaptiveCaptureRate(6,activity,1);
    const half=adaptiveCaptureRate(6,activity,.5);
    assert.ok(half>=Math.min(6,full)&&half<=Math.max(6,full));
  }
});

test('activity rises promptly, settles gently, and remains stable during pause and reset',()=>{
  const activity=new MotionActivity(),points=[0,1,0];
  activity.observe(points,1/60);
  for(let frame=0;frame<12;frame++) {
    points[0]+=.03;
    activity.observe(points,1/60);
  }
  const moving=activity.energy;
  assert.ok(moving>.85,'fast motion should become visible within a fifth of a second');
  for(let frame=0;frame<12;frame++)activity.observe(points,1/60);
  const settling=activity.energy;
  assert.ok(settling<moving&&settling>moving*.6,'stopping must ease down rather than snap to idle');
  for(let frame=0;frame<120;frame++) {
    assert.equal(activity.observe([100,100,100],0),settling,'pause must not divide by zero or alter activity');
  }
  activity.observe(points,1/60);
  assert.ok(activity.energy<settling,'paused samples must not replace the last moving sample');
  for(let frame=0;frame<300;frame++)activity.observe(points,1/60);
  assert.ok(Number.isFinite(activity.energy)&&activity.energy<.001,'stillness eventually settles to idle');
  activity.reset();
  assert.equal(activity.energy,0);
  assert.equal(activity.observe([200,200,200],1/60),0,'a new character must establish a fresh baseline without an artificial movement spike');
});

for(const refresh of [60,120]) {
  test(`adaptive capture conserves simulation time on a ${refresh} Hz display`,()=>{
    const cadence=new CaptureCadence(6);
    let simulated=0,captures=0,minimum=Infinity,maximum=0;
    for(let frame=0;frame<refresh*12;frame++) {
      const activity=(1-Math.cos(frame/refresh*Math.PI/3))/2;
      cadence.fps=adaptiveCaptureRate(6,activity,1);
      const elapsed=cadence.tick(1/refresh);
      if(elapsed!==null) {
        simulated+=elapsed;captures++;
        // The initial immediate capture is not a complete capture interval.
        if(captures>1){minimum=Math.min(minimum,elapsed);maximum=Math.max(maximum,elapsed);}
      }
    }
    assert.ok(simulated<=12+1e-9&&simulated>=10-1/refresh,
      'captured simulation time must equal wall time minus at most the pending low-rate frame');
    assert.ok(captures>24&&captures<144,'capture count must respond across the low and high rates');
    assert.ok(maximum>minimum*2,'capture intervals must actually change as activity changes');
  });
}

test('real Eric idle, walk and run poses drive the activity measurement',async()=>{
  const model=(await readGLB('public/models/eric.glb')).scene;
  normalizeCharacter(model);
  const controller=new MotionController(model,JSON.parse(await fs.readFile('public/motions/eric.json')));
  // Match the production measurement, including the head-facing probe so that
  // a look-around gesture registers even when the neck stays in one location.
  const names=['hip','spine_03','head','hand_l','hand_r','foot_l','foot_r'];
  const position=new THREE.Vector3(),rotation=new THREE.Quaternion();
  const averages={};
  try {
    for(const mode of ['idle','walk','run']) {
      controller.setMotion(mode);
      const activity=new MotionActivity();
      let sum=0,count=0;
      for(let frame=0;frame<480;frame++) {
        controller.update(1/60);
        const points=[];
        for(const name of names) {
          controller.bones[name].getWorldPosition(position);
          points.push(position.x,position.y,position.z);
        }
        const head=controller.bones.head;
        head.getWorldQuaternion(rotation);
        position.set(0,0,.2).applyQuaternion(rotation).add(head.getWorldPosition(new THREE.Vector3()));
        points.push(position.x,position.y,position.z);
        const energy=activity.observe(points,1/60);
        assert.ok(Number.isFinite(energy)&&energy>=0&&energy<=1);
        // Ignore the transition and measure several seconds of actual poses.
        if(frame>=180){sum+=energy;count++;}
      }
      averages[mode]=sum/count;
    }
  } finally {
    controller.dispose();
  }
  assert.ok(averages.idle<.15,'subtle breathing and posture movement should allow a low capture rate');
  assert.ok(averages.walk>averages.idle+.5,'walking must measurably raise the capture rate');
  assert.ok(averages.run>averages.idle+.5,'running must measurably raise the capture rate');
});

test('minimum, maximum and movement threshold support a true still-image hold',()=>{
 const settings={minFps:0,maxFps:8,threshold:.12};
 for(const energy of [0,.008,.05,.12])assert.equal(adaptiveCaptureRate(6,energy,1,settings),0,'subthreshold micro-movement must hold the image');
 assert.ok(adaptiveCaptureRate(6,.6,1,settings)>3);
 assert.equal(adaptiveCaptureRate(6,1,1,settings),8);
 assert.equal(adaptiveCaptureRate(6,0,1,{...settings,minFps:.5}),.5);
 assert.equal(adaptiveCaptureRate(6,1,1,{...settings,maxFps:24}),24);
 const cadence=new CaptureCadence(0);assert.equal(cadence.tick(0),0);
 for(let f=0;f<240;f++)assert.equal(cadence.tick(1/60),null,'held photo must not refresh on its own');
 cadence.fps=8;assert.ok(cadence.tick(1/60)>4,'new movement wakes capture with elapsed time intact');
 assert.ok(Number.isFinite(cadence.accumulator));
});
