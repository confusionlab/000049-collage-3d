import {MathUtils,Quaternion,Vector3} from 'three';

const curlDegrees={index:[10,16,8],middle:[13,20,10],ring:[17,24,12],pinky:[20,26,13],thumb:[8,10,7]};
const position=bone=>bone.getWorldPosition(new Vector3());

// A quiet default for body-only captures whose finger tracks remain in bind pose.
// Restore before the mixer evaluates, then apply after body animation and IK.
export class RelaxedHands {
  constructor(model) {
    this.model=model;
    this.joints=[];
    this.saved=[];
    model.updateWorldMatrix(true,true);
    for(const side of ['l','r']) {
      const hand=model.getObjectByName(`hand_${side}`);
      const index=model.getObjectByName(`index_01_${side}`);
      const middle=model.getObjectByName(`middle_01_${side}`);
      const pinky=model.getObjectByName(`pinky_01_${side}`);
      const thumb=model.getObjectByName(`thumb_01_${side}`);
      if(!hand||!index||!middle||!pinky||!thumb)continue;
      const forward=position(middle).sub(position(hand)).normalize();
      const across=position(index).sub(position(pinky)).normalize();
      const palm=new Vector3().crossVectors(forward,across);
      if(palm.lengthSq()<1e-10)continue;
      palm.normalize();
      // The thumb emerges on the palmar side of the metacarpal plane. This
      // resolves mirrored rigs without assuming any particular local XYZ axis.
      const thumbSide=position(thumb).sub(position(middle)).dot(palm);
      if(Math.abs(thumbSide)<1e-8)continue;
      if(thumbSide<0)palm.negate();
      for(const [finger,angles] of Object.entries(curlDegrees)) {
        for(let segment=1;segment<=3;segment++) {
          const bone=model.getObjectByName(`${finger}_0${segment}_${side}`);
          const child=model.getObjectByName(`${finger}_${segment===3?'end':`0${segment+1}`}_${side}`);
          if(!bone||!child)continue;
          const direction=position(child).sub(position(bone)).normalize();
          const axis=new Vector3().crossVectors(direction,palm);
          if(axis.lengthSq()<1e-10)continue;
          const inverse=bone.getWorldQuaternion(new Quaternion()).invert();
          axis.normalize().applyQuaternion(inverse).normalize();
          const rotations=[{axis,angle:MathUtils.degToRad(angles[segment-1])}];
          if(finger==='thumb'&&segment===1) {
            const towardsFingers=position(middle).sub(position(bone)).normalize();
            const opposition=new Vector3().crossVectors(direction,towardsFingers);
            if(opposition.lengthSq()>1e-10) {
              rotations.push({axis:opposition.normalize().applyQuaternion(inverse).normalize(),angle:MathUtils.degToRad(6)});
            }
          }
          this.joints.push({bone,rotations});
        }
      }
    }
  }

  restore() {
    for(const [bone,rotation] of this.saved)bone.quaternion.copy(rotation);
    this.saved=[];
  }

  reset() {this.restore();}

  apply(weight=1) {
    // Repeated renders of a paused pose must never accumulate the curl.
    this.restore();
    const amount=Number.isFinite(weight)?MathUtils.clamp(weight,0,1):0;
    if(amount===0){this.model.updateWorldMatrix(true,true);return;}
    const offset=new Quaternion();
    for(const {bone,rotations} of this.joints) {
      this.saved.push([bone,bone.quaternion.clone()]);
      for(const {axis,angle} of rotations)bone.quaternion.multiply(offset.setFromAxisAngle(axis,angle*amount));
      bone.quaternion.normalize();
    }
    this.model.updateWorldMatrix(true,true);
  }
}
