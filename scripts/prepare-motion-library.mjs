import fs from 'node:fs/promises';
import path from 'node:path';
import * as T from 'three';
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js';
import {BVHLoader} from 'three/addons/loaders/BVHLoader.js';

const output='assets/library';
const names=['hip','spine_01','spine_02','spine_03','neck','head','shoulder_l','upperarm_l','lowerarm_l','hand_l','shoulder_r','upperarm_r','lowerarm_r','hand_r','upperleg_l','lowerleg_l','foot_l','ball_l','upperleg_r','lowerleg_r','foot_r','ball_r'];
const parents=[-1,0,1,2,3,4,3,6,7,8,3,10,11,12,0,14,15,16,0,18,19,20];
const rokoko=['Hips','Spine1','Spine2','Spine4','Neck','Head','LeftShoulder','LeftArm','LeftForeArm','LeftHand','RightShoulder','RightArm','RightForeArm','RightHand','LeftThigh','LeftShin','LeftFoot','LeftToe','RightThigh','RightShin','RightFoot','RightToe'];
const style=['Hips','Chest','Chest2','Chest4','Neck','Head','LeftCollar','LeftShoulder','LeftElbow','LeftWrist','RightCollar','RightShoulder','RightElbow','RightWrist','LeftHip','LeftKnee','LeftAnkle','LeftToe','RightHip','RightKnee','RightAnkle','RightToe'];
const modes={FR:'Jog forward',FW:'Walk forward',BW:'Walk backward',SW:'Sidestep',ID:'Standing idle',TR1:'Starts, stops & turns',TR2:'Starts, stops & turns',TR3:'Starts, stops & turns'};
const licenses={rohr:{name:'Anderson Rohr project-use license',url:'https://andersonrohr.gumroad.com/l/mocap_pack1',credit:'Anderson Rohr',commercial:true,note:'Personal and commercial project use. No standalone redistribution, resale, or repackaging.'},style:{name:'CC BY 4.0',url:'https://www.ianxmason.com/100style/',credit:'The 100STYLE Dataset - Ian Mason',commercial:true,note:'Credit The 100STYLE Dataset - Ian Mason in creative and commercial work.'}};
await fs.mkdir(output+'/clips',{recursive:true});
const rohr=JSON.parse(await fs.readFile('assets/source/anderson-rohr/catalog.json','utf8'));
const entries=rohr.clips.map(c=>({id:'rohr-'+c.id,name:c.name,source:'rohr',category:c.category,featured:c.pack<=4,tags:c.tags,sourcePath:'assets/source/anderson-rohr/'+c.variants.find(v=>v.skeleton==='Rokoko_Default').path,originals:c.variants.map(v=>({label:v.skeleton,url:'/assets/source/anderson-rohr/'+v.path})),sourceUrl:rohr.packs.find(p=>p.id===c.pack).source_url,sourceFps:60,trimStart:.1,trimEnd:c.duration_seconds,license:licenses.rohr}));
const csv=(await fs.readFile('assets/source/100style/selected/Frame_Cuts.csv','utf8')).trim().split(/\r?\n/).map(l=>l.split(','));
const headers=csv.shift();const cuts=Object.fromEntries(csv.map(row=>[row[0],Object.fromEntries(headers.map((h,i)=>[h,row[i]]))]));
for(const file of (await fs.readdir('assets/source/100style/selected')).filter(f=>f.endsWith('.bvh')).sort()) {
 const [s,mode]=file.slice(0,-4).split('_'),cut=cuts[s];
 const label=s.replace(/([a-z])([A-Z])/g,'$1 $2');
 entries.push({id:'style-'+file.slice(0,-4).toLowerCase(),name:`${label} · ${modes[mode]}`,source:'style',category:mode==='ID'?'Waiting & standing':mode.startsWith('TR')?'Starts, stops & turns':'Walking & navigation',featured:true,tags:[label.toLowerCase(),mode==='ID'?'idle':mode.startsWith('TR')?'transition turning stop start':'walking',...(s.includes('Phone')?['phone']:[])],sourcePath:'assets/source/100style/selected/'+file,originals:[{label:'Original BVH',url:'/assets/source/100style/selected/'+file}],sourceUrl:licenses.style.url,sourceFps:60,trimStart:Number(cut[mode+'_START'])/60,trimEnd:Number(cut[mode+'_STOP'])/60,license:licenses.style});
}
const vec=new T.Vector3(),quat=new T.Quaternion();
let failures=[];
for(const [index,entry] of entries.entries()) {
 try {
  const cachedPath=`${output}/clips/${entry.id}.json`;
  if(!process.argv.includes('--force'))try{const cached=JSON.parse(await fs.readFile(cachedPath,'utf8'));if(Math.abs(cached.summary.trim.start-entry.trimStart)>1e-6)throw Error('Trim changed');Object.assign(entry,cached.summary);console.log('Cached',entry.id);continue;}catch{}
  let root,clip;
  if(entry.source==='rohr') {
   const buf=await fs.readFile(entry.sourcePath);
   const oldWarn=console.warn;console.warn=()=>{};
   try{root=new FBXLoader().parse(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength),'');}finally{console.warn=oldWarn;}
   clip=root.animations[0];
  }else{const bvh=new BVHLoader().parse(await fs.readFile(entry.sourcePath,'utf8'));root=new T.Group();root.add(bvh.skeleton.bones[0]);clip=bvh.clip;}
  root.updateMatrixWorld(true);
  const sourceNames=entry.source==='rohr'?rokoko:style;
  const bones=sourceNames.map(n=>{const b=root.getObjectByName(n);if(!b)throw Error('Missing bone '+n);return b;});
  const restPositions=bones.map(b=>b.getWorldPosition(new T.Vector3()));
  const up=restPositions[5].clone().sub(restPositions[0]).normalize();
  const align=new T.Quaternion().setFromUnitVectors(up,new T.Vector3(0,1,0));
  const forward=restPositions[17].clone().sub(restPositions[16]).applyQuaternion(align);forward.y=0;
  align.premultiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),-Math.atan2(forward.x,forward.z)));
  const aligned=restPositions.map(p=>p.clone().applyQuaternion(align));
  const floor=Math.min(aligned[17].y,aligned[21].y);
  const scale=1.65/(aligned[5].y-floor);
  const bind= bones.map((b,i)=>({name:names[i],parent:parents[i],position:aligned[i].clone().multiplyScalar(scale).add(new T.Vector3(0,-floor*scale,0)).toArray(),quaternion:b.getWorldQuaternion(new T.Quaternion()).premultiply(align).toArray()}));
  const start=Math.max(0,entry.trimStart),end=Math.min(clip.duration,entry.trimEnd);
  if(!Number.isFinite(start)||end-start<.1)throw Error('Invalid trim range');
  const duration=end-start,frameCount=Math.ceil(duration*30)+1,fps=(frameCount-1)/duration;
  const values=new Float32Array(frameCount*names.length*7),mixer=new T.AnimationMixer(root);
  const action=mixer.clipAction(clip);action.setLoop(T.LoopOnce,1);action.clampWhenFinished=true;action.play();
  let origin;
  let lowest=Infinity,highest=-Infinity,maxStep=0;const trajectory=[];
  for(let f=0;f<frameCount;f++) {
   mixer.setTime(start+f/fps);root.updateMatrixWorld(true);
   // BVH root translation already contains standing height; its zero-height
   // bind root is only a skeleton reference, not the recorded ground plane.
   if(!origin){origin=bones[0].getWorldPosition(new T.Vector3()).applyQuaternion(align).multiplyScalar(scale);origin.y=entry.source==='style'?0:floor*scale;}
   for(let b=0;b<bones.length;b++) {
    const offset=(f*bones.length+b)*7;
    bones[b].getWorldPosition(vec).applyQuaternion(align).multiplyScalar(scale).sub(origin);vec.toArray(values,offset);
    bones[b].getWorldQuaternion(quat).premultiply(align).normalize().toArray(values,offset+3);
    if(b===0){trajectory.push([vec.x,vec.z]);if(f)maxStep=Math.max(maxStep,Math.hypot(vec.x-values[offset-names.length*7],vec.z-values[offset-names.length*7+2]));}
    lowest=Math.min(lowest,vec.y);highest=Math.max(highest,vec.y);
   }
  }
  if(!values.every(Number.isFinite)||highest>4||lowest<-2)throw Error('Invalid normalized motion bounds '+lowest+' '+highest);
  const distance=trajectory.reduce((sum,p,i)=>i?sum+Math.hypot(p[0]-trajectory[i-1][0],p[1]-trajectory[i-1][1]):0,0);
  const summary={duration,frames:frameCount,fps,previewUrl:`/assets/library/clips/${entry.id}.json`,travelMeters:distance,quality:{finite:true,maxRootStepMeters:maxStep,review:maxStep>.3?'Check sudden root movement':'Automated checks passed'},normalization:{scale,up:'Y',forward:'Z',units:'meters'},trim:{start,end}};
  const metadata={format:'motion-library-v1',id:entry.id,bones:bind,frameCount,fps,duration,data:`${entry.id}.bin`,summary};
  await fs.writeFile(`${output}/clips/${entry.id}.bin`,Buffer.from(values.buffer));
  await fs.writeFile(cachedPath,JSON.stringify(metadata));Object.assign(entry,summary);
  mixer.stopAllAction();mixer.uncacheRoot(root);root.traverse(o=>{o.geometry?.dispose();if(Array.isArray(o.material))o.material.forEach(m=>m.dispose());else o.material?.dispose();});
  console.log(`${index+1}/${entries.length} ${entry.id} ${duration.toFixed(1)}s ${distance.toFixed(1)}m`);
 }catch(error){failures.push({id:entry.id,error:error.message});console.error('FAILED',entry.id,error.message);}
}
const valid=entries.filter(e=>e.previewUrl);const manifest={version:1,updated:new Date().toISOString(),sources:licenses,clips:valid,failures};
await fs.writeFile(output+'/catalog.json',JSON.stringify(manifest,null,2));
console.log('Prepared',valid.length,'clips;',failures.length,'failures');if(failures.length)process.exitCode=1;
