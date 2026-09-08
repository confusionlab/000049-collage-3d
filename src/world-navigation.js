import * as THREE from 'three';

const SEATED_PHASES=new Set(['sit','sitTalk','sitDown','standUp']);
const clamp01=value=>THREE.MathUtils.clamp(value,0,1);
const stopProgress=t=>2*t-2*t*t*t+t*t*t*t;
const UP=new THREE.Vector3(0,1,0);

// The actor group supplies a level +Y ground frame, facing +Z at yaw zero.
// Call before controller.update(dt), using the same unscaled simulation delta,
// so ground-contact correction sees the actor's latest world position.
export class WorldNavigation {
  constructor(actorGroup,{walkSpeed=.94,maxRadius=30}={}) {
    this.actor=actorGroup;
    this.maxRadius=Number.isFinite(maxRadius)&&maxRadius>0?maxRadius:30;
    this.walkSpeed=Number.isFinite(walkSpeed)&&walkSpeed>0?walkSpeed:.94;
    this.destination=null;
    this.controller=null;
    this.stop=null;
  }

  moveTo(point,controller) {
    if(!point||!Number.isFinite(point.x)||!Number.isFinite(point.z)||!controller)return false;
    const target=new THREE.Vector3(point.x,0,point.z);
    if(target.length()>this.maxRadius)target.setLength(this.maxRadius);
    this.controller=controller;
    this.stop=null;
    controller.auto=false;
    if(Math.hypot(target.x-this.actor.position.x,target.z-this.actor.position.z)<.025){
      this.cancel();return false;
    }
    this.destination=target;
    if(controller.desired!=='walk')controller.setMotion('walk');
    return true;
  }

  cancel() {
    this.destination=null;
    this.stop=null;
    if(this.controller?.desired==='walk')this.controller.setMotion('idle');
  }

  update(dt,controller=this.controller) {
    if(!this.destination||!controller||controller.restPose||!Number.isFinite(dt)||dt<=0)return false;
    if(!Number.isFinite(controller.speed)||controller.speed<=0)return false;
    if(this.stop&&controller.desired!=='idle'){this.cancel();return false;}
    if(!this.stop&&controller.desired!=='walk'){this.cancel();return false;}
    if(SEATED_PHASES.has(controller.phase))return false;
    const elapsed=Math.min(dt,.25)*controller.speed;
    const dx=this.destination.x-this.actor.position.x,dz=this.destination.z-this.actor.position.z;
    const distance=Math.hypot(dx,dz);
    if(distance<1e-7){this.cancel();return false;}
    // PoseHistory restores quaternions. Euler XYZ then folds its Y component
    // into ±90°, so rotation.y cannot represent the actor's full heading.
    const forward=new THREE.Vector3(0,0,1).applyQuaternion(this.actor.quaternion);
    const currentYaw=Math.atan2(forward.x,forward.z);
    // A target inside the current turning radius must still finish. Waiting for
    // near-perfect alignment here can orbit a point forever a few mm away.
    if(!this.stop&&distance<=.03){
      this.stop={elapsed:0,distance,heading:currentYaw};
      controller.setMotion('idle');
    }
    const targetYaw=this.stop?.heading??Math.atan2(dx,dz);
    const turn=Math.atan2(Math.sin(targetYaw-currentYaw),Math.cos(targetYaw-currentYaw));
    const change=THREE.MathUtils.clamp(turn*(1-Math.exp(-9*elapsed)),-Math.PI*elapsed,Math.PI*elapsed);
    const yaw=currentYaw+change;
    this.actor.quaternion.setFromAxisAngle(UP,yaw);
    const remainingTurn=turn-change,alignment=Math.max(0,Math.cos(remainingTurn));
    const weight=clamp01(controller.motionWeights?.walk||0);

    // A .7-second idle fade has a smoothstep walk-weight integral of .35.
    // Plan the remaining travel with that same easing, arriving exactly as the
    // walk fades out rather than freezing while the feet are still walking.
    if(!this.stop&&weight>.001&&alignment>.9&&distance<=this.walkSpeed*weight*.35){
      this.stop={elapsed:0,distance,heading:targetYaw};
      controller.setMotion('idle');
    }
    let step=0;
    if(this.stop){
      const before=clamp01(this.stop.elapsed/.7);
      this.stop.elapsed+=elapsed;
      const after=clamp01(this.stop.elapsed/.7);
      step=Math.min(distance,this.stop.distance*(stopProgress(after)-stopProgress(before)));
      this.actor.position.x+=dx/distance*step;
      this.actor.position.z+=dz/distance*step;
      if(after>=1){
        this.actor.position.x=this.destination.x;
        this.actor.position.z=this.destination.z;
        this.destination=null;this.stop=null;
      }
    }else if(weight>.001){
      // Inside the turning radius, finish turning before taking another step.
      // Otherwise forward-only steering can circle a nearby point repeatedly.
      const canAdvance=distance>Math.max(.08,this.walkSpeed*.4)||alignment>.9;
      step=canAdvance?Math.min(distance,this.walkSpeed*elapsed*weight*alignment):0;
      this.actor.position.x+=Math.sin(yaw)*step;
      this.actor.position.z+=Math.cos(yaw)*step;
    }
    const radius=Math.hypot(this.actor.position.x,this.actor.position.z);
    if(radius>this.maxRadius){this.actor.position.x*=this.maxRadius/radius;this.actor.position.z*=this.maxRadius/radius;}
    return step>0;
  }
}
