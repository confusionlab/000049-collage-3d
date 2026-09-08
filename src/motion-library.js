import * as THREE from 'three';

export async function loadLibraryMotion(entry,{signal}={}) {
 const response=await fetch(entry.previewUrl,{signal});if(!response.ok)throw Error('Motion metadata unavailable');
 const meta=await response.json();if(meta.format!=='motion-library-v1')throw Error('Unsupported motion format');
 const url=new URL(meta.data,new URL(entry.previewUrl,location.origin));
 const data=await fetch(url,{signal});if(!data.ok)throw Error('Motion samples unavailable');
 const values=new Float32Array(await data.arrayBuffer());
 if(values.length!==meta.frameCount*meta.bones.length*7)throw Error('Incomplete motion data');
 return {...meta,values,entry};
}

export function sampleMotion(motion,time,{inPlace=false}={}) {
 const frame=THREE.MathUtils.clamp(time*motion.fps,0,motion.frameCount-1),a=Math.floor(frame),b=Math.min(a+1,motion.frameCount-1),t=frame-a;
 const stride=motion.bones.length*7,pose=motion.bones.map((bone,i)=>{
  const pa=a*stride+i*7,pb=b*stride+i*7;
  return {position:new THREE.Vector3().fromArray(motion.values,pa).lerp(new THREE.Vector3().fromArray(motion.values,pb),t),quaternion:new THREE.Quaternion().fromArray(motion.values,pa+3).slerp(new THREE.Quaternion().fromArray(motion.values,pb+3),t)};
 });
 if(inPlace){const {x,z}=pose[0].position;for(const bone of pose){bone.position.x-=x;bone.position.z-=z;}}
 return pose;
}

export function blendPoses(a,b,weight) {
 return a.map((p,i)=>({position:p.position.clone().lerp(b[i].position,weight),quaternion:p.quaternion.clone().slerp(b[i].quaternion,weight)}));
}

// Capture once on the normalized target in its bind pose, before applying animation.
export function createMotionRetargeter(model,motion) {
 model.updateMatrixWorld(true);
 const target=[];model.traverse(b=>{if(b.isBone)target.push(b);});
 const rest=new Map(target.map(b=>[b,{position:b.position.clone(),rotation:b.quaternion.clone(),world:b.getWorldQuaternion(new THREE.Quaternion())}]));
 const mapping=new Map(motion.bones.map((b,i)=>[b.name,i]));
 const hip=model.getObjectByName('hip'),hipStart=hip.getWorldPosition(new THREE.Vector3());
 const leg=model.getObjectByName('upperleg_l').getWorldPosition(new THREE.Vector3()).distanceTo(model.getObjectByName('foot_l').getWorldPosition(new THREE.Vector3()));
 const sourceLeg=new THREE.Vector3().fromArray(motion.bones[14].position).distanceTo(new THREE.Vector3().fromArray(motion.bones[16].position));
 const ratio=leg/sourceLeg;
 const inverseBind=motion.bones.map(b=>new THREE.Quaternion().fromArray(b.quaternion).invert());
 function apply(pose) {
  for(const b of target){b.position.copy(rest.get(b).position);b.quaternion.copy(rest.get(b).rotation);}
  model.updateMatrixWorld(true);
  for(const b of target){
   const i=mapping.get(b.name);
   if(i!==undefined){
    const world=pose[i].quaternion.clone().multiply(inverseBind[i]).multiply(rest.get(b).world);
    b.quaternion.copy(b.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world));
    if(b===hip){const delta=pose[0].position.clone().sub(new THREE.Vector3().fromArray(motion.bones[0].position)).multiplyScalar(ratio).add(hipStart);b.position.copy(b.parent.worldToLocal(delta));}
   }
   b.updateMatrixWorld(true);
  }
 }
 return {apply,target,rest,ratio};
}

// Portable Three.js AnimationClip for the project's existing normalized Renderpeople rigs.
export function retargetMotionClip(model,motion,{start=0,end=motion.duration,inPlace=true,fps=30,yaw=0,rootMotion}={}) {
 if(!Number.isFinite(start)||!Number.isFinite(end)||!Number.isFinite(fps)||!Number.isFinite(yaw)||fps<=0)throw Error('Invalid clip timing');
 if(rootMotion!==undefined&&!['anchored','linear'].includes(rootMotion))throw Error('Invalid root motion mode');
 start=THREE.MathUtils.clamp(start,0,Math.max(0,motion.duration-.001));end=THREE.MathUtils.clamp(end,start+.001,motion.duration);
 const retarget=createMotionRetargeter(model,motion),count=Math.max(2,Math.ceil((end-start)*fps)+1),times=[];
 const rotations=retarget.target.map(()=>[]),positions=[];
 const heading=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),yaw);
 const bindRoot=new THREE.Vector3().fromArray(motion.bones[0].position);
 const startRoot=rootMotion?sampleMotion(motion,start)[0].position:null;
 const endRoot=rootMotion==='linear'?sampleMotion(motion,end)[0].position:startRoot;
 for(let f=0;f<count;f++){
  const t=f/(count-1)*(end-start);times.push(t);
  const pose=sampleMotion(motion,start+t,{inPlace:rootMotion?false:inPlace});
  if(rootMotion){
   // Remove only placement or overall path travel. Pelvis sway and weight
   // transfer within the take are part of the captured performance.
   const offset=startRoot.clone().lerp(endRoot,rootMotion==='linear'?t/(end-start):0).sub(bindRoot);
   offset.y=0;
   for(const bone of pose)bone.position.sub(offset);
  }
  if(yaw)for(const bone of pose){
   // Rotating around the source bind hip keeps an anchored start in place.
   if(rootMotion)bone.position.sub(bindRoot).applyQuaternion(heading).add(bindRoot);
   else bone.position.applyQuaternion(heading);
   bone.quaternion.premultiply(heading);
  }
  retarget.apply(pose);
  retarget.target.forEach((b,i)=>rotations[i].push(...b.quaternion.toArray()));positions.push(...model.getObjectByName('hip').position.toArray());
 }
 for(const b of retarget.target){b.position.copy(retarget.rest.get(b).position);b.quaternion.copy(retarget.rest.get(b).rotation);}model.updateMatrixWorld(true);
 const tracks=retarget.target.map((b,i)=>new THREE.QuaternionKeyframeTrack(b.name+'.quaternion',times,rotations[i]));
 tracks.push(new THREE.VectorKeyframeTrack('hip.position',times,positions));
 return new THREE.AnimationClip(motion.id,end-start,tracks).optimize();
}
