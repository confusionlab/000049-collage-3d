import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Group,Quaternion,Vector3} from 'three';
import {readGLB} from '../scripts/gltf-node.mjs';
import {normalizeCharacter} from '../src/character-rig.js';
import {RelaxedHands} from '../src/hand-posture.js';

const point=bone=>bone.getWorldPosition(new Vector3());
for(const id of ['eric','carla','claudia']) {
  test(`${id}: relaxed fingers curl toward the palm without closing a fist or changing wrists`,async()=>{
    const model=(await readGLB(`public/models/${id}.glb`)).scene;
    normalizeCharacter(model);
    const posture=new RelaxedHands(model);
    assert.equal(posture.joints.length,30,'both hands must include three segments of all five fingers');
    const hands=['l','r'].map(side=>model.getObjectByName(`hand_${side}`));
    // Exercise captured wrist orientations: relaxation must follow the hands,
    // not bend in a fixed global direction left over from the bind pose.
    hands[0].rotateX(.4);hands[0].rotateZ(-.3);
    hands[1].rotateY(-.5);hands[1].rotateZ(.25);
    model.updateWorldMatrix(true,true);
    const wrists=hands.map(hand=>[...hand.position.toArray(),...hand.quaternion.toArray()]);
    const originals=posture.joints.map(({bone})=>bone.quaternion.clone());
    const geometry=[];
    for(const side of ['l','r']) {
      const get=name=>model.getObjectByName(`${name}_${side}`);
      const forward=point(get('middle_01')).sub(point(get('hand'))).normalize();
      const across=point(get('index_01')).sub(point(get('pinky_01'))).normalize();
      const palm=forward.cross(across).normalize();
      if(point(get('thumb_01')).sub(point(get('middle_01'))).dot(palm)<0)palm.negate();
      for(const finger of ['index','middle','ring','pinky']) {
        const base=get(`${finger}_01`),tip=get(`${finger}_end`);
        geometry.push({base,tip,before:point(tip),length:point(tip).distanceTo(point(base)),palm:palm.clone()});
      }
    }
    posture.apply(1);
    hands.forEach((hand,index)=>assert.deepEqual([...hand.position.toArray(),...hand.quaternion.toArray()],wrists[index],
      'captured wrist position and rotation must remain exact'));
    for(const {base,tip,before,length,palm} of geometry) {
      const after=point(tip);
      assert.ok(after.clone().sub(before).dot(palm)>.004,'fingertip must visibly curl toward its own palm');
      assert.ok(after.distanceTo(point(base))>length*.82,'fingers must remain open rather than forming a fist');
      assert.ok(after.distanceTo(before)<.08,'the relaxed change must stay gentle at human scale');
    }
    posture.joints.forEach(({bone},index)=>{
      assert.ok(bone.quaternion.toArray().every(Number.isFinite));
      assert.ok(Math.abs(bone.quaternion.length()-1)<1e-12,'finger rotations must remain normalized');
      const angle=bone.quaternion.angleTo(originals[index].clone().normalize());
      assert.ok(angle>.03&&angle<.55,'each finger joint should bend gently, including the thumb');
    });
    const relaxed=posture.joints.map(({bone})=>bone.quaternion.toArray());
    for(let frame=0;frame<120;frame++)posture.apply(1);
    posture.joints.forEach(({bone},index)=>assert.deepEqual(bone.quaternion.toArray(),relaxed[index],
      'paused rendering must not accumulate finger curl'));
    for(let frame=0;frame<120;frame++){posture.restore();posture.apply(1);}
    posture.joints.forEach(({bone},index)=>assert.deepEqual(bone.quaternion.toArray(),relaxed[index],
      'restore/apply animation cycles must remain stable'));
    posture.apply(.5);
    posture.joints.forEach(({bone},index)=>{
      const partial=bone.quaternion.angleTo(originals[index].clone().normalize());
      const full=new Quaternion().fromArray(relaxed[index]).angleTo(originals[index].clone().normalize());
      assert.ok(partial>0&&partial<full,'the additive weight must ease the relaxed posture');
    });
    posture.apply(0);
    posture.joints.forEach(({bone},index)=>assert.deepEqual(bone.quaternion.toArray(),originals[index].toArray(),
      'zero weight must recover the original captured finger rotations exactly'));
  });
}

test('missing finger chains leave the model untouched',()=>{
  const model=new Group();model.rotation.y=.5;
  const original=model.quaternion.toArray();
  const posture=new RelaxedHands(model);
  posture.apply();posture.reset();
  assert.equal(posture.joints.length,0);
  assert.deepEqual(model.quaternion.toArray(),original);
});
