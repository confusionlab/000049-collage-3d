import {normalizeChromaKey} from './chroma-key.js';
export const localImage=src=>typeof src==='string'&&/^\/(?:images|worlds\/images)\/[A-Za-z0-9_.\/-]+$/.test(src)&&!src.includes('..');
const number=(v,fallback,min,max,label)=>{if(v===undefined)return fallback;if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error(`Invalid ${label}.`);return v;};
export function normalizeWorldMedia(value){
  if(!value||!['image','video','sequence'].includes(value.type))throw Error('Invalid visual source type.');
  if(value.type==='image'){
    if(!localImage(value.src))throw Error('Use an image imported into this project.');
    return {type:'image',src:value.src};
  }
  if(value.loop!==undefined&&typeof value.loop!=='boolean')throw Error('Invalid animation loop.');
  const common={type:value.type,fps:number(value.fps,6,.5,60,'frame rate'),loop:value.loop??true};
  if(value.type==='video'){
    if(typeof value.src!=='string'||!/^\/worlds\/media\/[a-f0-9]{64}\.(mp4|webm)$/.test(value.src)||!localImage(value.poster))throw Error('Use a video imported into this project.');
    return {...common,src:value.src,poster:value.poster,...(value.key===undefined?{}:{key:normalizeChromaKey(value.key)})};
  }
  if(!Array.isArray(value.frames)||value.frames.length<2||value.frames.length>600||!value.frames.every(localImage))throw Error('An image sequence needs 2–600 project images.');
  let bake;
  if(value.bake!==undefined){
    const source=normalizeWorldMedia({...value.bake,type:'video'});
    const resolution=number(value.bake.resolution,768,192,1536,'bake resolution');
    bake={src:source.src,poster:source.poster,key:normalizeChromaKey(value.bake.key),resolution,fps:number(value.bake.fps,common.fps,.5,60,'bake frame rate')};
  }
  return {...common,frames:[...value.frames],...(bake?{bake}:{})};
}
export function normalizeObjectStates(states){
  if(states===undefined)return undefined;
  if(!Array.isArray(states)||states.length<1||states.length>16)throw Error('An object needs 1–16 visual states.');
  const ids=new Set();
  return states.map((state,index)=>{
    if(!state||typeof state.id!=='string'||!state.id||state.id.length>128||ids.has(state.id))throw Error('Each visual state needs a unique identifier.');
    ids.add(state.id);
    if(state.trigger?.type!==(index===0?'default':'proximity'))throw Error('The first state must be the default; other states use proximity.');
    return {id:state.id,name:typeof state.name==='string'?state.name.slice(0,80):index?'Nearby':'Default',media:normalizeWorldMedia(state.media),
      trigger:index?{type:'proximity',radius:number(state.trigger.radius,5,.1,1000,'proximity radius')}:{type:'default'}};
  });
}
export const objectStates=layer=>layer.states||[{id:'default',name:'Default',media:{type:'image',src:layer.src},trigger:{type:'default'}}];
export const mediaPoster=media=>media.type==='sequence'?media.frames[0]:media.type==='video'?media.poster:media.src;
export function mediaSources(layer){return [...new Set([layer.src,...objectStates(layer).flatMap(s=>s.media.type==='sequence'?[...s.media.frames,...(s.media.bake?[s.media.bake.src,s.media.bake.poster]:[])]:s.media.type==='video'?[s.media.src,s.media.poster]:[s.media.src])])];}
export function remapMediaSources(layer,resolve){
  layer.src=resolve(layer.src);
  for(const state of layer.states||[]){const media=state.media;
    if(media.src)media.src=resolve(media.src);if(media.poster)media.poster=resolve(media.poster);
    if(media.frames)media.frames=media.frames.map(resolve);
    if(media.bake){media.bake.src=resolve(media.bake.src);media.bake.poster=resolve(media.bake.poster);}
  }
}
// Trigger selection and playback clocks are independent of source decoding.
// First matching proximity state wins; exit hysteresis prevents boundary flicker.
export class ObjectStatePlayback{
  constructor(){this.stateId=null;this.time=0;}
  update(states,dt,distance,{previewId=null}={}){
    const selected=previewId?states.find(s=>s.id===previewId):states.slice(1).find(s=>distance<=s.trigger.radius*(s.id===this.stateId?1.05:1));
    const state=selected||states[0];
    if(state.id!==this.stateId){this.stateId=state.id;this.time=0;}
    else this.time+=Math.max(0,Number.isFinite(dt)?dt:0);
    return state;
  }
  frame(media,duration){
    if(media.type==='image')return 0;
    const count=media.type==='sequence'?media.frames.length:Math.max(1,Math.ceil(duration*media.fps));
    const frame=Math.floor(this.time*media.fps+1e-8);
    return media.loop?frame%count:Math.min(count-1,frame);
  }
}
