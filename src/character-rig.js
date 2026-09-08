import * as THREE from 'three';

const meshyNames = {
  Hips:'hip', Spine02:'spine_01', Spine01:'spine_02', Spine:'spine_03', Head:'head',
  LeftUpLeg:'upperleg_l', LeftLeg:'lowerleg_l', LeftFoot:'foot_l', LeftToeBase:'ball_l',
  RightUpLeg:'upperleg_r', RightLeg:'lowerleg_r', RightFoot:'foot_r', RightToeBase:'ball_r',
  LeftShoulder:'shoulder_l', LeftArm:'upperarm_l', LeftForeArm:'lowerarm_l', LeftHand:'hand_l',
  RightShoulder:'shoulder_r', RightArm:'upperarm_r', RightForeArm:'lowerarm_r', RightHand:'hand_r',
};

// Meshy exports may open on an animation frame. Recover skin bind transforms
// before measuring or retargeting the character, retaining its actual hierarchy.
// Skeleton.pose() alone cannot do this here: its root ignores the non-bone
// Armature parent, whose centimetre-to-metre scale must be inverted as well.
export function adaptCharacterRig(model, {animations=[]}={}) {
  const isMeshy = model.userData.characterRig === 'meshy' ||
    ['Hips','Spine02','Spine01','Spine','headfront'].every(name=>model.getObjectByName(name)?.isBone);
  if (!isMeshy) return model;
  if (model.userData.characterRig !== 'meshy') {
    model.updateWorldMatrix(true,true);
    const bindWorld = new Map();
    model.traverse(object=>{
      if (!object.isSkinnedMesh) return;
      object.skeleton.bones.forEach((bone,index)=>{
        if (!bindWorld.has(bone)) bindWorld.set(bone,object.skeleton.boneInverses[index].clone().invert());
      });
    });
    model.traverse(bone=>{
      if (!bindWorld.has(bone)) return;
      const parentWorld=bindWorld.get(bone.parent)||bone.parent.matrixWorld;
      const local=parentWorld.clone().invert().multiply(bindWorld.get(bone));
      local.decompose(bone.position,bone.quaternion,bone.scale);
      bone.quaternion.normalize();
      if (meshyNames[bone.name]) {
        bone.userData.originalName=bone.name;
        bone.name=meshyNames[bone.name];
      }
    });
    model.userData.characterRig='meshy';
    model.updateWorldMatrix(true,true);
    // A previous animated bounding box must not survive the restored skin pose.
    model.traverse(object=>{if(object.isSkinnedMesh){object.boundingBox=null;object.boundingSphere=null;}});
  }
  // Optional source clips remain usable after canonicalization, even when this
  // adapter was already called by normalizeCharacter. Do not fabricate joints.
  for (const clip of animations) for (const track of clip.tracks) {
    const dot=track.name.lastIndexOf('.');
    const original=track.name.slice(0,dot);
    if (meshyNames[original]) track.name=meshyNames[original]+track.name.slice(dot);
  }
  return model;
}

export function normalizeCharacter(model, names = {head:'head', hip:'hip', foot:'foot_l', ball:'ball_l'}) {
  adaptCharacterRig(model);
  model.updateMatrixWorld(true);
  const up = model.getObjectByName(names.head).getWorldPosition(new THREE.Vector3()).sub(model.getObjectByName(names.hip).getWorldPosition(new THREE.Vector3())).normalize();
  model.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(0,1,0)));
  model.updateMatrixWorld(true);
  const face = model.userData.characterRig==='meshy' && model.getObjectByName('headfront');
  const forward = face
    ? face.getWorldPosition(new THREE.Vector3()).sub(model.getObjectByName(names.head).getWorldPosition(new THREE.Vector3()))
    : model.getObjectByName(names.ball).getWorldPosition(new THREE.Vector3()).sub(model.getObjectByName(names.foot).getWorldPosition(new THREE.Vector3()));
  model.rotateOnWorldAxis(new THREE.Vector3(0,1,0), -Math.atan2(forward.x, forward.z));
  model.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
  model.scale.multiplyScalar(1.82 / size.y);
  model.updateMatrixWorld(true);
  model.position.y -= new THREE.Box3().setFromObject(model).min.y;
  model.updateMatrixWorld(true);
}
