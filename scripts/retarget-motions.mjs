import fs from 'node:fs/promises';
import * as THREE from 'three';
import {readGLB} from './gltf-node.mjs';
import {normalizeCharacter} from '../src/character-rig.js';

const sourcePath = 'assets/source/quaternius/library/Universal Animation Library[Standard]/Unreal-Godot/UAL1_Standard.glb';
const source = await readGLB(sourcePath);
normalizeCharacter(source.scene, {head:'Head', hip:'pelvis', foot:'foot_l', ball:'ball_l'});
const sourceBones = {};
source.scene.traverse(o => {if(o.isBone) sourceBones[o.name]=o;});
const sourceRest = Object.fromEntries(Object.entries(sourceBones).map(([name,b])=>[name,b.getWorldQuaternion(new THREE.Quaternion())]));
const sourceHip = sourceBones.pelvis.getWorldPosition(new THREE.Vector3());
const aliases = {hip:'pelvis',head:'Head',neck:'neck_01',shoulder_l:'clavicle_l',shoulder_r:'clavicle_r',upperleg_l:'thigh_l',upperleg_r:'thigh_r',lowerleg_l:'calf_l',lowerleg_r:'calf_r'};
const names = {idle:'Idle_Loop',walk:'Walk_Loop',run:'Jog_Fwd_Loop',talk:'Idle_Talking_Loop',sitDown:'Sitting_Enter',sit:'Sitting_Idle_Loop',sitTalk:'Sitting_Talking_Loop',standUp:'Sitting_Exit'};
const mixer = new THREE.AnimationMixer(source.scene);
await fs.mkdir('public/motions',{recursive:true});

for (const id of ['eric','carla','claudia']) {
  const target = (await readGLB(`public/models/${id}.glb`)).scene;
  normalizeCharacter(target);
  const bones=[];target.traverse(o=>{if(o.isBone)bones.push(o);});
  const rest = Object.fromEntries(bones.map(b=>[b.name,{local:b.quaternion.clone(), position:b.position.clone(),world:b.getWorldQuaternion(new THREE.Quaternion())}]));
  const hip=target.getObjectByName('hip');
  const hipStart=hip.getWorldPosition(new THREE.Vector3());
  const legLength=(root,thigh,foot)=>root.getObjectByName(thigh).getWorldPosition(new THREE.Vector3()).distanceTo(root.getObjectByName(foot).getWorldPosition(new THREE.Vector3()));
  const ratio=legLength(target,'upperleg_l','foot_l')/legLength(source.scene,'thigh_l','foot_l');
  const clips=[];
  const report={model:id,source:'Quaternius Universal Animation Library Standard 3.0 (CC0)',clips:{}};
  for (const [name,sourceName] of Object.entries(names)) {
    const clip=source.animations.find(a=>a.name===sourceName);
    if(!clip)throw new Error('Missing '+sourceName);
    mixer.stopAllAction();
    const action = mixer.clipAction(clip).setLoop(THREE.LoopOnce,1).reset();
    action.clampWhenFinished = true;
    action.play();
    const count=Math.ceil(clip.duration*30);
    const times=[];
    const rotationValues=Object.fromEntries(bones.map(b=>[b.name,[]]));
    const hipValues=[];
    const hips=[];
    for(let i=0;i<=count;i++) {
      const time=i/count*clip.duration;
      mixer.setTime(time);
      source.scene.updateMatrixWorld(true);
      for(const b of bones){b.quaternion.copy(rest[b.name].local);b.position.copy(rest[b.name].position);}
      target.updateMatrixWorld(true);
      for(const b of bones){
        const sourceName=aliases[b.name]||b.name;
        const sb=sourceBones[sourceName];
        if(sb && b.name!=='root') {
          const world=sb.getWorldQuaternion(new THREE.Quaternion()).multiply(sourceRest[sourceName].clone().invert()).multiply(rest[b.name].world);
          b.quaternion.copy(b.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world));
          if(b===hip){
            const position=sourceBones.pelvis.getWorldPosition(new THREE.Vector3()).sub(sourceHip).multiplyScalar(ratio).add(hipStart);
            b.position.copy(b.parent.worldToLocal(position));
          }
        }
        b.updateMatrixWorld(true);
        rotationValues[b.name].push(...b.quaternion.toArray());
      }
      hipValues.push(...hip.position.toArray());
      hips.push(hip.getWorldPosition(new THREE.Vector3()).toArray());
      times.push(time);
    }
    const tracks=bones.map(b=>new THREE.QuaternionKeyframeTrack(b.name+'.quaternion',times,rotationValues[b.name]));
    tracks.push(new THREE.VectorKeyframeTrack('hip.position',times,hipValues));
    const output=new THREE.AnimationClip(name,clip.duration,tracks).optimize();
    if(!output.validate())throw new Error('Invalid clip '+name);
    clips.push(THREE.AnimationClip.toJSON(output));
    report.clips[name]={source:sourceName,duration:clip.duration,hipStart:hips[0],hipEnd:hips.at(-1)};
  }
  await fs.writeFile(`public/motions/${id}.json`,JSON.stringify({clips,report}));
  console.log(id,JSON.stringify(report.clips));
}
