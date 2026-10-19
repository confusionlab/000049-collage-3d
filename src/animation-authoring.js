import {createClip} from './animator.js';
// The authoring model presents one animation per graph node. Runtime state IDs stay
// stable so existing transitions and saved controllers keep their meaning.
export function unifyAnimationNodes(behavior){
 const used=new Set(),originalClips=new Map(behavior.clips.map(clip=>[clip.id,structuredClone(clip)]));let changed=false;
 for(const state of behavior.states){
  let clip=behavior.clips.find(c=>c.id===state.clip);
  if(!clip||used.has(clip.id)){
   const id=crypto.randomUUID();clip=clip?{...structuredClone(originalClips.get(clip.id)||clip),id,name:state.name}:createClip(id,state.name);
   if(!state.clip&&state.hold)state.relative=true;
   behavior.clips.push(clip);state.clip=id;changed=true;
  }
  if(clip.name!==state.name){clip.name=state.name;changed=true;}
  if(state.loop&&state.loop!=='clip'){clip.loop=state.loop;state.loop='clip';changed=true;}
  used.add(clip.id);
 }
 for(const clip of behavior.clips)if(!used.has(clip.id)){behavior.states.push(animationNode(clip,behavior.states.length));changed=true;}
 return changed;
}
export function animationNode(clip,index=0){return {id:crypto.randomUUID(),name:clip.name,clip:clip.id,mediaState:null,speed:1,loop:'clip',hold:false,x:index%4*270,y:Math.floor(index/4)*150};}
export function renameAnimation(behavior,clipId,name){const clip=behavior.clips.find(c=>c.id===clipId);if(!clip)return;clip.name=name;for(const state of behavior.states)if(state.clip===clipId)state.name=name;}
export function deleteAnimation(behavior,clipId){
 if(behavior.clips.length<=1)return;
 const removed=new Set(behavior.states.filter(s=>s.clip===clipId).map(s=>s.id));behavior.clips=behavior.clips.filter(c=>c.id!==clipId);behavior.states=behavior.states.filter(s=>!removed.has(s.id));behavior.transitions=behavior.transitions.filter(t=>!removed.has(t.from)&&!removed.has(t.to));if(removed.has(behavior.initial))behavior.initial=behavior.states[0].id;
}

export function uniqueAnimationName(behavior){let index=1;while(behavior.clips.some(clip=>clip.name===`Animation ${index}`))index++;return `Animation ${index}`;}
