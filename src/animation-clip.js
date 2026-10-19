// Shared pose sampling for the editor and runtime. Positions and handles are local offsets.
export const IDENTITY_POSE=Object.freeze({x:0,z:0,rotation:0,scale:1,opacity:1});
export const easeTime=(t,easing)=>easing==='smooth'?t*t*(3-2*t):easing==='ease-in'?t*t:easing==='ease-out'?1-(1-t)**2:t;
function spline(a,b,c,d,t){return .5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t*t*t);}
export function pathHandle(transition,index,side){
 const keys=transition.keys,key=keys[index];
 if(transition.path==='bezier'&&key[side])return {...key[side]};
 const previous=keys[Math.max(0,index-1)],next=keys[Math.min(keys.length-1,index+1)];
 if(transition.path==='smooth'){const sign=side==='in'?-1:1;return {x:sign*(next.x-previous.x)/6,z:sign*(next.z-previous.z)/6};}
 const neighbor=side==='in'?previous:next;return {x:(neighbor.x-key.x)/3,z:(neighbor.z-key.z)/3};
}
export function makeBezier(transition){
 const handles=transition.keys.map((key,index)=>({in:pathHandle(transition,index,'in'),out:pathHandle(transition,index,'out')}));
 transition.keys.forEach((key,index)=>Object.assign(key,handles[index]));transition.path='bezier';
}
export function insertTransitionKey(transition,key){
 const keys=transition.keys,index=keys.findIndex(k=>k.t>key.t)-1;
 if(transition.path==='bezier'&&index>=0&&index<keys.length-1){
  const a=keys[index],b=keys[index+1],out=pathHandle(transition,index,'out'),incoming=pathHandle(transition,index+1,'in'),u=easeTime((key.t-a.t)/(b.t-a.t),transition.easing);
  const mix=(p,q)=>({x:p.x+(q.x-p.x)*u,z:p.z+(q.z-p.z)*u}),relative=(p,q)=>({x:p.x-q.x,z:p.z-q.z});
  const c1={x:a.x+out.x,z:a.z+out.z},c2={x:b.x+incoming.x,z:b.z+incoming.z};
  const q0=mix(a,c1),q1=mix(c1,c2),q2=mix(c2,b),r0=mix(q0,q1),r1=mix(q1,q2),point=mix(r0,r1);
  a.out=relative(q0,a);b.in=relative(q2,b);key.in=relative(r0,point);key.out=relative(r1,point);
 }
 keys.push(key);keys.sort((a,b)=>a.t-b.t);
}
const cubic=(a,b,c,d,t)=>{const v=1-t;return v*v*v*a+3*v*v*t*b+3*v*t*t*c+t*t*t*d;};
export function sampleTransition(transition,progress,start){
 const u=Math.max(0,Math.min(1,progress)),keys=transition.keys;
 let index=keys.findIndex(k=>k.t>=u)-1;index=Math.max(0,index);if(u>=1)index=keys.length-2;
 const a=keys[index],b=keys[index+1],t=easeTime(Math.max(0,Math.min(1,(u-a.t)/(b.t-a.t))),transition.easing),pose={...(start||IDENTITY_POSE)};
 for(const channel of transition.channels){for(const prop of channel==='position'?['x','z']:[channel]){
  let value=channel==='position'&&transition.path==='bezier'?cubic(a[prop],a[prop]+pathHandle(transition,index,'out')[prop],b[prop]+pathHandle(transition,index+1,'in')[prop],b[prop],t):channel==='position'&&transition.path==='smooth'?spline(keys[Math.max(0,index-1)][prop],a[prop],b[prop],keys[Math.min(keys.length-1,index+2)][prop],t):a[prop]+(b[prop]-a[prop])*t;
  // Match the actual starting pose, even when an authored transition is reused.
  if(start)value+=(start[prop]-keys[0][prop])*(1-easeTime(u,transition.easing));
  pose[prop]=prop==='opacity'?Math.max(0,Math.min(1,value)):prop==='scale'?Math.max(.01,value):value;
 }}return pose;
}
export function transformedObject(layer,pose=IDENTITY_POSE){return {...layer,x:layer.x+pose.x,z:layer.z+pose.z,width:layer.width*pose.scale,rotation:(layer.rotation||0)+pose.rotation,opacity:pose.opacity};}
