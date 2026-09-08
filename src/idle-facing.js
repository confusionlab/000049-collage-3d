import {MathUtils,Vector3} from 'three';

const UP=new Vector3(0,1,0);
// Navigation owns heading while traveling. This controller only recruits the
// actor's whole body once standing motion has settled; shutter replay never calls it.
export class IdleFacing {
  constructor(actor,{threshold=.8,range=16}={}){
    this.actor=actor;this.threshold=threshold;this.range=range;this.reset();
  }
  reset(){this.targetId=null;this.settled=0;}
  update(dt,controller,targets,{traveling=false,origin=this.actor.position}={}){
    if(!Number.isFinite(dt)||dt<=0)return this.targetId;
    const weights=controller?.motionWeights||{};
    const standing=controller&&!controller.restPose&&['idle','talk'].includes(controller.desired)
      &&['idle','talk'].includes(controller.phase)&&(weights.walk||0)+(weights.run||0)<.02
      &&!controller.transition;
    if(traveling||!standing){this.reset();return null;}
    const elapsed=Math.min(dt,.25)*Math.max(0,controller.speed??1);
    if(elapsed===0)return this.targetId;
    this.settled+=elapsed;
    if(this.settled<.25)return null;
    const eligible=targets.filter(target=>{
      if(!target.visible||!Number.isFinite(target.importance)||target.importance<this.threshold||!target.position?.isVector3)return false;
      const distance=target.position.distanceTo(origin);
      return Number.isFinite(distance)&&distance>=.5&&distance<=this.range
        &&Math.hypot(target.position.x-this.actor.position.x,target.position.z-this.actor.position.z)>.05;
    });
    eligible.sort((a,b)=>b.importance-a.importance||a.position.distanceToSquared(origin)-b.position.distanceToSquared(origin));
    const current=eligible.find(target=>target.id===this.targetId),best=eligible[0];
    // Equal-priority points should not make the body flick between headings.
    const chosen=current&&(!best||best.importance<=current.importance+.05)?current:best;
    this.targetId=chosen?.id??null;
    if(!chosen)return null;
    const forward=new Vector3(0,0,1).applyQuaternion(this.actor.quaternion);
    const yaw=Math.atan2(forward.x,forward.z);
    const desired=Math.atan2(chosen.position.x-this.actor.position.x,chosen.position.z-this.actor.position.z);
    const error=Math.atan2(Math.sin(desired-yaw),Math.cos(desired-yaw));
    const turn=MathUtils.clamp(error*(1-Math.exp(-4*elapsed)),-Math.PI*.65*elapsed,Math.PI*.65*elapsed);
    this.actor.quaternion.setFromAxisAngle(UP,yaw+(Math.abs(error)<.001?error:turn));
    return this.targetId;
  }
}
