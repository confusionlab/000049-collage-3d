import * as THREE from 'three';

const v = () => new THREE.Vector3();
const q = () => new THREE.Quaternion();

// Correct sole penetration and hold stance feet at their world-space contacts.
// Detect contact from the uncorrected capture, so IK never feeds back into its
// own movement measurement. Swinging feet release without changing leg lengths.
export class FootContact {
  constructor(model, bones) {
    this.model = model;
    this.bones = bones;
    this.saved = [];
    this.reset();
    this.probes = {l:[], r:[]};
    model.updateMatrixWorld(true);
    model.traverse(mesh => {
      if (!mesh.isSkinnedMesh) return;
      const candidates={l:[],r:[]};
      const p=v();
      const indices=mesh.geometry.attributes.skinIndex;
      const weights=mesh.geometry.attributes.skinWeight;
      for(let i=0;i<indices.count;i++) {
        mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld);
        if(p.y>.07)continue;
        const js=[indices.getX(i),indices.getY(i),indices.getZ(i),indices.getW(i)];
        const ws=[weights.getX(i),weights.getY(i),weights.getZ(i),weights.getW(i)];
        const bone=mesh.skeleton.bones[js[ws.indexOf(Math.max(...ws))]];
        if(!/^(foot|ball)_[lr]$/.test(bone.name))continue;
        const side=bone.name.slice(-1);
        candidates[side].push({mesh,index:i,y:p.y});
      }
      for(const side of ['l','r']) {
        // A small subset of the shoe vertices catches both heel and articulated toe.
        this.probes[side].push(...candidates[side]);
      }
    });
  }

  restore() {
    for(const [bone, rotation] of this.saved)bone.quaternion.copy(rotation);
    this.saved=[];
  }

  reset() {
    this.contacts={l:{anchor:null,previous:null,planted:false,weight:0,age:0,cooldown:0},
      r:{anchor:null,previous:null,planted:false,weight:0,age:0,cooldown:0}};
  }

  apply(weights,dt=1/60) {
    const elapsed=Number.isFinite(dt)?Math.max(0,dt):0;
    const standing=(weights.idle||0)+(weights.talk||0)+(weights.sit||0)+(weights.sitTalk||0)+(weights.sitDown||0)+(weights.standUp||0);
    this.model.updateWorldMatrix(true,true);
    const heading=this.model.getWorldQuaternion(q());
    for(const side of ['l','r']) {
      const upper=this.bones['upperleg_'+side], lower=this.bones['lowerleg_'+side], foot=this.bones['foot_'+side];
      if(!this.probes[side].length)continue;
      let height=Infinity;
      const probePosition=v();
      for(const probe of this.probes[side]) {
        probe.mesh.getVertexPosition(probe.index,probePosition).applyMatrix4(probe.mesh.matrixWorld);
        height=Math.min(height,probePosition.y);
      }
      const contact=THREE.MathUtils.lerp(1-THREE.MathUtils.smoothstep(height,.035,.11),1,standing);
      const correction=(.003-height)*contact;
      const target=foot.getWorldPosition(v()),raw=target.clone();
      const state=this.contacts[side];
      if(elapsed>0) {
        const previous=state.previous;
        const displacement=previous?raw.distanceTo(previous):0;
        const verticalSpeed=previous?(raw.y-previous.y)/elapsed:0;
        const horizontalSpeed=previous?Math.hypot(raw.x-previous.x,raw.z-previous.z)/elapsed:0;
        state.cooldown=Math.max(0,state.cooldown-elapsed);
        // A teleport is a new location, not a very long planted step.
        if(displacement>.35) {
          state.anchor=null;state.planted=false;state.weight=0;state.age=0;
          state.cooldown=.08;
        }
        if(state.planted) {
          const legLength=upper.getWorldPosition(v()).distanceTo(lower.getWorldPosition(v()))+
            lower.getWorldPosition(v()).distanceTo(raw);
          const reachTarget=state.anchor.clone();reachTarget.y=raw.y+correction;
          const tooFar=upper.getWorldPosition(v()).distanceTo(reachTarget)>legLength+.025;
          const drift=Math.hypot(raw.x-state.anchor.x,raw.z-state.anchor.z);
          const lifting=height>.07||(verticalSpeed>.25&&height>.018);
          const turning=state.heading&&heading.angleTo(state.heading)>.7;
          if(lifting||horizontalSpeed>1.15||tooFar||drift>.3||turning) {
            state.planted=false;state.cooldown=.08;
          }
        }
        if(!state.planted&&state.cooldown===0&&height<.045&&verticalSpeed<.18&&horizontalSpeed<.8) {
          state.anchor=raw.clone();state.heading=heading.clone();state.planted=true;state.age=0;
        }
        state.weight=THREE.MathUtils.damp(state.weight,state.planted?1:0,state.planted?24:32,elapsed);
        state.age=state.planted?state.age+elapsed:0;
        if(!state.planted&&state.weight<.001){state.weight=0;state.anchor=null;}
        state.previous=raw;
      }
      if(state.anchor) {
        target.x=THREE.MathUtils.lerp(target.x,state.anchor.x,state.weight);
        target.z=THREE.MathUtils.lerp(target.z,state.anchor.z,state.weight);
      }
      target.y+=correction;
      if(target.distanceToSquared(raw)<1e-10)continue;
      for(const bone of [upper,lower,foot])this.saved.push([bone,bone.quaternion.clone()]);
      const rotation=foot.getWorldQuaternion(q());
      solveTwoBone(upper,lower,foot,target);
      foot.quaternion.copy(foot.parent.getWorldQuaternion(q()).invert().multiply(rotation));
      foot.updateMatrixWorld(true);
    }
  }
}

function aim(bone,child,point) {
  const origin=bone.getWorldPosition(v());
  const from=child.getWorldPosition(v()).sub(origin).normalize();
  const to=point.clone().sub(origin).normalize();
  const delta=q().setFromUnitVectors(from,to);
  const parent=bone.parent.getWorldQuaternion(q());
  bone.quaternion.premultiply(parent.clone().invert().multiply(delta).multiply(parent));
  bone.updateMatrixWorld(true);
}

export function solveTwoBone(upper,lower,foot,target) {
  const h=upper.getWorldPosition(v()), k=lower.getWorldPosition(v()), a=foot.getWorldPosition(v());
  const l1=h.distanceTo(k),l2=k.distanceTo(a);
  const direction=target.clone().sub(h).normalize();
  const distance=THREE.MathUtils.clamp(h.distanceTo(target),Math.abs(l1-l2)+.00001,l1+l2-.00001);
  let bend=k.clone().sub(h).addScaledVector(direction,-k.clone().sub(h).dot(direction));
  if(bend.lengthSq()<.00001)bend.set(0,0,1).addScaledVector(direction,-direction.z);
  bend.normalize();
  const along=(l1*l1-l2*l2+distance*distance)/(2*distance);
  const out=Math.sqrt(Math.max(0,l1*l1-along*along));
  const knee=h.clone().addScaledVector(direction,along).addScaledVector(bend,out);
  aim(upper,lower,knee);
  aim(lower,foot,h.clone().addScaledVector(direction,distance));
}
