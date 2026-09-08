import fs from 'node:fs/promises';
import path from 'node:path';
import * as THREE from 'three';
import {readGLB} from './gltf-node.mjs';
import {normalizeCharacter} from '../src/character-rig.js';
import {retargetMotionClip,sampleMotion} from '../src/motion-library.js';

// Times address the normalized local library, after its source-frame trimming.
const selection={
 idle:{source:'rohr-03-01_Standing_Looking_Around',start:1,end:8,yawDegrees:7.31,loop:true,seam:.6},
 walk:{source:'style-neutral_fw',start:98/30,end:179/30,yawDegrees:-5.51,loop:true,seam:.3},
 run:{source:'style-neutral_fr',start:2.4,end:3.2,yawDegrees:-10.65,loop:true,seam:.16},
 talk:{source:'rohr-03-02_Standing_Conversation_01',start:8.596810040346591,end:17.193620080693183,yawDegrees:78.52,loop:true,seam:.6},
 sitDown:{source:'rohr-01-12_Sit',start:6.3,end:9,yawDegrees:-51,loop:false},
 sit:{source:'rohr-01-12_Sit',start:9,end:14.4,yawDegrees:-51,loop:true,seam:.6},
 sitTalk:{source:'rohr-03-10_Sitting_Chair_Conversation_Gesturing',start:2,end:15,yawDegrees:3,loop:true,seam:.65},
 standUp:{source:'rohr-03-14_Sitting_Sofa_Stand_Wave_And_Walk',start:6.8,end:7.7,yawDegrees:0,loop:false},
};
const catalog=JSON.parse(await fs.readFile('assets/library/catalog.json','utf8'));
const sources=new Map();
for(const spec of Object.values(selection))if(!sources.has(spec.source)){
 const metaPath=`assets/library/clips/${spec.source}.json`;
 const meta=JSON.parse(await fs.readFile(metaPath,'utf8'));
 const bytes=await fs.readFile(path.join(path.dirname(metaPath),meta.data));
 const values=new Float32Array(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
 if(values.length!==meta.frameCount*meta.bones.length*7)throw Error(`Incomplete source ${spec.source}`);
 sources.set(spec.source,{...meta,values});
}

const smooth=t=>{const u=THREE.MathUtils.clamp(t,0,1);return u*u*(3-2*u);};
const hipTrack=clip=>clip.tracks.find(t=>t.name==='hip.position');
const firstPose=clip=>new Map(clip.tracks.map(t=>[t.name,Array.from(t.values.slice(0,t.getValueSize()))]));

// Correct only the tail of a loop. The last sample becomes the first sample;
// no frames are removed and a stride retains its captured duration.
function closeLoop(clip,window){
 const duration=clip.duration;
 for(const track of clip.tracks){
  const size=track.getValueSize(),last=track.times.length-1,values=track.values;
  if(track.ValueTypeName==='quaternion'){
   const first=new THREE.Quaternion().fromArray(values),end=new THREE.Quaternion().fromArray(values,last*size);
   const correction=first.clone().multiply(end.clone().invert());
   for(let i=0;i<=last;i++){
    const weight=smooth((track.times[i]-(duration-window))/window);
    if(!weight)continue;
    const q=new THREE.Quaternion().fromArray(values,i*size);
    q.premultiply(new THREE.Quaternion().slerp(correction,weight)).normalize().toArray(values,i*size);
   }
  }else{
   const first=Array.from(values.slice(0,size)),end=Array.from(values.slice(last*size));
   for(let i=0;i<=last;i++){
    const weight=smooth((track.times[i]-(duration-window))/window);
    for(let j=0;j<size;j++)values[i*size+j]+=weight*(first[j]-end[j]);
   }
  }
  // Avoid a float-time rounding remainder at the boundary.
  for(let j=0;j<size;j++)values[last*size+j]=values[j];
 }
}

function shiftHip(clip,delta){
 const track=hipTrack(clip);
 for(let i=0;i<track.values.length;i+=3)for(let j=0;j<3;j++)track.values[i+j]+=delta[j];
}

// Seating clips originate from different chairs. Translate their hip tracks to
// one seat anchor, retaining the captured small shifts around that position.
function alignSeat(clip,anchor){
 const current=hipTrack(clip).values;
 shiftHip(clip,anchor.map((v,i)=>v-current[i]));
}

function matchTransition(clip,startPose,endPose){
 const window=Math.min(.3,clip.duration*.3);
 for(const track of clip.tracks){
  const size=track.getValueSize(),last=track.times.length-1;
  const start=startPose.get(track.name),end=endPose.get(track.name);
  if(track.ValueTypeName==='quaternion'){
   for(let i=0;i<=last;i++){
    const t=track.times[i],q=new THREE.Quaternion().fromArray(track.values,i*size);
    if(t<window)q.slerp(new THREE.Quaternion().fromArray(start),1-smooth(t/window));
    if(t>clip.duration-window)q.slerp(new THREE.Quaternion().fromArray(end),smooth((t-clip.duration+window)/window));
    q.normalize().toArray(track.values,i*size);
   }
  }else{
   const rawStart=Array.from(track.values.slice(0,size)),rawEnd=Array.from(track.values.slice(last*size));
   for(let i=0;i<=last;i++){
    const weight=smooth(track.times[i]/clip.duration);
    for(let j=0;j<size;j++)track.values[i*size+j]+=(start[j]-rawStart[j])*(1-weight)+(end[j]-rawEnd[j])*weight;
   }
  }
  for(let j=0;j<size;j++){track.values[j]=start[j];track.values[last*size+j]=end[j];}
 }
}

await fs.mkdir('public/motions',{recursive:true});
const modelIds=process.argv.slice(2);
for(const id of modelIds.length?modelIds:['eric','carla','claudia','meshy']){
 if(!/^[a-z0-9-]+$/.test(id))throw Error('Invalid character ID');
 const model=(await readGLB(`public/models/${id}.glb`)).scene;
 normalizeCharacter(model);
 const hip=model.getObjectByName('hip');
 const parentWorld=hip.parent.matrixWorld.clone();
 const targetLeg=model.getObjectByName('upperleg_l').getWorldPosition(new THREE.Vector3()).distanceTo(model.getObjectByName('foot_l').getWorldPosition(new THREE.Vector3()));
 const clips=new Map();
 for(const [name,spec] of Object.entries(selection)){
  const rootMotion=name==='walk'||name==='run'?'linear':'anchored';
  const clip=retargetMotionClip(model,sources.get(spec.source),{start:spec.start,end:spec.end,rootMotion,fps:30,yaw:THREE.MathUtils.degToRad(spec.yawDegrees)});
  clip.name=name;clips.set(name,clip);
 }
 const seat=Array.from(hipTrack(clips.get('sit')).values.slice(0,3));
 alignSeat(clips.get('sitTalk'),seat);
 for(const [name,clip] of clips)if(selection[name].loop)closeLoop(clip,selection[name].seam);
 const idlePose=firstPose(clips.get('idle')),sitPose=firstPose(clips.get('sit'));
 matchTransition(clips.get('sitDown'),idlePose,sitPose);
 matchTransition(clips.get('standUp'),sitPose,idlePose);
 const report={model:id,organic:true,source:'Curated real-world captures: Anderson Rohr and Ian Mason 100STYLE',sources:catalog.sources,clips:{},notes:[
  'Constant world heading alignment; standing and seated takes preserve captured pelvis travel relative to their start. Gait clips remove only linear path travel and retain within-stride root sway.',
  'Loop tails are corrected to matching boundary poses without shortening the captured period; contact and velocity continuity still depend on runtime blending and foot correction.',
  'Sitting sources share a hip anchor. Sit/rise endpoints match the seated and idle clips; their different chair geometry remains an approximation.',
 ]};
 for(const [name,clip] of clips){
  if(!clip.validate()||clip.tracks.some(t=>!Array.from(t.values).every(Number.isFinite)))throw Error(`Invalid ${id} ${name}`);
  const spec=selection[name],entry=catalog.clips.find(c=>c.id===spec.source),track=hipTrack(clip);
  const worldAt=i=>new THREE.Vector3().fromArray(track.values,i).applyMatrix4(parentWorld).toArray();
  const motion=sources.get(spec.source),moving=name==='walk'||name==='run';
  const sourceLeg=new THREE.Vector3().fromArray(motion.bones[14].position).distanceTo(new THREE.Vector3().fromArray(motion.bones[16].position));
  const travel=sampleMotion(motion,spec.end)[0].position.clone().sub(sampleMotion(motion,spec.start)[0].position);
  travel.y=0;
  const rootSpeed=moving?travel.length()*targetLeg/sourceLeg/clip.duration:0;
  report.clips[name]={...spec,duration:clip.duration,hipStart:worldAt(0),hipEnd:worldAt(track.values.length-3),sourceName:entry?.name,sourceUrl:entry?.sourceUrl,license:entry?.license,rootMotion:moving?'linear':'anchored',rootSpeed};
 }
 const file=`public/motions/${id}-organic.json`;
 await fs.writeFile(file,JSON.stringify({clips:[...clips.values()].map(c=>THREE.AnimationClip.toJSON(c)),report}));
 console.log(`${id}: eight organic clips; seat ${report.clips.sit.hipStart.map(v=>v.toFixed(3)).join(', ')}; ${file}`);
}
