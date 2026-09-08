import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from 'three';
import {readGLB} from '../scripts/gltf-node.mjs';
import {adaptCharacterRig,normalizeCharacter} from '../src/character-rig.js';
import {MotionController} from '../src/motion-controller.js';

test('Meshy restores the actual inverse-bind pose under its scaled Armature and preserves skin bindings',async()=>{
  const {scene,animations}=await readGLB('public/models/meshy.glb');
  const mesh=scene.getObjectByName('char1'),skeleton=mesh.skeleton;
  const inverses=skeleton.boneInverses.map(matrix=>matrix.toArray());
  const parents=skeleton.bones.map(bone=>bone.parent);
  const mixer=new THREE.AnimationMixer(scene);
  mixer.clipAction(animations.find(clip=>clip.name==='Walking')).play();
  mixer.update(.43);scene.updateMatrixWorld(true);
  const animatedHip=scene.getObjectByName('Hips').matrixWorld.clone();
  assert.ok(animatedHip.elements.some((value,i)=>Math.abs(value-skeleton.boneInverses[0].clone().invert().elements[i])>1e-3));
  mixer.stopAllAction();mixer.uncacheRoot(scene);
  // Even a saved animated node pose is not the reference skeleton.
  scene.getObjectByName('Hips').position.x+=12;
  adaptCharacterRig(scene,{animations});
  skeleton.bones.forEach((bone,index)=>{
    const expected=skeleton.boneInverses[index].clone().invert();
    assert.ok(bone.matrixWorld.elements.every((value,i)=>Math.abs(value-expected.elements[i])<2e-6),`${bone.name} bind transform`);
    assert.equal(bone.parent,parents[index]);
    assert.deepEqual(skeleton.boneInverses[index].toArray(),inverses[index]);
  });
  assert.equal(skeleton.bones.length,24);
  assert.equal(scene.getObjectByName('spine_01').parent.name,'hip');
  assert.equal(scene.getObjectByName('spine_02').parent.name,'spine_01');
  assert.equal(scene.getObjectByName('spine_03').parent.name,'spine_02');
  const p=new THREE.Vector3();
  for(let index=0;index<mesh.geometry.attributes.position.count;index+=173){
    // glTF bindMatrix is identity while the mesh lives below the .01-scale
    // Armature: its inverse bind matrix cancels that scale during skinning.
    mesh.getVertexPosition(index,p).applyMatrix4(mesh.matrixWorld);
    assert.ok(p.distanceTo(new THREE.Vector3().fromBufferAttribute(mesh.geometry.attributes.position,index))<2e-5,'bind skin should reproduce geometry');
  }
  const before=skeleton.bones.map(bone=>bone.matrixWorld.toArray());
  adaptCharacterRig(scene,{animations});
  assert.deepEqual(skeleton.bones.map(bone=>bone.matrixWorld.toArray()),before,'adapter must not re-pose an adapted character');
  for(const clip of animations)for(const track of clip.tracks){
    const binding=THREE.PropertyBinding.parseTrackName(track.name);
    assert.ok(scene.getObjectByName(binding.nodeName),`embedded track ${track.name} must still bind`);
  }
});

test('Meshy normalizes its real skin and supports organic motion without invented fingers or eyes',async()=>{
  const {scene}=await readGLB('public/models/meshy.glb');normalizeCharacter(scene);
  const box=new THREE.Box3().setFromObject(scene);
  assert.ok(Math.abs(box.getSize(new THREE.Vector3()).y-1.82)<1e-6);
  assert.ok(Math.abs(box.min.y)<1e-6);
  const face=scene.getObjectByName('headfront').getWorldPosition(new THREE.Vector3()).sub(scene.getObjectByName('head').getWorldPosition(new THREE.Vector3()));
  assert.ok(face.z>.08&&Math.abs(face.x)<1e-6,'face should point along +Z rather than the splayed left toe');
  const data=JSON.parse(await fs.readFile('public/motions/meshy-organic.json','utf8'));
  const controller=new MotionController(scene,data);
  assert.equal(controller.hands.joints.length,0);
  assert.equal(controller.attention.joints.length,4);
  assert.equal(controller.blinkAction.getClip().tracks.length,0);
  for(const name of ['eye_l','eye_r','eyelid_l','eyelid_r','index_01_l','thumb_01_r'])assert.equal(scene.getObjectByName(name),undefined);
  assert.ok(controller.attention.forward.clone().applyQuaternion(scene.getWorldQuaternion(new THREE.Quaternion())).z>.99);
  const mesh=scene.getObjectByName('char1');
  for(const motion of ['idle','walk','run','sit','idle']){
    controller.setMotion(motion);
    for(let frame=0;frame<180;frame++){
      controller.update(1/60);
      for(const bone of mesh.skeleton.bones){
        assert.ok(bone.matrixWorld.elements.every(Number.isFinite),`${motion}: ${bone.name} finite`);
        assert.ok(Math.abs(bone.quaternion.length()-1)<1e-5,`${motion}: ${bone.name} quaternion normalized`);
      }
      if(frame%30===0)for(let index=0;index<mesh.geometry.attributes.position.count;index+=1009){
        const point=mesh.getVertexPosition(index,new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
        assert.ok(point.toArray().every(Number.isFinite)&&point.length()<10,`${motion}: finite bounded skin`);
      }
    }
  }
  controller.dispose();
});

test('Renderpeople adaptation is a no-op before the existing normalization',async()=>{
  const {scene}=await readGLB('public/models/eric.glb');scene.updateMatrixWorld(true);
  const bones=[];scene.traverse(bone=>{if(bone.isBone)bones.push(bone);});
  const before=bones.map(bone=>({name:bone.name,matrix:bone.matrixWorld.toArray()}));
  adaptCharacterRig(scene);
  assert.deepEqual(bones.map(bone=>({name:bone.name,matrix:bone.matrixWorld.toArray()})),before);
  assert.equal(scene.userData.characterRig,undefined);
});
