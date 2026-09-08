import * as THREE from 'three';
import {IdleLayers} from './idle-layers.js';
import {FootContact, solveTwoBone} from './foot-contact.js';
import {RelaxedHands} from './hand-posture.js';
import {ProceduralAttention} from './procedural-attention.js';

const MOVING = new Set(['walk','run']);
const SEATED = new Set(['sit','sitTalk']);
const ONESHOTS = new Set(['sitDown','standUp']);

export class MotionController extends IdleLayers {
  constructor(model, data) {
    super(model);
    // Probe soles in the bind pose, before any full-body animation is applied.
    for(const [name,rotation] of Object.entries(this.rest))this.bones[name].quaternion.copy(rotation);
    model.updateMatrixWorld(true);
    this.ground = new FootContact(model,this.bones);
    this.hands = new RelaxedHands(model);
    this.attention = new ProceduralAttention(model);
    this.relaxedHandWeight = 1;
    this.armCorrections = [];
    this.base.setEffectiveWeight(0);
    this.motionActions = {};
    this.motionWeights = {};
    this.retiredCaptures = new Set();
    this.captureSequence = 0;
    for (const json of data.clips) {
      const clip = THREE.AnimationClip.parse(json);
      const action = this.mixer.clipAction(clip).setEffectiveWeight(0);
      if (ONESHOTS.has(clip.name)) {
        action.setLoop(THREE.LoopOnce,1);
        action.clampWhenFinished = true;
      }
      action.play();
      this.motionActions[clip.name] = action;
      this.motionWeights[clip.name] = clip.name === 'idle' ? 1 : 0;
    }
    this.blinkAction = this.layer('blink', .23, [
      ['eyelid_l', new THREE.Vector3(1,0,0), blink],
      ['eyelid_r', new THREE.Vector3(1,0,0), blink],
    ]);
    this.blinkAction.setLoop(THREE.LoopOnce,1);
    this.blinkAction.clampWhenFinished = true;
    this.blinkAction.stop();
    this.blinkIn = 2.6;
    this.phase = 'idle';
    this.desired = 'idle';
    this.transition = null;
    this.settleTime = 0;
    this.elapsed = 0;
    this.speed = 1;
    this.auto = false;
    this.autoTime = 7;
    this.autoIndex = 0;
    this.chairAmount = 0;
    this.report = data.report;
    this.update(0);
  }

  setMotion(name, manual = true) {
    if (!['idle','walk','run','sit','talk'].includes(name)) return;
    if (manual) this.auto = false;
    this.desired = name;
    this.route();
  }

  playCapture(clip, label) {
    this.auto = false;
    this.capturedLabel = label;
    if(this.motionActions.capture) {
      // Keep the outgoing action under management until its contribution fades
      // away, including when another selection interrupts an unfinished fade.
      const retired=`capture:${++this.captureSequence}`;
      this.motionActions[retired]=this.motionActions.capture;
      this.motionWeights[retired]=this.motionWeights.capture;
      this.retiredCaptures.add(retired);
    }
    // A unique clip identity also permits replaying the same supplied clip;
    // otherwise AnimationMixer would return the existing outgoing action.
    const owned=new THREE.AnimationClip('capture',clip.duration,clip.tracks,clip.blendMode);
    this.motionActions.capture = this.mixer.clipAction(owned).setEffectiveWeight(0).play();
    this.motionWeights.capture = 0;
    this.releaseRetiredCaptures();
    this.desired = 'capture';
    this.settleTime = 0;
    this.blendTo('capture', .7);
  }

  releaseRetiredCaptures() {
    for(const name of this.retiredCaptures) {
      if(this.motionWeights[name]!==0)continue;
      const action=this.motionActions[name];
      action.stop();
      this.mixer.uncacheAction(action.getClip(),this.model);
      delete this.motionActions[name];
      delete this.motionWeights[name];
      this.retiredCaptures.delete(name);
    }
  }

  route() {
    if (ONESHOTS.has(this.phase)) return; // Complete weight transfer before changing direction.
    if (this.desired === 'sit') {
      if (SEATED.has(this.phase)) return;
      if (MOVING.has(this.phase)) {
        this.blendTo('idle', .65);
        this.settleTime = .85;
      } else if (this.settleTime <= 0) this.blendTo('sitDown', this.report?.organic ? .45 : .24);
    } else if (SEATED.has(this.phase)) {
      this.blendTo('standUp', this.report?.organic ? .4 : .22);
    } else {
      this.settleTime = 0;
      if (this.phase !== this.desired) this.blendTo(this.desired, .7);
    }
  }

  blendTo(name, duration) {
    const action = this.motionActions[name];
    // Capture current weights so an interrupted fade starts at the visible pose.
    this.transition = {from:{...this.motionWeights}, to:name, elapsed:0, duration};
    const previous = this.motionActions[this.phase];
    if (MOVING.has(name) && MOVING.has(this.phase)) {
      action.time = previous.time / previous.getClip().duration * action.getClip().duration;
    } else {
      action.time = 0;
    }
    action.enabled = true;
    action.paused = false;
    this.phase = name;
  }

  setAutomatic(enabled) {
    this.auto = enabled;
    this.autoTime = 3;
    this.autoIndex = 0;
  }

  update(dt) {
    // IdleLayers sets up its binding cache before the full-body actions exist.
    if (!this.motionActions) return super.update(dt);
    this.ground.restore();
    this.hands.restore();
    this.attention.restore();
    for(const [bone,rotation] of this.armCorrections)bone.quaternion.copy(rotation);
    this.armCorrections=[];
    const delta = this.restPose ? 0 : dt * this.speed;
    this.elapsed += delta;
    if (this.auto && delta > 0) {
      this.autoTime -= delta;
      if (this.autoTime <= 0 && !ONESHOTS.has(this.phase) && !this.transition) {
        const sequence = [['talk',6],['idle',5],['walk',9],['idle',4],['sit',12],['idle',6]];
        const [name, duration] = sequence[this.autoIndex++ % sequence.length];
        this.autoTime = duration + Math.random() * 2;
        this.setMotion(name, false);
      }
      if (this.phase === 'sit' && this.autoTime < 7 && this.autoTime > 3) this.blendTo('sitTalk', .65);
    }
    if (this.settleTime > 0) {
      this.settleTime -= delta;
      if (this.settleTime <= 0) this.route();
    }
    if (this.transition) {
      const t = this.transition;
      t.elapsed += delta;
      const a = THREE.MathUtils.smoothstep(t.elapsed, 0, t.duration);
      for (const name of Object.keys(this.motionWeights)) this.motionWeights[name] = THREE.MathUtils.lerp(t.from[name], name === t.to ? 1 : 0, a);
      if (a >= 1) this.transition = null;
    }
    this.releaseRetiredCaptures();
    const seated = this.desired === 'sit' || SEATED.has(this.phase) || ONESHOTS.has(this.phase);
    this.chairAmount = THREE.MathUtils.damp(this.chairAmount, seated && !this.restPose ? 1 : 0, 6, dt);
    this.base.setEffectiveWeight(0);
    this.restAction.setEffectiveWeight(this.restPose ? 1 : 0);
    for (const [name, action] of Object.entries(this.motionActions)) action.setEffectiveWeight(this.restPose ? 0 : this.motionWeights[name]);
    // Captured performances already contain gaze, breath and weight shifts.
    // Keep the modular layers subtle without replacing those recorded gestures.
    const running = this.motionWeights.run;
    const sittingTransition = this.motionWeights.sitDown + this.motionWeights.standUp;
    const capturedWeight=(this.motionWeights.capture||0)+[...this.retiredCaptures].reduce((sum,name)=>sum+this.motionWeights[name],0);
    for (const [name, action] of Object.entries(this.actions)) {
      const intensity = (name === 'gaze' ? (1 - running * .65) * (1 - sittingTransition * .6) : 1) * (this.report?.organic ? .15 : 1 - capturedWeight * .85);
      action.setEffectiveWeight(this.restPose||name==='gaze' ? 0 : this.weights[name] * intensity);
    }
    this.actions.breath.setEffectiveTimeScale(1 + running * .55);
    this.blinkIn -= delta;
    if(this.blinkIn<=0) {
      this.blinkAction.reset().play();
      this.blinkIn=2.4+Math.random()*4.5;
    }
    this.blinkAction.setEffectiveWeight(this.restPose?0:1);
    this.mixer.update(delta);
    if (ONESHOTS.has(this.phase)) {
      const action = this.motionActions[this.phase];
      if (action.time >= action.getClip().duration - .001 && !this.transition) {
        this.blendTo(this.phase === 'sitDown' ? 'sit' : 'idle', .28);
        this.route();
      }
    }
    this.model.updateMatrixWorld(true);
    if(!this.restPose) {
      this.ground.apply(this.motionWeights, delta);
      this.placeSeatedHands();
      this.hands.apply(this.relaxedHandWeight);
      this.attention.strength=this.weights.gaze;
      this.attention.fallbackAttenuation=this.report?.organic ? .8 : 1-capturedWeight*.3;
      this.attention.update(delta,(1-running*.55)*(1-sittingTransition*.5));
    }
  }

  placeSeatedHands() {
    const weight=this.motionWeights.sit+this.motionWeights.sitTalk+this.motionWeights.sitDown+this.motionWeights.standUp;
    if(weight<.001)return;
    // Compensate for longer arms / fuller thighs than the source mannequin.
    // Preserve authored wrist rotation and gestures; lift only hands entering the lap.
    for(const side of ['l','r']) {
      const upper=this.bones['upperarm_'+side],lower=this.bones['lowerarm_'+side],hand=this.bones['hand_'+side];
      const hip=this.bones['upperleg_'+side].getWorldPosition(new THREE.Vector3());
      const knee=this.bones['lowerleg_'+side].getWorldPosition(new THREE.Vector3());
      const direction=knee.clone().sub(hip);
      const target=hand.getWorldPosition(new THREE.Vector3());
      const along=THREE.MathUtils.clamp(target.clone().sub(hip).dot(direction)/direction.lengthSq(),0,1);
      const thighY=hip.clone().addScaledVector(direction,along).y;
      const horizontal=1-THREE.MathUtils.smoothstep(Math.abs(direction.normalize().y),.3,.75);
      const lift=Math.max(0,thighY+.11-target.y)*weight*horizontal;
      if(lift<.0001)continue;
      for(const bone of [upper,lower,hand])this.armCorrections.push([bone,bone.quaternion.clone()]);
      const rotation=hand.getWorldQuaternion(new THREE.Quaternion());
      target.y+=lift;
      solveTwoBone(upper,lower,hand,target);
      hand.quaternion.copy(hand.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(rotation));
      hand.updateMatrixWorld(true);
    }
  }

  get status() {
    if (this.restPose) return 'Rest pose';
    const labels = {idle:'Idle',walk:'Walking',run:'Jogging',talk:'Talking',sitDown:'Sitting down',sit:'Seated',sitTalk:'Seated conversation',standUp:'Standing up'};
    return (this.phase === 'capture' ? this.capturedLabel : labels[this.phase]) + (this.transition && !ONESHOTS.has(this.phase) ? ' · blending' : '');
  }
}

function blink(t) {
  return .6 * (t < .4 ? THREE.MathUtils.smoothstep(t,0,.4) : 1-THREE.MathUtils.smoothstep(t,.4,1));
}
