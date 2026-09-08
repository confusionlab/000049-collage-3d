import {navigateWorkspace,onWorkspaceVisibility} from './workspace-bridge.js';
import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {normalizeCharacter} from './character-rig.js';
import {loadLibraryMotion,sampleMotion,blendPoses,createMotionRetargeter,retargetMotionClip} from './motion-library.js';
const $=s=>document.querySelector(s),stage=$('#stage');
const scene=new T.Scene();scene.background=new T.Color('#eee9df');scene.fog=new T.Fog('#eee9df',10,35);
const renderer=new T.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;stage.append(renderer.domElement);
const camera=new T.PerspectiveCamera(38,1,.05,100);camera.position.set(2.4,1.7,4.5);
const controls=new OrbitControls(camera,renderer.domElement);controls.target.set(0,.9,0);controls.enableDamping=true;
scene.add(new T.HemisphereLight(0xffffff,0x879174,2));const sun=new T.DirectionalLight(0xfff4de,3);sun.position.set(3,6,4);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);scene.add(sun);scene.add(sun.target);
const floor=new T.Mesh(new T.PlaneGeometry(100,100),new T.MeshStandardMaterial({color:'#e8e0d1',roughness:1}));floor.rotation.x=-Math.PI/2;floor.position.y=-.03;floor.receiveShadow=true;scene.add(floor);
const grid=new T.GridHelper(100,100,0xc6bba7,0xdbd2c1);grid.position.y=-.025;scene.add(grid);
const skeleton=new T.Group();scene.add(skeleton);const material=new T.MeshStandardMaterial({color:'#a08667',roughness:.75});
const joints=Array.from({length:22},()=>{const m=new T.Mesh(new T.SphereGeometry(.028,10,8),material);skeleton.add(m);return m;});
const links=Array.from({length:22},()=>{const m=new T.Mesh(new T.CylinderGeometry(.025,.025,1,8),material);skeleton.add(m);return m;});
const head=new T.Mesh(new T.SphereGeometry(.11,20,16),material);skeleton.add(head);
let workspaceVisible=true,loadingPrimary=true;
let model,bind,retarget,motion,second,entries=[],time=0,playing=true,weight=0,fade=null,requestId=0,bRequestId=0,abortA,abortB;
let favorites;try{favorites=new Set(JSON.parse(localStorage.getItem('motion-favorites')||'[]'));}catch{favorites=new Set();}
const cache=new Map();let previousHip=new T.Vector3();
function status(text){$('#load-state').textContent=text;}
function refreshMotionControls(){
 const blocked=loadingPrimary||!motion;
 for(const id of ['play','timeline','trim-in','trim-out','save-favorite','use-collage','blend-target','speed','loop','in-place'])$('#'+id).disabled=blocked;
 $('#export-clip').disabled=blocked||!model;
 for(const id of ['blend','transition','fade'])$('#'+id).disabled=blocked||!second;
 stage.setAttribute('aria-busy',String(loadingPrimary));
}
refreshMotionControls();
function restoreBind(){if(model&&bind){for(const [b,p,q] of bind){b.position.copy(p);b.quaternion.copy(q);}model.updateMatrixWorld(true);}}
const modelReady=new GLTFLoader().loadAsync('/models/eric.glb').then(g=>{model=g.scene;normalizeCharacter(model);model.traverse(o=>{if(o.isMesh){o.castShadow=true;o.frustumCulled=false;}});scene.add(model);bind=[];model.traverse(b=>{if(b.isBone)bind.push([b,b.position.clone(),b.quaternion.clone()]);});return model;}).catch(e=>{status('Character unavailable; skeleton preview active');$('#figure').value='skeleton';return null;});
async function acquire(entry,signal){if(cache.has(entry.id))return cache.get(entry.id);const result=await loadLibraryMotion(entry,{signal});cache.set(entry.id,result);if(cache.size>5)cache.delete(cache.keys().next().value);return result;}
function renderList(){const query=$('#search').value.toLowerCase().trim().split(/\s+/),source=$('#source').value,collection=$('#collection').value,category=$('#category').value;
 const filtered=entries.filter(e=>(!source||e.source===source)&&(!category||e.category===category)&&(collection!=='everyday'||e.featured)&&(collection!=='favorites'||favorites.has(e.id))&&query.every(q=>(e.name+' '+e.tags.join(' ')+' '+e.category).toLowerCase().includes(q)));
 $('#count').textContent=`${filtered.length} of ${entries.length} captures`;$('#clips').replaceChildren();
 for(const e of filtered){const b=document.createElement('button');b.className='clip'+(motion?.id===e.id?' selected':'');b.setAttribute('role','listitem');b.setAttribute('aria-label',e.name);b.setAttribute('aria-current',motion?.id===e.id?'true':'false');const title=document.createElement('strong');title.textContent=(favorites.has(e.id)?'★ ':'')+e.name;const meta=document.createElement('span');meta.textContent=`${e.source==='style'?'100STYLE':'Rohr'} · ${e.duration.toFixed(1)} sec · ${e.category}`;b.append(title,meta);b.addEventListener('click',()=>selectMotion(e));$('#clips').append(b);}
 if(!filtered.length){const p=document.createElement('p');p.textContent='No captures match these filters.';$('#clips').append(p);}
}
function updateDetails(entry){$('#details').replaceChildren();const strong=document.createElement('strong');strong.textContent=entry.category+' · '+entry.duration.toFixed(1)+' sec · '+entry.travelMeters.toFixed(1)+' m captured travel';const p=document.createElement('p');p.textContent=entry.license.credit+' — '+entry.license.note;const trim=document.createElement('p');trim.textContent=`Prepared at 30 fps from ${entry.sourceFps} fps originals. Source interval ${entry.trim.start.toFixed(2)}–${entry.trim.end.toFixed(2)} seconds. ${entry.quality.review}. Retargeting is experimental; inspect feet and hands before production use.`;strong.title=trim.textContent;$('#details').append(strong,p);for(const raw of entry.originals){const a=document.createElement('a');a.href=raw.url;a.download='';a.textContent=raw.label+' ↓';$('#details').append(a);}const a=document.createElement('a');a.href=entry.sourceUrl;a.target='_blank';a.rel='noopener';a.textContent='Source & license ↗';$('#details').append(a);}
async function selectMotion(entry){
 const id=++requestId;abortA?.abort();abortA=new AbortController();
 abortB?.abort();bRequestId++;
 loadingPrimary=true;refreshMotionControls();status('Loading '+entry.name+'…');
 try{
  const loaded=await acquire(entry,abortA.signal);await modelReady;if(id!==requestId)return;
  let nextRetarget;
  if(model){restoreBind();nextRetarget=createMotionRetargeter(model,loaded);}
  motion=loaded;retarget=nextRetarget;time=0;fade=null;second=null;weight=0;
  $('#blend').value=0;$('#blend-value').value='0%';$('#blend-target').value='';
  $('#trim-in').value='0';$('#trim-out').value=motion.duration.toFixed(3);$('#trim-out').max=motion.duration;$('#trim-in').max=motion.duration;$('#timeline').max=motion.duration;
  $('#clip-title').textContent=entry.name;$('#save-favorite').textContent=favorites.has(entry.id)?'★ Favorite':'☆ Favorite';
  updateDetails(entry);renderList();resetView();status('Ready');history.replaceState(null,'','#'+entry.id);
 }catch(error){
  if(id===requestId&&error.name!=='AbortError')status('Could not load '+entry.name+(motion?'; '+$('#clip-title').textContent+' remains selected.':': '+error.message));
 }finally{
  // A superseded request must never re-enable controls for a newer pending clip.
  if(id===requestId){loadingPrimary=false;refreshMotionControls();}
 }
}
$('#blend-target').addEventListener('change',async e=>{
 if(loadingPrimary||!motion)return;
 const id=++bRequestId;abortB?.abort();abortB=new AbortController();second=null;weight=0;fade=null;
 $('#blend').value=0;$('#blend-value').value='0%';refreshMotionControls();if(!e.target.value)return;
 status('Loading second capture…');
 try{const loaded=await acquire(entries.find(x=>x.id===e.target.value),abortB.signal);if(id!==bRequestId)return;second=loaded;status('Blend ready');}
 catch(error){if(id===bRequestId&&error.name!=='AbortError')status(error.message);}
 finally{if(id===bRequestId)refreshMotionControls();}
});
function bounds(){if(!motion)return [0,1];const start=T.MathUtils.clamp(Number($('#trim-in').value)||0,0,motion.duration-.01),end=T.MathUtils.clamp(Number($('#trim-out').value)||motion.duration,start+.01,motion.duration);return [start,end];}
function resetView(){let hip=new T.Vector3(0,1,0);if(motion){const pose=sampleMotion(motion,time,{inPlace:$('#in-place').checked});hip=pose[0].position;if(model&&retarget&&$('#figure').value!=='skeleton'){retarget.apply(pose);hip=model.getObjectByName('hip').getWorldPosition(new T.Vector3());}}controls.target.set(hip.x,.9,hip.z);camera.position.set(hip.x+2.4,1.7,hip.z+4.5);previousHip.set(hip.x,0,hip.z);controls.update();}
$('#reset-view').onclick=resetView;$('#in-place').onchange=resetView;
$('#play').onclick=()=>{playing=!playing;$('#play').textContent=playing?'Pause':'Play';};
$('#timeline').oninput=e=>{time=Number(e.target.value);playing=false;$('#play').textContent='Play';};
for(const id of ['trim-in','trim-out'])$('#'+id).onchange=()=>{const [start,end]=bounds();$('#trim-in').value=start;$('#trim-out').value=end;time=T.MathUtils.clamp(time,start,end);};
$('#blend').oninput=e=>{if(!second){e.target.value=0;return;}weight=Number(e.target.value);fade=null;$('#blend-value').value=Math.round(weight*100)+'%';};
$('#transition').onclick=()=>{if(!second){status('Choose a second motion first');return;}fade={from:weight,elapsed:0,duration:Math.max(.1,Number($('#fade').value)||1)};playing=true;$('#play').textContent='Pause';};
$('#save-favorite').onclick=()=>{if(loadingPrimary||!motion)return;favorites.has(motion.id)?favorites.delete(motion.id):favorites.add(motion.id);localStorage.setItem('motion-favorites',JSON.stringify([...favorites]));$('#save-favorite').textContent=favorites.has(motion.id)?'★ Favorite':'☆ Favorite';renderList();};
function saveJSON(value,name){const url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('#export-clip').onclick=()=>{if(loadingPrimary||!motion||!model)return;try{const [start,end]=bounds();restoreBind();const clip=retargetMotionClip(model,motion,{start,end,inPlace:$('#in-place').checked});saveJSON({clips:[T.AnimationClip.toJSON(clip)],provenance:motion.entry,notes:'Retargeted to normalized Renderpeople Eric. Source license applies.'},motion.id+'-eric.json');status('Three.js clip exported');}catch(e){status(e.message);}};
$('#use-collage').onclick=()=>{if(loadingPrimary||!motion)return;const [start,end]=bounds();navigateWorkspace('stage',{motion:motion.id,in:start,out:end});};
for(const selector of ['#search','#source','#collection','#category'])$(selector).addEventListener(selector==='#search'?'input':'change',renderList);
function resize(){const {width,height}=stage.getBoundingClientRect();if(!width||!height)return;renderer.setSize(width,height);camera.aspect=width/height;camera.updateProjectionMatrix();}
new ResizeObserver(resize).observe(stage);
$('.stage-link').onclick=e=>{e.preventDefault();navigateWorkspace('stage');};
const clock=new T.Clock();function animate(){
 if(!workspaceVisible)return;
 const dt=Math.min(clock.getDelta(),.05);
 if(motion&&!loadingPrimary){const [start,end]=bounds();if(playing){time+=dt*Number($('#speed').value);if(time>end){if($('#loop').checked)time=start+(time-start)%(end-start);else{time=end;playing=false;$('#play').textContent='Play';}}if(time<start)time=start;}
 if(fade&&playing){fade.elapsed+=dt;const p=T.MathUtils.clamp(fade.elapsed/fade.duration,0,1);weight=T.MathUtils.lerp(fade.from,1,p*p*(3-2*p));$('#blend').value=weight;$('#blend-value').value=Math.round(weight*100)+'%';if(p===1)fade=null;}
 let pose=sampleMotion(motion,time,{inPlace:$('#in-place').checked});
 if(second&&weight>0){const b=sampleMotion(second,(time-start)/(end-start)*second.duration,{inPlace:$('#in-place').checked});for(let i=0;i<b.length;i++)b[i].quaternion.multiply(new T.Quaternion().fromArray(second.bones[i].quaternion).invert()).multiply(new T.Quaternion().fromArray(motion.bones[i].quaternion));pose=blendPoses(pose,b,weight);}
 skeleton.visible=$('#figure').value==='skeleton'||!model;if(model){model.visible=!skeleton.visible;retarget?.apply(pose);}
 if(skeleton.visible){pose.forEach((p,i)=>{joints[i].position.copy(p.position);const parent=motion.bones[i].parent;links[i].visible=parent>=0;if(parent>=0){const a=pose[parent].position,d=p.position.clone().sub(a);links[i].position.copy(a).addScaledVector(d,.5);links[i].scale.y=d.length();links[i].quaternion.setFromUnitVectors(new T.Vector3(0,1,0),d.normalize());}});head.position.copy(pose[5].position).add(new T.Vector3(0,.075,0));}
 const hip=model&&!skeleton.visible?model.getObjectByName('hip').getWorldPosition(new T.Vector3()):pose[0].position.clone();hip.y=0;if($('#follow').checked){const delta=hip.clone().sub(previousHip);camera.position.add(delta);controls.target.add(delta);}previousHip.copy(hip);floor.position.x=hip.x;floor.position.z=hip.z;sun.position.set(hip.x+3,6,hip.z+4);sun.target.position.copy(hip);$('#timeline').value=time;$('#time').value=time.toFixed(1)+' / '+motion.duration.toFixed(1)+'s';}
 controls.update();renderer.render(scene,camera);
}
onWorkspaceVisibility(visible=>{workspaceVisible=visible;clock.getDelta();renderer.setAnimationLoop(visible?animate:null);if(visible)requestAnimationFrame(resize);});
window.__motionLab={get motion(){return motion},get second(){return second},get weight(){return weight},get time(){return time},get model(){return model},get entries(){return entries},renderer,scene};
async function initialize(){try{const response=await fetch('/assets/library/catalog.json');if(!response.ok)throw Error('Build the local library first');const catalog=await response.json();entries=catalog.clips;for(const category of [...new Set(entries.map(e=>e.category))].sort()){const o=document.createElement('option');o.value=o.textContent=category;$('#category').append(o);}for(const entry of entries){const o=document.createElement('option');o.value=entry.id;o.textContent=entry.name;$('#blend-target').append(o);}renderList();const selected=entries.find(e=>e.id===location.hash.slice(1))||entries.find(e=>e.id==='style-neutral_fw')||entries[0];if(selected)await selectMotion(selected);else{loadingPrimary=false;refreshMotionControls();status('No captures available');}}catch(e){loadingPrimary=false;refreshMotionControls();status(e.message);}}
initialize();
