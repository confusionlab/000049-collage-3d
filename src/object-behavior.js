// Authored behavior is plain data. Runtime state never mutates the world document.
import {IDENTITY_POSE,sampleTransition} from './animation-clip.js';
import {Animator,normalizeAnimator} from './animator.js';
export {IDENTITY_POSE,sampleTransition,easeTime,pathHandle,makeBezier,insertTransitionKey,transformedObject} from './animation-clip.js';
export const BEHAVIOR_EVENTS=['proximity.enter','proximity.exit','interact','animation.finished','transition.finished','timer','signal'];
export const ANIMATION_CHANNELS=['position','rotation','scale','opacity'];
const numeric=(v,d,min,max,label)=>{v??=d;if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error(`Invalid ${label}.`);return v;};
const control=value=>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid Bézier handle.');return {x:numeric(value.x,0,-2000,2000,'Bézier horizontal handle'),z:numeric(value.z,0,-2000,2000,'Bézier vertical handle')};};
const name=(v,d='')=>typeof v==='string'?v.slice(0,80):d;
export function normalizeBehavior(value,states){
 if(value===undefined)return undefined;
 if(value?.version===2)return normalizeAnimator(value,states);
 if(value?.version!==undefined&&value.version!==1)throw Error('Unsupported behavior version.');
 if(!value||typeof value!=='object'||!Array.isArray(value.transitions)||value.transitions.length>64)throw Error('Invalid object behavior.');
 const ids=new Set(states.map(s=>s.id)),initial=value.initial??states[0].id;
 if(!ids.has(initial))throw Error('Behavior initial state is missing.');
 if(value.enabled!==undefined&&typeof value.enabled!=='boolean')throw Error('Invalid behavior enabled flag.');
 const used=new Set();
 const transitions=value.transitions.map(t=>{
  if(!t||typeof t.id!=='string'||!t.id||t.id.length>128||used.has(t.id))throw Error('Invalid transition identifier.');used.add(t.id);
  if(t.from!=='*'&&!ids.has(t.from)||!ids.has(t.to)||t.mediaState&&!ids.has(t.mediaState))throw Error('A transition references a missing state.');
  if(!BEHAVIOR_EVENTS.includes(t.event))throw Error('Invalid behavior event.');
  const signal=name(t.signal);if(t.event==='signal'&&!signal.trim())throw Error('A signal transition needs an event name.');
  const channels=t.channels??[];if(!Array.isArray(channels)||channels.some(c=>!ANIMATION_CHANNELS.includes(c))||new Set(channels).size!==channels.length)throw Error('Invalid animated properties.');
  const keys=t.keys??[{t:0,...IDENTITY_POSE},{t:1,...IDENTITY_POSE}];
  if(!Array.isArray(keys)||keys.length<2||keys.length>64)throw Error('A transition needs 2–64 keyframes.');
  let last=-1;
  const checked=keys.map(k=>{const time=numeric(k.t,0,0,1,'keyframe time');if(time<=last)throw Error('Keyframe times must increase.');last=time;return {t:time,x:numeric(k.x,0,-1000,1000,'horizontal offset'),z:numeric(k.z,0,-1000,1000,'vertical offset'),rotation:numeric(k.rotation,0,-10000,10000,'rotation'),scale:numeric(k.scale,1,.01,100,'scale'),opacity:numeric(k.opacity,1,0,1,'opacity'),...(k.in===undefined?{}:{in:control(k.in)}),...(k.out===undefined?{}:{out:control(k.out)})};});
  if(checked[0].t!==0||checked.at(-1).t!==1)throw Error('A timeline needs start and end keyframes.');
  const easing=t.easing??'smooth';if(!['linear','smooth','ease-in','ease-out'].includes(easing))throw Error('Invalid timeline easing.');
  const path=t.path??'smooth';if(!['linear','smooth','bezier'].includes(path))throw Error('Invalid path interpolation.');
  return {id:t.id,name:name(t.name,'Transition'),from:t.from,to:t.to,event:t.event,radius:numeric(t.radius,2,.1,1000,'interaction radius'),delay:numeric(t.delay,1,.01,3600,'state delay'),signal,duration:numeric(t.duration,1,0,600,'transition duration'),mediaState:t.mediaState||null,channels:[...channels],keys:checked,easing,path,emit:name(t.emit)};
 });
 return {enabled:value.enabled??true,initial,transitions};
}
export class ObjectBehavior{
 constructor(layer){if(layer.behavior?.version===2)return new Animator(layer);this.layer=layer;this.config=layer.behavior;this.reset();}
 reset(){this.stateId=this.config.initial;this.stateTime=0;this.mediaTime=0;this.pose={...IDENTITY_POSE};this.active=null;this.completed=false;this.inside=new Map();this.inbox=[];this.outbox=[];this.revision=0;}
 get visualStateId(){return this.active?.transition.mediaState||this.stateId;}
 get status(){return {state:this.stateId,transition:this.active?.transition.id||null,time:this.active?.time??this.stateTime,pose:{...this.pose}};}
 distance(position){return position?Math.hypot(position.x-this.layer.x-this.pose.x,position.z-this.layer.z-this.pose.z):Infinity;}
 send(event,signal=''){if(this.inbox.length<32)this.inbox.push({event,signal});}
 interact(position){if(this.active)return false;const t=this.config.transitions.find(t=>this.accepts(t)&&t.event==='interact'&&this.distance(position)<=t.radius);if(!t)return false;this.begin(t);return true;}
 accepts(t){return t.from==='*'||t.from===this.stateId;}
 begin(transition){this.completed=false;this.active={transition,time:0,start:{...this.pose}};this.mediaTime=0;this.revision++;if(transition.duration===0)this.complete();}
 complete(){const active=this.active;if(!active)return;this.pose=sampleTransition(active.transition,1,active.start);this.stateId=active.transition.to;this.stateTime=0;this.mediaTime=0;this.active=null;this.completed=true;this.revision++;if(active.transition.emit)this.outbox.push(active.transition.emit);}
 update(dt,position,{duration=Infinity,loop=true,ready=true}={}){
  if(!(dt>0))return;
  if(!ready)return;
  const distance=this.distance(position),edges=new Map();
  for(const t of this.config.transitions){if(!t.event.startsWith('proximity.'))continue;const previous=this.inside.get(t.id)||false,inside=distance<=t.radius*(previous?1.05:1);this.inside.set(t.id,inside);if(inside!==previous)edges.set(t.id,inside?'proximity.enter':'proximity.exit');}
  if(this.active){this.active.time=Math.min(this.active.transition.duration,this.active.time+dt);this.mediaTime+=dt;this.pose=sampleTransition(this.active.transition,this.active.time/this.active.transition.duration,this.active.start);this.inbox=[];if(this.active.time>=this.active.transition.duration)this.complete();return;}
  this.stateTime+=dt;this.mediaTime+=dt;
  const completed=this.completed;this.completed=false;
  const events=this.inbox.splice(0),transition=this.config.transitions.find(t=>this.accepts(t)&&(edges.get(t.id)===t.event||t.event==='timer'&&this.stateTime>=t.delay||t.event==='transition.finished'&&completed||t.event==='animation.finished'&&!loop&&Number.isFinite(duration)&&this.mediaTime>=duration||events.some(e=>e.event===t.event&&(t.event!=='signal'||e.signal===t.signal))));
  if(transition)this.begin(transition);
 }
}
// Deliver emitted signals on the next frame, preventing recursive event cycles.
export function flushBehaviorSignals(runtimes){const events=[];for(const r of runtimes)if(r?.behavior)events.push(...r.behavior.outbox.splice(0));for(const event of events.slice(0,64))for(const r of runtimes)r?.behavior?.send('signal',event);}
