import {MathUtils,Quaternion,Vector3} from 'three';

const clamp=(value,min,max)=>MathUtils.clamp(Number.isFinite(value)?value:0,min,max);
const position=bone=>bone.getWorldPosition(new Vector3());
const radians=MathUtils.degToRad;
const angleDifference=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
const approach=(value,target,response,speed,dt)=>value+clamp(MathUtils.damp(value,target,response,dt)-value,-speed*dt,speed*dt);

// Body-only captures retain their authored performance. These small local
// rotations add irregular attention, with eyes leading the head and chest.
export class ProceduralAttention {
  constructor(model,{seed=14621}={}) {
    this.model=model;
    this.strength=.7;this.torsoFollow=.3;this.frequency=.5;this.fallbackAttenuation=1;
    this.targets=new Map();this.saved=[];
    this.randomState=(seed>>>0)||1;
    this.phase='forward';this.targetId=null;this.elapsed=0;this.forwardElapsed=0;
    this.remaining=.6+this.random()*.8;
    this.desiredYaw=0;this.desiredPitch=0;
    this.desiredEyeYaw=0;this.desiredEyePitch=0;this.targetImportance=0;this.targetEngagement=0;
    this.shoulderSide=(seed&1)?1:-1;this.lastShoulderSide=this.shoulderSide;
    this.rearMix=0;this.rearHeadGoal=0;this.rearTorsoGoal=0;
    this.headYaw=0;this.headPitch=0;this.eyeYaw=0;this.eyePitch=0;this.torsoYaw=0;this.torsoPitch=0;
    model.updateWorldMatrix(true,true);
    this.head=model.getObjectByName('head');
    const hip=model.getObjectByName('hip'),foot=model.getObjectByName('foot_l'),toe=model.getObjectByName('ball_l');
    const up=this.head&&hip?position(this.head).sub(position(hip)).normalize():new Vector3(0,1,0);
    const face=model.userData.characterRig==='meshy'&&model.getObjectByName('headfront');
    const forward=face&&this.head?position(face).sub(position(this.head)):foot&&toe?position(toe).sub(position(foot)):new Vector3(0,0,1);
    forward.addScaledVector(up,-forward.dot(up)).normalize();
    const right=new Vector3().crossVectors(up,forward).normalize();
    this.headForward=this.head?forward.clone().applyQuaternion(this.head.getWorldQuaternion(new Quaternion()).invert()):forward.clone();
    this.chest=model.getObjectByName('spine_03');
    this.chestForward=this.chest?forward.clone().applyQuaternion(this.chest.getWorldQuaternion(new Quaternion()).invert()):forward.clone();
    const inverseModel=model.getWorldQuaternion(new Quaternion()).invert();
    this.up=up.clone().applyQuaternion(inverseModel);
    this.forward=forward.clone().applyQuaternion(inverseModel);
    this.right=right.clone().applyQuaternion(inverseModel);
    this.joints=[];
    for(const [name,part,fraction] of [['spine_02','torso',.35],['spine_03','torso',.65],['neck','head',.28],['head','head',.72],['eye_l','eye',1],['eye_r','eye',1]]) {
      const bone=model.getObjectByName(name);
      if(!bone)continue;
      const inverse=bone.getWorldQuaternion(new Quaternion()).invert();
      this.joints.push({bone,part,fraction,yawAxis:up.clone().applyQuaternion(inverse).normalize(),pitchAxis:right.clone().applyQuaternion(inverse).normalize(),forwardAxis:forward.clone().applyQuaternion(inverse).normalize()});
    }
  }

  random() {
    let state=this.randomState;
    state^=state<<13;state^=state>>>17;state^=state<<5;
    this.randomState=state>>>0;return this.randomState/4294967296;
  }

  setTargets(targets=[]) {
    const next=new Map();
    for(const target of targets) {
      if(target?.id==null||!target.position?.isVector3||!target.position.toArray().every(Number.isFinite))continue;
      const id=String(target.id);
      next.set(id,{id,position:target.position.clone(),importance:clamp(target.importance,0,1),motion:clamp(target.motion,0,1),visible:target.visible===true});
    }
    this.targets=next;
  }

  clearTargets() {this.targets.clear();}

  candidates() {
    if(!this.head)return [];
    this.model.updateWorldMatrix(true,true);
    const heading=this.model.getWorldQuaternion(new Quaternion());
    const forward=this.forward.clone().applyQuaternion(heading),right=this.right.clone().applyQuaternion(heading),up=this.up.clone().applyQuaternion(heading);
    const origin=position(this.head),result=[];
    const authoredDirection=this.headForward.clone().applyQuaternion(this.head.getWorldQuaternion(new Quaternion()));
    const authoredYaw=Math.atan2(authoredDirection.dot(right),authoredDirection.dot(forward));
    const authoredPitch=-Math.atan2(authoredDirection.dot(up),Math.hypot(authoredDirection.dot(right),authoredDirection.dot(forward)));
    const authoredChest=this.chest?this.chestForward.clone().applyQuaternion(this.chest.getWorldQuaternion(new Quaternion())):forward;
    const chestYaw=Math.atan2(authoredChest.dot(right),authoredChest.dot(forward));
    for(const target of this.targets.values()) {
      if(!target.visible)continue;
      const offset=target.position.clone().sub(origin),distance=offset.length();
      if(distance<.5||distance>16)continue;
      const front=offset.dot(forward),side=offset.dot(right),vertical=offset.dot(up);
      const horizontal=Math.hypot(front,side);
      if(horizontal<.01)continue;
      const bearing=Math.atan2(side,front),targetPitch=-Math.atan2(vertical,horizontal);
      // Preserve the selected shoulder through the discontinuity at +/-180°.
      // A target must move well away from the rear midline before changing sides.
      const sticky=target.id===this.targetId&&Math.abs(bearing)>radians(135);
      const shoulder=sticky?this.shoulderSide:Math.abs(bearing)>radians(175)?this.lastShoulderSide:Math.sign(bearing)||this.lastShoulderSide;
      const targetYaw=Math.abs(bearing)>radians(135)?shoulder*Math.abs(bearing):bearing;
      const rearMix=MathUtils.smoothstep(Math.abs(bearing),radians(65),radians(120));
      const requestedYaw=clamp(targetYaw,-Math.PI/3,Math.PI/3),requestedPitch=clamp(targetPitch,-MathUtils.degToRad(35),MathUtils.degToRad(35));
      const yawDifference=angleDifference(requestedYaw,authoredYaw);
      const recruitment=MathUtils.smoothstep(clamp(this.torsoFollow,0,1),0,.35);
      const rearChestYaw=recruitment>0?shoulder*radians(55)*recruitment:chestYaw;
      const rearTorsoGoal=recruitment>0?angleDifference(rearChestYaw,chestYaw):0;
      const rearHeadYaw=clamp(targetYaw,rearChestYaw-radians(80),rearChestYaw+radians(80));
      result.push({...target,distance,yaw:clamp(yawDifference,-Math.PI*2/3,Math.PI*2/3),pitch:clamp(requestedPitch-authoredPitch,-1.22,1.22),
        eyeYaw:clamp(targetYaw-authoredYaw,-Math.PI*2,Math.PI*2),eyePitch:clamp(targetPitch-authoredPitch,-1.4,1.4),
        shoulder,rearMix,rearTorsoGoal,rearHeadGoal:rearHeadYaw-authoredYaw-rearTorsoGoal});
    }
    return result;
  }

  forwardPause() {
    this.phase='forward';this.targetId=null;this.desiredYaw=0;this.desiredPitch=0;
    this.desiredEyeYaw=0;this.desiredEyePitch=0;
    this.rearMix=0;this.rearHeadGoal=0;this.rearTorsoGoal=0;
    this.forwardElapsed=0;
    this.remaining=MathUtils.lerp(7,1.1,clamp(this.frequency,0,1))*(.75+this.random()*.8);
  }

  chooseGlance(candidates) {
    let selected=null,best=-Infinity;
    for(const candidate of candidates) {
      const score=(.2+candidate.importance*.65+candidate.motion*.6)/(1+candidate.distance*.12)*(.9+this.random()*.2);
      if(score>best){best=score;selected=candidate;}
    }
    this.phase='glance';this.targetId=selected?.id??null;
    this.desiredYaw=selected?selected.yaw:(this.random()<.5?-1:1)*(.16+this.random()*.55);
    this.desiredPitch=selected?selected.pitch:-.1+this.random()*.22;
    this.desiredEyeYaw=selected?selected.eyeYaw:this.desiredYaw;
    this.desiredEyePitch=selected?selected.eyePitch:this.desiredPitch;
    this.targetImportance=selected?.importance??0;
    this.rearMix=selected?.rearMix??0;this.rearHeadGoal=selected?.rearHeadGoal??0;this.rearTorsoGoal=selected?.rearTorsoGoal??0;
    if(selected){this.shoulderSide=selected.shoulder;this.lastShoulderSide=selected.shoulder;}
    this.remaining=selected?1.5+this.random()*2.4:.8+this.random()*2.2;
  }

  restore() {
    for(const [bone,rotation] of this.saved)bone.quaternion.copy(rotation);
    this.saved=[];
  }

  update(dt=0,attenuation=1) {
    this.restore();
    const elapsed=clamp(dt,0,.25);
    if(elapsed>0) {
      this.elapsed+=elapsed;this.remaining-=elapsed;
      if(this.phase==='forward')this.forwardElapsed+=elapsed;
      const candidates=this.candidates();
      if(this.phase==='glance'&&this.targetId!==null) {
        const current=candidates.find(target=>target.id===this.targetId);
        if(current){
          this.desiredYaw=current.yaw;this.desiredPitch=current.pitch;
          this.desiredEyeYaw=current.eyeYaw;this.desiredEyePitch=current.eyePitch;this.targetImportance=current.importance;
          this.rearMix=current.rearMix;this.rearHeadGoal=current.rearHeadGoal;this.rearTorsoGoal=current.rearTorsoGoal;
          this.shoulderSide=current.shoulder;this.lastShoulderSide=current.shoulder;
        }
        else this.forwardPause();
      }
      if(this.remaining<=0) {
        if(this.phase==='glance')this.forwardPause();
        else this.chooseGlance(candidates);
      } else if(this.phase==='forward'&&this.forwardElapsed>=.45&&candidates.some(target=>target.motion>.5||target.importance>=.8)) {
        // Notice salient movement promptly, but retain a short forward reset so
        // persistent moving targets do not prevent normal attention breaks.
        this.chooseGlance(candidates);
      }
      const torso=clamp(this.torsoFollow,0,1);
      this.targetEngagement=MathUtils.damp(this.targetEngagement,this.targetId!==null ? .7+.3*this.targetImportance : 0,6,elapsed);
      // A deliberate point of interest needs alignment, not several multiplied
      // reductions that leave the head facing halfway between forward and it.
      const headYawShare=MathUtils.lerp(.8,.96-.35*torso,this.targetEngagement);
      const headPitchShare=MathUtils.lerp(.8,.97-.15*torso,this.targetEngagement);
      const headSpeed=MathUtils.lerp(4.5,6,this.targetEngagement);
      const headGoal=MathUtils.lerp(this.desiredYaw*headYawShare,this.rearHeadGoal,this.rearMix);
      const torsoGoal=MathUtils.lerp(this.desiredYaw*.35*torso,this.rearTorsoGoal,this.rearMix);
      this.headYaw=approach(this.headYaw,headGoal,headSpeed,radians(120),elapsed);
      this.headPitch=approach(this.headPitch,this.desiredPitch*headPitchShare,headSpeed,radians(90),elapsed);
      this.torsoYaw=approach(this.torsoYaw,torsoGoal,MathUtils.lerp(1.8,3.5,this.rearMix),radians(70),elapsed);
      this.torsoPitch=approach(this.torsoPitch,this.desiredPitch*.15*torso,1.8,radians(45),elapsed);
      this.eyeYaw=approach(this.eyeYaw,clamp(this.desiredEyeYaw-this.headYaw-this.torsoYaw,-.44,.44),16,radians(350),elapsed);
      this.eyePitch=approach(this.eyePitch,clamp(this.desiredEyePitch-this.headPitch-this.torsoPitch,-.3,.3),16,radians(240),elapsed);
    }
    this.apply(attenuation);
  }

  apply(attenuation=1) {
    this.restore();
    const gaze=clamp(this.strength,0,1);
    const strength=MathUtils.lerp(gaze,MathUtils.smoothstep(gaze,0,.7),this.targetEngagement)*clamp(attenuation,0,1)
      *MathUtils.lerp(clamp(this.fallbackAttenuation,0,1),1,this.targetEngagement);
    const offset=new Quaternion(),local=new Quaternion();
    const actorRotation=this.model.getWorldQuaternion(new Quaternion());
    const up=this.up.clone().applyQuaternion(actorRotation),right=this.right.clone().applyQuaternion(actorRotation),forward=this.forward.clone().applyQuaternion(actorRotation);
    if(strength>0)for(const {bone,part,fraction,forwardAxis} of this.joints) {
      this.saved.push([bone,bone.quaternion.clone()]);
      const parent=bone.parent.getWorldQuaternion(new Quaternion()),inverse=parent.clone().invert();
      // Actor-up yaw preserves captured head tilt during a large shoulder turn;
      // fixed bind-local axes would turn that tilt into an unwanted pitch arc.
      local.copy(inverse).multiply(offset.setFromAxisAngle(up,this[`${part}Yaw`]*fraction*strength)).multiply(parent);
      bone.quaternion.premultiply(local).normalize();
      const facing=forwardAxis.clone().applyQuaternion(bone.getWorldQuaternion(new Quaternion()));
      const yaw=Math.atan2(facing.dot(right),facing.dot(forward));
      const pitchAxis=right.clone().applyAxisAngle(up,yaw);
      local.copy(inverse).multiply(offset.setFromAxisAngle(pitchAxis,this[`${part}Pitch`]*fraction*strength)).multiply(parent);
      bone.quaternion.premultiply(local).normalize();
    }
    this.model.updateWorldMatrix(true,true);
  }
}
