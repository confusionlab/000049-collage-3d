import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from 'three';
import {readGLB} from '../scripts/gltf-node.mjs';
import {normalizeCharacter} from '../src/character-rig.js';
import {ProceduralAttention} from '../src/procedural-attention.js';
import {MotionController} from '../src/motion-controller.js';
import {flatAttentionPosition} from '../src/flat-attention.js';

async function model(id='eric') {
  const root=(await readGLB(`public/models/${id}.glb`)).scene;
  normalizeCharacter(root);return root;
}
function targetPosition(attention,{side=1.5,front=4,up=.3}={}) {
  const heading=attention.model.getWorldQuaternion(new THREE.Quaternion());
  return attention.head.getWorldPosition(new THREE.Vector3())
    .addScaledVector(attention.forward.clone().applyQuaternion(heading),front)
    .addScaledVector(attention.right.clone().applyQuaternion(heading),side)
    .addScaledVector(attention.up.clone().applyQuaternion(heading),up);
}
const state=attention=>[attention.elapsed,attention.remaining,attention.phase,attention.targetId,
  attention.headYaw,attention.headPitch,attention.eyeYaw,attention.eyePitch,attention.torsoYaw,attention.torsoPitch,attention.targetEngagement];

for(const id of ['eric','carla','claudia']) {
  test(`${id}: eyes lead a smooth glance while hips, legs, wrists, and actor transforms stay untouched`,async()=>{
    const root=await model(id),actor=new THREE.Group();actor.rotation.y=.8;actor.position.set(2,0,1);actor.add(root);
    actor.updateMatrixWorld(true);
    const attention=new ProceduralAttention(root,{seed:23});attention.strength=1;
    assert.equal(attention.joints.length,6);
    const protectedNames=['hip','upperleg_l','lowerleg_l','foot_l','upperleg_r','lowerleg_r','foot_r','hand_l','hand_r'];
    const protectedBones=protectedNames.map(name=>root.getObjectByName(name));
    const before=protectedBones.map(bone=>({position:bone.position.toArray(),rotation:bone.quaternion.toArray(),world:bone.matrixWorld.toArray()}));
    const actorMatrix=actor.matrix.toArray(),rootMatrix=root.matrix.toArray();
    attention.setTargets([{id:'moving-person',position:targetPosition(attention),importance:1,motion:.8,visible:true}]);
    let firstGlance=false,previousHead=0;
    for(let frame=0;frame<180;frame++) {
      attention.update(1/60);
      if(attention.phase==='glance'&&!firstGlance) {
        firstGlance=true;
        assert.ok(Math.abs(attention.eyeYaw)>Math.abs(attention.headYaw),'eyes must begin orienting before the slower head response');
      }
      assert.ok(Math.abs(attention.headYaw-previousHead)<.06,'head motion must remain smooth at every frame');
      previousHead=attention.headYaw;
      for(const {bone} of attention.joints) {
        assert.ok(bone.quaternion.toArray().every(Number.isFinite));
        assert.ok(Math.abs(bone.quaternion.length()-1)<1e-12);
      }
    }
    assert.ok(firstGlance,'an eligible target must trigger a glance');
    protectedBones.forEach((bone,index)=>{
      assert.deepEqual(bone.position.toArray(),before[index].position);
      assert.deepEqual(bone.quaternion.toArray(),before[index].rotation,'captured wrist and lower-body rotations must remain exact');
      if(!bone.name.startsWith('hand'))assert.deepEqual(bone.matrixWorld.toArray(),before[index].world,'attention cannot move the planted lower body');
    });
    assert.deepEqual(actor.matrix.toArray(),actorMatrix);assert.deepEqual(root.matrix.toArray(),rootMatrix);
    const paused=state(attention),pose=attention.joints.map(({bone})=>bone.quaternion.toArray());
    for(let frame=0;frame<60;frame++)attention.update(0);
    assert.deepEqual(state(attention),paused,'pause must freeze the attention schedule and smoothing');
    attention.joints.forEach(({bone},index)=>assert.deepEqual(bone.quaternion.toArray(),pose[index],'paused pose cannot accumulate offsets'));
  });
}

test('attention filters visibility and distance while retaining rear interests and target dwell',async()=>{
  const attention=new ProceduralAttention(await model(),{seed:23});
  const visible={id:'person',position:targetPosition(attention),importance:.5,motion:.5,visible:true};
  attention.setTargets([visible,
    {id:'hidden',position:targetPosition(attention),importance:1,motion:1,visible:false},
    {id:'behind',position:targetPosition(attention,{front:-3}),importance:0,motion:0,visible:true},
    {id:'far',position:targetPosition(attention,{front:30}),importance:1,motion:1,visible:true}]);
  assert.deepEqual(attention.candidates().map(target=>target.id),['person','behind']);
  for(let frame=0;frame<120&&attention.targetId===null;frame++)attention.update(1/60);
  assert.equal(attention.targetId,'person');
  const originalDesired=attention.desiredYaw;
  const moved={...visible,position:targetPosition(attention,{side:2.5})};
  attention.setTargets([moved,{id:'competitor',position:targetPosition(attention,{side:-2}),importance:1,motion:1,visible:true}]);
  for(let frame=0;frame<30;frame++){attention.update(1/60);assert.equal(attention.targetId,'person','a new target cannot interrupt the current dwell');}
  assert.ok(attention.desiredYaw>originalDesired,'a selected moving target must update the requested look direction');
  const before=attention.headYaw;
  attention.clearTargets();attention.update(1/60);
  assert.equal(attention.targetId,null);assert.equal(attention.phase,'forward');
  assert.ok(Math.abs(attention.headYaw-before)<.06,'losing a target must ease back rather than snap forward');
});

test('seeded fallback glances are reproducible and alternate irregular holds with forward returns',async()=>{
  const root=await model();
  const a=new ProceduralAttention(root,{seed:53}),b=new ProceduralAttention(root.clone(true),{seed:53});
  a.frequency=b.frequency=.85;
  const durations=[];let previous=a.phase,returns=0;
  for(let frame=0;frame<1800;frame++) {
    a.update(1/60);b.update(1/60);
    assert.deepEqual(state(a),state(b),'a seed must reproduce the same attention schedule');
    if(a.phase!==previous) {
      if(a.phase==='glance')durations.push(a.remaining);
      else returns++;
      previous=a.phase;
    }
  }
  assert.ok(durations.length>=4&&returns>=3);
  assert.ok(new Set(durations.map(value=>value.toFixed(2))).size>=4,'holds must not repeat a fixed animation period');
});

test('strong moving targets receive a prompt glance after a brief forward refractory',async()=>{
  const attention=new ProceduralAttention(await model(),{seed:23});attention.frequency=0;
  attention.setTargets([{id:'passing-person',position:targetPosition(attention),importance:.3,motion:1,visible:true}]);
  for(let frame=0;frame<20;frame++)attention.update(1/60);
  assert.equal(attention.targetId,null,'a new target must not cause an immediate snap out of forward posture');
  for(let frame=0;frame<12;frame++)attention.update(1/60);
  assert.equal(attention.targetId,'passing-person','salient movement must not wait through a long random forward interval');
});

test('target correction accounts for an authored head turn instead of adding more turn in the wrong direction',async()=>{
  const root=await model(),attention=new ProceduralAttention(root,{seed:23});attention.strength=1;
  const headJoint=attention.joints.find(joint=>joint.bone===attention.head);
  attention.head.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(headJoint.yawAxis,.65));
  root.updateWorldMatrix(true,true);
  const target=targetPosition(attention,{side:.8,front:4,up:0});
  const angle=()=>{
    const facing=attention.headForward.clone().applyQuaternion(attention.head.getWorldQuaternion(new THREE.Quaternion()));
    return facing.angleTo(target.clone().sub(attention.head.getWorldPosition(new THREE.Vector3())).normalize());
  };
  const before=angle();
  attention.setTargets([{id:'person',position:target,importance:1,motion:1,visible:true}]);
  for(let frame=0;frame<90;frame++)attention.update(1/60);
  assert.ok(attention.desiredYaw<0,'attention must correct back toward a target the capture already looked past');
  assert.ok(angle()<before*.5,'actual head-facing error should substantially decrease');
});

test('walking controller uses procedural gaze and disables it for rest inspection',async()=>{
  const root=await model();
  const data=JSON.parse(await fs.readFile('public/motions/eric-organic.json','utf8'));
  const controller=new MotionController(root,data);
  try {
    controller.setMotion('walk');controller.weights.gaze=1;
    const target=targetPosition(controller.attention,{side:3});
    controller.attention.setTargets([{id:'person',position:target,importance:1,motion:1,visible:true}]);
    for(let frame=0;frame<120;frame++)controller.update(1/60);
    assert.equal(controller.actions.gaze.getEffectiveWeight(),0,'the old looping gaze clip must not double the procedural layer');
    assert.ok(Math.abs(controller.attention.headYaw)>.15,'walking must permit meaningful attention to a nearby target');
    const targetAngle=()=>controller.attention.headForward.clone()
      .applyQuaternion(controller.bones.head.getWorldQuaternion(new THREE.Quaternion()))
      .angleTo(target.clone().sub(controller.bones.head.getWorldPosition(new THREE.Vector3())).normalize());
    const attended=targetAngle();
    controller.attention.restore();root.updateWorldMatrix(true,true);
    const authored=targetAngle();
    assert.ok(attended<authored*.8,'procedural attention must turn the actual walking head toward the target');
    controller.attention.apply(.8);
    const time=controller.attention.elapsed;
    controller.restPose=true;controller.update(0);
    for(const [name,rotation] of Object.entries(controller.rest)) {
      assert.ok(controller.bones[name].quaternion.clone().normalize().angleTo(rotation.clone().normalize())<1e-6,
        'rest inspection must remove attention offsets');
    }
    controller.update(1/60);assert.equal(controller.attention.elapsed,time,'rest inspection cannot advance attention');
  } finally {controller.dispose();}
});

for(const id of ['eric','carla','claudia']) {
  test(`${id}: default gaze visibly aligns walking head and eyes with oblique points of interest`,async()=>{
    const root=await model(id),actor=new THREE.Group();actor.rotation.y=.65;actor.add(root);actor.updateMatrixWorld(true);
    const data=JSON.parse(await fs.readFile(`public/motions/${id}-organic.json`,'utf8'));
    const controller=new MotionController(root,data),attention=controller.attention;
    const heading=root.getWorldQuaternion(new THREE.Quaternion());
    const forward=attention.forward.clone().applyQuaternion(heading);
    const target=targetPosition(attention,{side:8,front:7,up:2.5});
    const eye=attention.joints.find(joint=>joint.bone.name==='eye_l');
    let headError=0,eyeError=0,count=0;
    try {
      assert.equal(controller.weights.gaze,.7,'test must exercise the actual default gaze strength');
      controller.setMotion('walk');
      attention.setTargets([{id:'landmark',position:target,importance:.8,motion:0,visible:true}]);
      for(let frame=0;frame<125;frame++) {
        actor.position.addScaledVector(forward,.94/60);actor.updateMatrixWorld(true);
        controller.update(1/60);
        if(frame>=75&&frame<120) {
          assert.equal(attention.targetId,'landmark');
          const direction=target.clone().sub(attention.head.getWorldPosition(new THREE.Vector3())).normalize();
          const headFacing=attention.headForward.clone().applyQuaternion(attention.head.getWorldQuaternion(new THREE.Quaternion()));
          const eyeFacing=eye.pitchAxis.clone().cross(eye.yawAxis).applyQuaternion(eye.bone.getWorldQuaternion(new THREE.Quaternion()));
          headError+=THREE.MathUtils.radToDeg(headFacing.angleTo(direction));
          eyeError+=THREE.MathUtils.radToDeg(eyeFacing.angleTo(direction));count++;
        }
      }
      assert.ok(headError/count<11,`head must visibly approach the oblique POI; mean error ${headError/count} degrees`);
      assert.ok(eyeError/count<8,`eyes must finish alignment; mean error ${eyeError/count} degrees`);
    } finally {controller.dispose();}
  });
}

test('walking gaze projects toward the visible flat-collage marker while preserving the lower body',async()=>{
  const root=await model(),actor=new THREE.Group();actor.rotation.y=.5;actor.add(root);actor.updateMatrixWorld(true);
  const data=JSON.parse(await fs.readFile('public/motions/eric-organic.json','utf8'));
  const controller=new MotionController(root,data),attention=controller.attention;
  const width=1000,height=700,camera=new THREE.PerspectiveCamera(38,width/height,.05,70);
  const marker=new THREE.Vector3(1,0,-1.5),travel=new THREE.Vector3(Math.sin(.5),0,Math.cos(.5));
  const lower=['hip','upperleg_l','lowerleg_l','foot_l','upperleg_r','lowerleg_r','foot_r'].map(name=>controller.bones[name]);
  const project=point=>{const ndc=point.project(camera);return new THREE.Vector2(ndc.x*width/2,ndc.y*height/2);};
  const projectedError=(name,target)=>{
    const joint=attention.joints.find(joint=>joint.bone.name===name);
    const origin=joint.bone.getWorldPosition(new THREE.Vector3());
    const facing=joint.pitchAxis.clone().cross(joint.yawAxis).applyQuaternion(joint.bone.getWorldQuaternion(new THREE.Quaternion()));
    const visibleDirection=project(origin.clone().addScaledVector(facing,.5)).sub(project(origin.clone())).normalize();
    const markerDirection=project(target.clone()).sub(project(origin.clone())).normalize();
    return THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(visibleDirection.dot(markerDirection),-1,1)));
  };
  let headError=0,eyeError=0,authoredError=0,count=0;
  try {
    controller.setMotion('walk');
    for(let frame=0;frame<125;frame++) {
      actor.position.addScaledVector(travel,.4/60);actor.updateMatrixWorld(true);
      camera.position.copy(actor.position).add(new THREE.Vector3(.35,1.55,5.6));
      camera.lookAt(actor.position.clone().add(new THREE.Vector3(0,.94,0)));camera.updateMatrixWorld(true);
      attention.restore();root.updateWorldMatrix(true,true);
      const target=flatAttentionPosition(marker,actor.position,attention.head.getWorldPosition(new THREE.Vector3()),camera,width,height);
      attention.setTargets([{id:'sheet-marker',position:target,importance:.8,motion:0,visible:true}]);
      controller.update(1/60);
      if(frame>=75&&frame<120) {
        assert.equal(attention.targetId,'sheet-marker');
        headError+=projectedError('head',target);eyeError+=projectedError('eye_l',target);
        const posed=lower.map(bone=>bone.matrixWorld.toArray());
        attention.restore();root.updateWorldMatrix(true,true);
        authoredError+=projectedError('head',target);
        lower.forEach((bone,index)=>assert.deepEqual(bone.matrixWorld.toArray(),posed[index],
          'attention cannot move hips, legs, or feet while fixing the projected look direction'));
        attention.apply(1);count++;
      }
    }
    assert.ok(headError/count<12,'the projected head direction must visibly point toward the sheet marker');
    assert.ok(eyeError/count<9,'the projected eyes must align with the sheet marker');
    assert.ok(headError<authoredError*.25,'attention must substantially improve visible direction over the authored walking capture');
  } finally {controller.dispose();}
});

for(const id of ['eric','carla','claudia'])for(const degrees of [120,160,180]) {
  test(`${id}: a ${degrees}-degree rear interest recruits a comfortable shoulder glance during walking`,async()=>{
    const root=await model(id),actor=new THREE.Group();actor.rotation.y=.5;actor.add(root);actor.updateMatrixWorld(true);
    const data=JSON.parse(await fs.readFile(`public/motions/${id}-organic.json`,'utf8'));
    const controller=new MotionController(root,data),attention=controller.attention;
    const heading=root.getWorldQuaternion(new THREE.Quaternion());
    const forward=attention.forward.clone().applyQuaternion(heading),right=attention.right.clone().applyQuaternion(heading);
    const angle=THREE.MathUtils.degToRad(degrees);
    const target=attention.head.getWorldPosition(new THREE.Vector3()).addScaledVector(forward,Math.cos(angle)*4).addScaledVector(right,Math.sin(angle)*4);
    const lower=['hip','upperleg_l','lowerleg_l','foot_l','upperleg_r','lowerleg_r','foot_r'].map(name=>controller.bones[name]);
    const eye=attention.joints.find(joint=>joint.bone.name==='eye_l');
    let samples=0,eyeError=0,maxTorso=0,maxNeck=0;
    try {
      controller.setMotion('walk');
      attention.setTargets([{id:'rear-interest',position:target,importance:.8,motion:0,visible:true}]);
      let previous=[attention.headYaw,attention.torsoYaw,attention.eyeYaw];
      for(let frame=0;frame<125;frame++) {
        actor.position.addScaledVector(forward,.4/60);actor.updateMatrixWorld(true);
        controller.update(1/60);
        const current=[attention.headYaw,attention.torsoYaw,attention.eyeYaw];
        for(let index=0;index<3;index++)assert.ok(Math.abs(current[index]-previous[index])<=THREE.MathUtils.degToRad([120,70,350][index])/60+1e-10,
          'head, torso, and eye rotation must respect their angular-speed limits');
        previous=current;
        if(frame>=90) {
          assert.equal(attention.targetId,'rear-interest');
          assert.equal(controller.weights.gaze,.7,'rear alignment must work at the actual default gaze strength');
          const headFacing=attention.headForward.clone().applyQuaternion(attention.head.getWorldQuaternion(new THREE.Quaternion()));
          const chestFacing=attention.chestForward.clone().applyQuaternion(attention.chest.getWorldQuaternion(new THREE.Quaternion()));
          const headYaw=Math.atan2(headFacing.dot(right),headFacing.dot(forward));
          const chestYaw=Math.atan2(chestFacing.dot(right),chestFacing.dot(forward));
          maxTorso=Math.max(maxTorso,Math.abs(chestYaw));maxNeck=Math.max(maxNeck,Math.abs(headYaw-chestYaw));
          const eyeFacing=eye.forwardAxis.clone().applyQuaternion(eye.bone.getWorldQuaternion(new THREE.Quaternion()));
          eyeError+=THREE.MathUtils.radToDeg(eyeFacing.angleTo(target.clone().sub(eye.bone.getWorldPosition(new THREE.Vector3())).normalize()));samples++;
          const protectedPose=lower.map(bone=>bone.matrixWorld.toArray());
          const actorPose=actor.matrix.toArray();
          attention.restore();root.updateWorldMatrix(true,true);
          lower.forEach((bone,index)=>assert.deepEqual(bone.matrixWorld.toArray(),protectedPose[index],
            'shoulder glances must not turn the actor, hips, or legs away from the walking path'));
          assert.deepEqual(actor.matrix.toArray(),actorPose);
          attention.apply(1);
        }
      }
      assert.ok(maxTorso>THREE.MathUtils.degToRad(40)&&maxTorso<THREE.MathUtils.degToRad(56),
        'default torso follow must recruit the shoulder within its comfortable limit');
      assert.ok(maxNeck<THREE.MathUtils.degToRad(82),'head and neck must not twist past the shared anatomical limit');
      assert.ok(eyeError/samples<(degrees===120?12:degrees===160?17:38),
        `rear eye-facing error ${eyeError/samples} degrees should match the reachable range`);
      if(degrees===180)assert.ok(eyeError/samples>10,'directly behind should remain peripheral instead of forcing a 180-degree neck turn');
    } finally {controller.dispose();}
  });
}

test('rear-midline jitter keeps one shoulder as the actor turns, with stable pause and rest',async()=>{
  const root=await model(),actor=new THREE.Group();actor.rotation.y=.5;actor.add(root);actor.updateMatrixWorld(true);
  const data=JSON.parse(await fs.readFile('public/motions/eric-organic.json','utf8'));
  const controller=new MotionController(root,data),attention=controller.attention;
  const initial=root.getWorldQuaternion(new THREE.Quaternion());
  const forward=attention.forward.clone().applyQuaternion(initial),right=attention.right.clone().applyQuaternion(initial);
  const center=attention.head.getWorldPosition(new THREE.Vector3());
  let selectedSide=null;
  try {
    controller.setMotion('walk');
    for(let frame=0;frame<110;frame++) {
      actor.rotation.y=.5+Math.sin(frame*.075)*.1;actor.updateMatrixWorld(true);
      const bearing=Math.PI+Math.sin(frame*.35)*.06;
      const target=center.clone().addScaledVector(forward,Math.cos(bearing)*4).addScaledVector(right,Math.sin(bearing)*4);
      attention.setTargets([{id:'jittering-rear-interest',position:target,importance:.8,motion:0,visible:true}]);
      controller.update(1/60);
      if(attention.targetId) {
        selectedSide??=attention.shoulderSide;
        assert.equal(attention.shoulderSide,selectedSide,'crossing +/-180 degrees must not flip the chosen shoulder');
        assert.equal(Math.sign(attention.rearHeadGoal),selectedSide);
      }
    }
    assert.notEqual(selectedSide,null);
    const paused=state(attention),shoulder=attention.shoulderSide;
    for(let frame=0;frame<60;frame++)controller.update(0);
    assert.deepEqual(state(attention),paused);assert.equal(attention.shoulderSide,shoulder);
    controller.restPose=true;controller.update(0);
    for(const [name,rotation] of Object.entries(controller.rest))assert.ok(controller.bones[name].quaternion.clone().normalize().angleTo(rotation.clone().normalize())<1e-6);
    controller.update(1/60);assert.deepEqual(state(attention),paused,'rest inspection must disable rear attention without advancing it');
  } finally {controller.dispose();}
});

test('zero torso follow leaves captured chest motion untouched during a rear glance',async()=>{
  const root=await model(),attention=new ProceduralAttention(root,{seed:23});attention.torsoFollow=0;
  const chest=root.getObjectByName('spine_03'),before=chest.getWorldQuaternion(new THREE.Quaternion());
  attention.setTargets([{id:'rear',position:targetPosition(attention,{side:-2,front:-4,up:0}),importance:.8,motion:0,visible:true}]);
  for(let frame=0;frame<125;frame++)attention.update(1/60);
  assert.equal(attention.torsoYaw,0);assert.equal(attention.torsoPitch,0);
  assert.ok(chest.getWorldQuaternion(new THREE.Quaternion()).normalize().angleTo(before.normalize())<1e-7);
  assert.ok(attention.headYaw<-.5,'the other shoulder remains available without a forced torso turn');
  assert.ok(Math.abs(attention.headYaw)<THREE.MathUtils.degToRad(81),'without torso follow, a rear point must remain outside full reach');
});
