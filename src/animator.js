import {IDENTITY_POSE,sampleTransition} from './animation-clip.js';
// Version 2: immutable authored clips + controller; each instance owns its clocks and inputs.
export const PARAMETER_TYPES=['number','integer','boolean','trigger'];
export const COMPARISONS=['==','!=','>','>=','<','<='];
const EVENTS=['state.entered','always','interact','proximity.enter','proximity.exit','timer','signal','animation.finished'];
const num=(v,d,min,max,label)=>{v??=d;if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error(`Invalid ${label}.`);return v;};
const str=(v,d='')=>typeof v==='string'?v.slice(0,80):d;
const flag=(v,d=false)=>{if(v!==undefined&&typeof v!=='boolean')throw Error('Expected a boolean.');return v??d;};
const choice=(v,d,options)=>{v??=d;if(!options.includes(v))throw Error(`Invalid option: ${v}.`);return v;};
const list=(v,max,label)=>{if(!Array.isArray(v)||v.length>max)throw Error(`Invalid ${label}.`);return v;};
function identified(items,label){const ids=new Set();for(const item of items){if(!item||typeof item.id!=='string'||!item.id||item.id.length>128||ids.has(item.id)||['*','$exit'].includes(item.id))throw Error(`Invalid ${label} identifier.`);ids.add(item.id);}return ids;}
export function createClip(id,name='Animation') {return {id,name,duration:1,loop:'once',easing:'smooth',path:'bezier',channels:[],keys:[{t:0,...IDENTITY_POSE},{t:1,...IDENTITY_POSE}]};}
export function normalizeAnimator(value,mediaStates){
 const mediaIds=new Set(mediaStates.map(s=>s.id));
 const clips=list(value.clips,128,'clips'),clipIds=identified(clips,'clip');
 const checkedClips=clips.map(c=>{
  const channels=list(c.channels??[],4,'channels');if(channels.some(p=>!['position','rotation','scale','opacity'].includes(p))||new Set(channels).size!==channels.length)throw Error('Invalid clip channels.');
  let last=-1;const keys=list(c.keys,64,'keyframes').map(k=>{const t=num(k.t,0,0,1,'key time');if(t<=last)throw Error('Keyframe times must increase.');last=t;
   const result={t,x:num(k.x,0,-1000,1000,'X'),z:num(k.z,0,-1000,1000,'Z'),rotation:num(k.rotation,0,-10000,10000,'rotation'),scale:num(k.scale,1,.01,100,'scale'),opacity:num(k.opacity,1,0,1,'opacity')};
   for(const side of ['in','out'])if(k[side]!==undefined){if(!k[side]||typeof k[side]!=='object')throw Error('Invalid handle.');result[side]={x:num(k[side].x,0,-2000,2000,'handle X'),z:num(k[side].z,0,-2000,2000,'handle Z')};}return result;
  });
  if(keys.length<2||keys[0].t!==0||keys.at(-1).t!==1)throw Error('Clips need start and end keyframes.');
  return {id:c.id,name:str(c.name,'Animation'),duration:num(c.duration,1,.01,600,'clip duration'),loop:choice(c.loop,'once',['once','loop','pingpong']),easing:choice(c.easing,'smooth',['linear','smooth','ease-in','ease-out']),path:choice(c.path,'bezier',['linear','smooth','bezier']),channels:[...channels],keys};
 });
 const parameters=list(value.parameters??[],64,'parameters');identified(parameters,'parameter');const names=new Set();
 const checkedParameters=parameters.map(p=>{const name=str(p.name).trim();if(!name||names.has(name))throw Error('Variable names must be unique.');names.add(name);const type=choice(p.type,'number',PARAMETER_TYPES);const initial=type==='trigger'?false:type==='boolean'?flag(p.default):num(p.default,0,-1e9,1e9,'variable default');if(type==='integer'&&!Number.isInteger(initial))throw Error('Expected an integer default.');return {id:p.id,name,type,default:initial};});
 const states=list(value.states,128,'states'),stateIds=identified(states,'state');if(!stateIds.has(value.initial))throw Error('Choose an initial state.');
 const checkedStates=states.map(s=>{if(s.clip&&!clipIds.has(s.clip))throw Error('State clip is missing.');if(s.mediaState&&!mediaIds.has(s.mediaState))throw Error('State media is missing.');return {id:s.id,name:str(s.name,'State'),clip:s.clip||null,mediaState:s.mediaState||null,speed:num(s.speed,1,.01,100,'state speed'),loop:choice(s.loop,'clip',['clip','once','loop','pingpong']),hold:flag(s.hold),relative:flag(s.relative),x:num(s.x,200,-10000,10000,'node X'),y:num(s.y,100,-10000,10000,'node Y')};});
 const transitions=list(value.transitions,256,'transitions');identified(transitions,'transition');
 const checkedTransitions=transitions.map(t=>{
  if(t.from!=='*'&&!stateIds.has(t.from)||t.to!=='$exit'&&!stateIds.has(t.to))throw Error('Transition state is missing.');
  const conditions=list(t.conditions??[],32,'conditions').map(c=>{const p=checkedParameters.find(p=>p.id===c.parameter);if(!p)throw Error('Condition variable is missing.');const operator=choice(c.operator,'==',p.type==='trigger'?['fired']:p.type==='boolean'?['==','!=']:COMPARISONS);const v=p.type==='trigger'?true:p.type==='boolean'?flag(c.value):num(c.value,0,-1e9,1e9,'condition value');if(p.type==='integer'&&!Number.isInteger(v))throw Error('Expected integer condition.');return {parameter:p.id,operator,value:v};});
  const event=choice(t.event,'always',EVENTS),signal=str(t.signal);if(event==='signal'&&!signal.trim())throw Error('Named events need a name.');
  return {id:t.id,name:str(t.name,'Transition'),from:t.from,to:t.to,enabled:flag(t.enabled,true),conditions,event,signal,radius:num(t.radius,2,.1,1000,'radius'),delay:num(t.delay,1,.01,3600,'delay'),exitTime:t.exitTime==null?null:num(t.exitTime,1,0,1000,'exit time'),duration:num(t.duration,.15,0,60,'blend duration'),offset:num(t.offset,0,0,1,'destination offset'),interruptible:flag(t.interruptible,true),self:flag(t.self),emit:str(t.emit)};
 });
 return {version:2,enabled:flag(value.enabled,true),initial:value.initial,clips:checkedClips,states:checkedStates,parameters:checkedParameters,transitions:checkedTransitions};
}
// Preserve old event-driven clips as explicit play states and completion routes.
export function upgradeBehavior(legacy,mediaStates){
 if(legacy?.version===2)return legacy;
 const states=mediaStates.map((s,i)=>({id:s.id,name:s.name||'Default',clip:null,mediaState:s.id,hold:true,x:100+i*240,y:80}));
 const result={version:2,enabled:legacy?.enabled??true,initial:legacy?.initial||states[0].id,clips:[],states,parameters:[],transitions:[]};
 if(!legacy){for(const state of mediaStates.slice(1))if(state.trigger?.type==='proximity')result.transitions.push({id:`enter:${state.id}`,from:states[0].id,to:state.id,event:'proximity.enter',radius:state.trigger.radius,duration:0,conditions:[]},{id:`leave:${state.id}`,from:state.id,to:states[0].id,event:'proximity.exit',radius:state.trigger.radius,duration:0,conditions:[]});}
 for(const [index,t] of (legacy?.transitions||[]).entries()){
  const animate=t.duration>0,playId=`play:${t.id}`;
  if(animate){result.clips.push({...t,duration:t.duration,loop:'once'});result.states.push({id:playId,name:t.name,clip:t.id,mediaState:t.mediaState||(t.from==='*'?null:t.from),relative:true,x:100+index%4*220,y:220+Math.floor(index/4)*130});}
  const base={...t,conditions:[],duration:0,offset:0,interruptible:false,self:true,event:t.event==='transition.finished'?'state.entered':t.event,exitTime:null};
  result.transitions.push({...base,to:animate?playId:t.to,emit:animate?'':t.emit});
  if(animate)result.transitions.push({id:`end:${t.id}`,name:`Finish ${t.name}`,from:playId,to:t.to,event:'always',exitTime:1,duration:0,conditions:[],emit:t.emit});
 }
 return normalizeAnimator(result,mediaStates);
}
const compare=(a,op,b)=>op==='fired'?a===true:op==='=='?a===b:op==='!='?a!==b:op==='>'?a>b:op==='>='?a>=b:op==='<'?a<b:a<=b;
export function clipProgress(time,clip,mode=clip.loop){const n=Math.max(0,time/clip.duration);return mode==='loop'?n%1:mode==='pingpong'?1-Math.abs(1-n%2):Math.min(1,n);}
const mix=(a,b,u)=>Object.fromEntries(Object.keys(IDENTITY_POSE).map(k=>[k,a[k]+(b[k]-a[k])*u]));
export class Animator{
 constructor(layer){this.layer=layer;this.config=layer.behavior;this.reset();}
 reset(){this.values=Object.fromEntries(this.config.parameters.map(p=>[p.id,p.default]));this.pose={...IDENTITY_POSE};this.stateId=this.config.initial;this.stateTime=0;this.mediaTime=0;this.active=null;this.entered=false;this.stopped=false;this.inbox=[];this.outbox=[];this.inside=new Map();this.revision=0;this.entryPose={...this.pose};this.mediaId=this.state?.mediaState||null;this.pose=this.sample();return this;}
 get state(){return this.config.states.find(s=>s.id===this.stateId);}
 get clip(){return this.config.clips.find(c=>c.id===this.state?.clip);}
 get visualStateId(){return this.state?.mediaState||this.mediaId||this.layer.states?.[0]?.id||'default';}
 get status(){return {state:this.stateId,stateName:this.state?.name||this.stateId,transition:this.active?.transition.id||null,transitionName:this.active?.transition.name||null,time:this.stateTime,normalizedTime:this.clip?this.stateTime/this.clip.duration:0,blend:this.active?Math.min(1,this.active.time/this.active.transition.duration):null,stopped:this.stopped,pose:{...this.pose},values:Object.fromEntries(this.config.parameters.map(p=>[p.name,this.values[p.id]]))};}
 parameter(name){return this.config.parameters.find(p=>p.id===name||p.name===name);}
 set(name,value){const p=this.parameter(name);if(!p)throw Error(`Unknown variable: ${name}`);if(p.type==='trigger')throw Error('Use fire() for a trigger.');if(p.type==='boolean'?typeof value!=='boolean':typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>1e9||p.type==='integer'&&!Number.isInteger(value))throw Error(`Invalid value for ${p.name}.`);this.values[p.id]=value;return this;}
 get(name){const p=this.parameter(name);if(!p)throw Error(`Unknown variable: ${name}`);return this.values[p.id];}
 fire(name){const p=this.parameter(name);if(p?.type!=='trigger')throw Error(`Unknown trigger: ${name}`);this.values[p.id]=true;return this;}
 resetTrigger(name){const p=this.parameter(name);if(p?.type!=='trigger')throw Error(`Unknown trigger: ${name}`);this.values[p.id]=false;}
 send(event,signal=''){if(this.inbox.length<64)this.inbox.push({event,signal});}
 distance(position){return position?Math.hypot(position.x-this.layer.x-this.pose.x,position.z-this.layer.z-this.pose.z):Infinity;}
 accepts(t){return t.enabled&&(t.from==='*'||t.from===this.stateId)&&(t.self||t.to!==this.stateId)&&(!this.active||this.active.transition.interruptible);}
 conditions(t){return t.conditions.every(c=>compare(this.values[c.parameter],c.operator,c.value));}
 exitReady(t){return t.exitTime===null||(this.clip?this.stateTime/this.clip.duration:this.stateTime)>=t.exitTime;}
 interact(position){if(this.stopped)return false;const t=this.config.transitions.find(t=>this.accepts(t)&&this.conditions(t)&&this.exitReady(t)&&t.event==='interact'&&this.distance(position)<=t.radius);if(!t)return false;this.begin(t);return true;}
 sample(){const clip=this.clip;if(!clip)return this.state?.hold?{...this.entryPose}:{...IDENTITY_POSE};return sampleTransition(clip,clipProgress(this.stateTime,clip,this.state.loop==='clip'?clip.loop:this.state.loop),this.state.relative?this.entryPose:undefined);}
 begin(t){
  for(const c of t.conditions)if(this.parameter(c.parameter)?.type==='trigger')this.values[c.parameter]=false;
  const source={pose:{...this.pose},state:this.state,clip:this.clip,time:this.stateTime,entry:{...this.entryPose}};
  if(t.to==='$exit'){this.stopped=true;this.active=null;if(t.emit)this.outbox.push(t.emit);this.revision++;return;}
  this.mediaId=this.visualStateId;this.stateId=t.to;this.entered=true;this.entryPose={...source.pose};this.stateTime=(this.clip?.duration||0)*t.offset;this.mediaTime=this.stateTime;this.active=t.duration>0?{transition:t,time:0,source}:null;this.pose=t.duration>0?source.pose:this.sample();this.revision++;
  if(t.emit)this.outbox.push(t.emit);
 }
 update(dt,position,{duration=Infinity,loop=true,ready=true}={}){
  if(!Number.isFinite(dt)||dt<0||!ready||this.stopped||!this.config.enabled)return;
  const delta=dt*(this.state?.speed??1);this.stateTime+=delta;this.mediaTime+=delta;
  let pose=this.sample();
  if(this.active){const a=this.active;a.time+=dt;a.source.time+=dt*(a.source.state?.speed??1);const source=a.source.clip?sampleTransition(a.source.clip,clipProgress(a.source.time,a.source.clip,a.source.state.loop==='clip'?a.source.clip.loop:a.source.state.loop),a.source.state.relative?a.source.entry:undefined):a.source.pose;
   // An interrupted blend starts from its visible snapshot; a normal blend keeps the source playing.
   pose=mix(a.source.snapshot?a.source.pose:source,pose,Math.min(1,a.time/a.transition.duration));if(a.time>=a.transition.duration)this.active=null;
  }
  this.pose=pose;
  const entered=this.entered&&!this.active;if(!this.active)this.entered=false;
  const events=this.inbox.splice(0),edges=new Map(),distance=this.distance(position);
  for(const t of this.config.transitions){if(!t.event.startsWith('proximity.'))continue;const previous=this.inside.get(t.id)||false,inside=distance<=t.radius*(previous?1.05:1);this.inside.set(t.id,inside);if(inside!==previous)edges.set(t.id,inside?'proximity.enter':'proximity.exit');}
  const t=this.config.transitions.find(t=>this.accepts(t)&&this.conditions(t)&&this.exitReady(t)&&(t.event==='always'||t.event==='state.entered'&&entered||t.event==='timer'&&this.stateTime>=t.delay||edges.get(t.id)===t.event||t.event==='animation.finished'&&!loop&&Number.isFinite(duration)&&this.mediaTime>=duration||events.some(e=>e.event===t.event&&(t.event!=='signal'||e.signal===t.signal))));
  // At most one transition per update: even immediate cycles cannot lock the render loop.
  if(t){const interrupted=!!this.active;this.begin(t);if(interrupted&&this.active)this.active.source.snapshot=true;}
 }
}
