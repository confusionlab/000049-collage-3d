import {createAnimationInspector} from './animation-inspector.js';
import {createAnimationAPI} from './animation-api.js';
import {flatAttentionPosition} from './flat-attention.js';
import {CameraReturn} from './camera-return.js';
import {createPerformanceMonitor} from './performance-monitor.js';
import {AttentionTargets} from './attention-targets.js';
import {IdleFacing} from './idle-facing.js';
import {createColorGrade} from './color-grading.js';
import DEFAULT_SETTINGS from './default-settings.json';
import {validateSettings} from './settings-document.js';
import {navigateWorkspace,onWorkspaceVisibility,onWorkspaceCommand,reportWorkspaceState} from './workspace-bridge.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MotionController } from './motion-controller.js';
import { normalizeCharacter } from './character-rig.js';
import { loadLibraryMotion, retargetMotionClip } from './motion-library.js';

const captureParams = new URLSearchParams(location.search);
const flatMode=captureParams.get('world')!=='3d';
const capturePromise = captureParams.has('motion') ? fetch('/assets/library/catalog.json').then(r => r.json()).then(c => {
  const entry = c.clips.find(e => e.id === captureParams.get('motion'));
  if (!entry) throw new Error('Capture not found in local library');
  return loadLibraryMotion(entry);
}).then(motion => ({motion}), error => ({error})) : Promise.resolve({});
import { createPaperWorld } from './paper-world.js';
import { createCourtyard } from './courtyard.js';
import { FlatWorld } from './flat-world.js';
import {loadWorld,WORLD_STORAGE_KEY} from './world-document.js';
import { WorldNavigation } from './world-navigation.js';
import { AnalogCamera } from './analog-camera.js';
import { CaptureCadence } from './cut-contour.js';
import { MotionActivity, adaptiveCaptureRate } from './adaptive-capture.js';
import { PoseHistory } from './pose-history.js';

const motionActivity = new MotionActivity();
let captureBaseFps=DEFAULT_SETTINGS.capture.fps, adaptiveEnabled=DEFAULT_SETTINGS.capture.adaptive, minimumFps=DEFAULT_SETTINGS.capture.minFps, maximumFps=DEFAULT_SETTINGS.capture.maxFps, movementThreshold=DEFAULT_SETTINGS.capture.threshold, poseHistory, wasMoving=false;
const activityPoint=new THREE.Vector3(),activityRotation=new THREE.Quaternion();
const activityBones=['hip','spine_03','head','hand_l','hand_r','foot_l','foot_r'];
import './style.css';

const viewport = document.querySelector('#viewport');
const loading = document.querySelector('#loading');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#a5a398');
scene.fog = new THREE.Fog('#a5a398', 9, 23);
const renderer = new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const attentionTargets=new AttentionTargets(),authoredAttentionIds=new Set();
const attentionMarkers=new THREE.Group();scene.add(attentionMarkers);
window.collageAttention={set:(id,options)=>attentionTargets.set(id,options),remove:id=>attentionTargets.remove(id),clear:()=>attentionTargets.clear()};
const actor = new THREE.Group();
scene.add(actor);
const navigation = new WorldNavigation(actor,{maxRadius:flatMode?2000:30});
const idleFacing=new IdleFacing(actor);
const followCenter = new THREE.Vector3();
const camera = new THREE.PerspectiveCamera(38, 1, .05, 70);
const photo = new AnalogCamera(renderer, scene, camera);
photo.settings={...DEFAULT_SETTINGS.photo};
photo.colorGrade=structuredClone(DEFAULT_SETTINGS.grade);
const cadence = new CaptureCadence(6);
renderer.domElement.className='world-layer';

photo.canvas.className='photo-layer';
photo.worldSpace=true;
const flatCanvas=document.createElement('canvas'),flatFigure=document.createElement('canvas');
flatCanvas.className='world-layer';flatFigure.className='photo-layer';

const flatWorld=flatMode?new FlatWorld(flatCanvas):null;
const flatContext=flatMode?flatFigure.getContext('2d'):null;
const inputCanvas=flatMode?flatFigure:photo.canvas;
if(flatMode)viewport.append(flatCanvas,flatFigure);
else viewport.append(renderer.domElement,photo.canvas);
const controls = new OrbitControls(camera, photo.canvas);
controls.enabled=!flatMode;
controls.enableDamping = true;
controls.minDistance = 2;
controls.minAzimuthAngle = -Infinity;controls.maxAzimuthAngle = Infinity;
controls.minPolarAngle = .4;
controls.maxDistance = 20;
controls.maxPolarAngle = Math.PI * .48;
controls.target.set(0, .94, 0);
const cameraReturn=new CameraReturn({flatWorld,camera,controls,followCenter,defaultZoom:DEFAULT_SETTINGS.camera?.zoom??1});
function resetCamera() {
  cameraReturn.cancel();
  // Clear any remaining orbit/pan momentum before restoring the framing.
  const damping=controls.enableDamping;
  controls.enableDamping=false;controls.update();
  camera.position.copy(actor.position).add(flatMode?new THREE.Vector3(.35,1.55,5.6):new THREE.Vector3(1.2,3.2,8));
  controls.target.copy(actor.position).y=.94;followCenter.copy(actor.position);
  camera.zoom=flatMode?1:cameraReturn.defaultZoom;camera.updateProjectionMatrix();
  if(flatWorld){flatWorld.pan.set(0,0);flatWorld.zoom=cameraReturn.defaultZoom;flatWorld.cameraCenter.set(actor.position.x,actor.position.z);}
  controls.update();controls.enableDamping=damping;cadence.initial=true;
}
resetCamera();

const pmrem = new THREE.PMREMGenerator(renderer);
const room = new RoomEnvironment();
const environment = pmrem.fromScene(room, .04);
scene.environment = environment.texture;
scene.environmentIntensity = .35;
room.dispose();
pmrem.dispose();
scene.add(new THREE.HemisphereLight('#ffffff', '#77715f', .95));
const key = new THREE.DirectionalLight('#fff1d7', 2.1);
key.position.set(-3, 6, 5);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, {left:-3, right:3, top:3, bottom:-3, near:.5, far:15});
key.shadow.bias = -.0002;
key.shadow.normalBias = .015;
key.shadow.radius = 3;
scene.add(key);
const fill = new THREE.DirectionalLight('#d8e3ff', .65);
fill.position.set(3, 2, -2);
scene.add(fill);
let paperWorld,privateEnvironment,privateFloor;
window.collageAnimation=createAnimationAPI(()=> (flatMode?flatWorld:paperWorld)?.animationControllers()||[]);
createAnimationInspector(document.querySelector('#inspector-scene'),window.collageAnimation);
const worldReady=flatMode?(async()=>{
  privateFloor=new THREE.Mesh(new THREE.PlaneGeometry(100,100),new THREE.MeshStandardMaterial({color:'#d8d1c2',roughness:1}));
  privateFloor.rotation.x=-Math.PI/2;privateFloor.position.y=-.008;privateFloor.receiveShadow=true;scene.add(privateFloor);
  privateEnvironment=await createCourtyard(scene,privateFloor);
  await flatWorld.ready;
  const world=await loadWorld();await flatWorld.setDocument(world);syncAttentionTargets(world);
  actor.position.set(world.spawn.x,0,world.spawn.z);resetCamera();
})():createPaperWorld(scene).then(async world=>{paperWorld=world;const saved=await loadWorld();await paperWorld.setDocument(saved);syncAttentionTargets(saved);});
scene.add(key.target);

// The stool is fitted to each character's seated pelvis height.
const chair = new THREE.Group();
const chairMaterials = [new THREE.MeshStandardMaterial({color:'#717665',roughness:.85,transparent:true}), new THREE.MeshStandardMaterial({color:'#41493c',metalness:.25,roughness:.55,transparent:true})];
function configureChair(hip) {
  for(const child of [...chair.children]) { child.geometry.dispose(); chair.remove(child); }
  const seatY = hip[1] - .09;
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(.25,.25,.055,48),chairMaterials[0]);
  seat.position.set(hip[0], seatY - .0275, hip[2] - .025);
  chair.add(seat);
  for(const x of [-.16,.16]) for(const z of [-.16,.16]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(.018,.023,seatY-.05,12),chairMaterials[1]);
    leg.position.set(hip[0]+x,(seatY-.05)/2,hip[2]-.025+z);
    chair.add(leg);
  }
  chair.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});
}
actor.add(chair);
const loader = new GLTFLoader();
let model, layers, skeleton, catalog, requested = 0, freeMovement = false;
let selectedCapture,retargetBindPose=[],pendingWorkspaceCommand=null,motionRequest=0,motionLoadError='';
let paused = false;
const play = document.querySelector('#play');
function updatePlayLabel() { play.textContent = paused ? '▷ Resume motion' : 'Ⅱ Pause motion'; play.setAttribute('data-active', String(paused)); }
updatePlayLabel();

function disposeModel(object) {
  const textures = new Set(), materials = new Set(), skeletons = new Set();
  object.traverse(o => {
    if (!o.isMesh) return;
    o.geometry.dispose();
    if (o.skeleton) skeletons.add(o.skeleton);
    for (const material of Array.isArray(o.material) ? o.material : [o.material]) {
      materials.add(material);
      Object.values(material).forEach(value => { if (value?.isTexture) textures.add(value); });
    }
  });
  textures.forEach(t=>t.dispose()); materials.forEach(m=>m.dispose()); skeletons.forEach(s=>s.dispose());
}

async function selectModel(id) {
  const ticket = ++requested;
  loading.hidden = false;
  loading.textContent = 'Preparing ' + id[0].toUpperCase() + id.slice(1) + '…';
  try {
    const entry = catalog.find(item => item.id === id);
    const [gltf, motionData, loadedCapture] = await Promise.all([loader.loadAsync(entry.url), fetch(`/motions/${id}-organic.json`).then(r => {if(!r.ok)throw new Error('Motion data missing');return r.json();}), capturePromise]);
    const capture=selectedCapture??loadedCapture;
    if (capture.error) { disposeModel(gltf.scene); throw capture.error; }
    if (ticket !== requested) { disposeModel(gltf.scene); return; }
    const previousMotion = layers?.desired || 'idle';
    if (model) { layers.dispose(); actor.remove(model); scene.remove(skeleton); skeleton.dispose(); disposeModel(model); }
    model = gltf.scene;
    scene.add(model);
    model.updateMatrixWorld(true);
    normalizeCharacter(model);
    model.traverse(o => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
        if (o.material.map) o.material.map.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
      }
    });
    const capturedClip = capture.motion ? retargetMotionClip(model, capture.motion, {
      start: Number(captureParams.get('in')) || 0,
      end: Number(captureParams.get('out')) || capture.motion.duration,
      inPlace: true,
    }) : null;
    retargetBindPose=[];model.traverse(bone=>{if(bone.isBone)retargetBindPose.push({bone,position:bone.position.clone(),quaternion:bone.quaternion.clone()});});
    layers = new MotionController(model, motionData);
    navigation.walkSpeed=motionData.report.clips.walk.rootSpeed || .94;
    actor.add(model);
    navigation.cancel();idleFacing.reset();
    motionActivity.reset();
    photo.edgeMotion.reset();
    wasMoving=false;
    poseHistory = new PoseHistory(model, {
      extraObjects:[actor],
      getExtra:()=>layers.chairAmount,
      setExtra:amount=>{chair.visible=amount>.01;chairMaterials.forEach(m=>{m.opacity=amount;});},
    });
    layers.speed = Number(document.querySelector('#tempo').value);
    layers.setAutomatic(document.querySelector('#automatic').checked);
    layers.setMotion(previousMotion, false);
    if (capturedClip) {
      layers.playCapture(capturedClip, capture.motion.entry.name);
      document.querySelector('#automatic').checked = false;
    }
    configureChair(motionData.report.clips.sit.hipStart);
    for (const id of ['breath','gaze','posture']) layers.weights[id] = Number(document.getElementById(id).value);
    if(layers.attention){layers.attention.torsoFollow=Number(document.querySelector('#torsoFollow').value);layers.attention.frequency=Number(document.querySelector('#lookFrequency').value);}
    layers.restPose = document.querySelector('#rest').checked;
    skeleton = new THREE.SkeletonHelper(model);
    skeleton.material.depthTest = false;
    skeleton.material.transparent = true;
    skeleton.material.opacity = .7;
    skeleton.visible = document.querySelector('#skeleton').checked;
    scene.add(skeleton);
    photo.subjects = [actor];
    cadence.initial = true;
    document.querySelectorAll('[data-model]').forEach(button => {
      const selected = button.dataset.model === id;
      button.classList.toggle('selected', selected);
      button.setAttribute('data-active', String(selected));
    });
    loading.hidden = true;
    if(pendingWorkspaceCommand)applyWorkspaceMotion();
    window.__study = {model, layers, renderer, scene, entry, skeleton, camera, controls, chair, photo, cadence};
  } catch (error) {
    if (ticket !== requested) return;
    console.error(error);
    loading.textContent = 'Could not load the model. Check that the GLB assets have been prepared, then reload.';
  }
}

document.querySelectorAll('[data-model]').forEach(button => button.addEventListener('click', () => { if (catalog) selectModel(button.dataset.model); }));
for (const id of ['breath','gaze','posture']) {
  document.getElementById(id).addEventListener('input', event => {
    const value = Number(event.target.value);
    document.querySelector(`output[for="${id}"]`).value = value.toFixed(2);
    if (layers) layers.weights[id] = value;
  });
}
for(const id of ['torsoFollow','lookFrequency'])document.getElementById(id).addEventListener('input',event=>{
  const value=Number(event.target.value);document.querySelector(`output[for="${id}"]`).value=Math.round(value*100)+'%';
  if(layers?.attention)layers.attention[id==='torsoFollow'?'torsoFollow':'frequency']=value;
  cadence.initial=true;
});
document.querySelector('#faceThreshold').addEventListener('input',event=>{
  idleFacing.threshold=Number(event.target.value);
  document.querySelector('output[for="faceThreshold"]').value=idleFacing.threshold.toFixed(2);
  cadence.initial=true;
});
function updateMotionUI() {
  refreshDefaultsState();
  document.querySelector('#motion-status').textContent = motionLoadError||layers.status;
  document.querySelectorAll('[data-motion]').forEach(button=>{
    const selected=button.dataset.motion===layers.desired;
    button.classList.toggle('selected',selected);button.setAttribute('data-active',String(selected));
  });
  for(const name of ['idle','walk','run','talk','sit']) {
    let weight=layers.motionWeights[name];
    if(name==='sit')weight+=layers.motionWeights.sitDown+layers.motionWeights.standUp+layers.motionWeights.sitTalk;
    document.querySelector(`[data-weight="${name}"]`).style.setProperty('--weight',`${weight*100}%`);
  }
}
document.querySelectorAll('[data-motion]').forEach(button=>button.addEventListener('click',()=>{
  if(!layers)return;
  navigation.cancel();
  if(['walk','run'].includes(button.dataset.motion))freeMovement=true;
  layers.setMotion(button.dataset.motion);
  document.querySelector('#automatic').checked=false;
  document.querySelector('#rest').checked=false;layers.restPose=false;
}));
document.querySelector('#automatic').addEventListener('change',e=>{navigation.cancel();layers?.setAutomatic(e.target.checked);});
document.querySelector('#tempo').addEventListener('input',e=>{
  const value=Number(e.target.value); if(layers)layers.speed=value;
  document.querySelector('output[for="tempo"]').value=value.toFixed(2)+'×';
});
document.querySelector('#skeleton').addEventListener('change', e => { if (skeleton) skeleton.visible = e.target.checked; });
document.querySelector('#rest').addEventListener('change', e => { navigation.cancel();if (layers) {layers.ground.reset?.();layers.restPose = e.target.checked;} });
play.addEventListener('click', () => { paused = !paused; updatePlayLabel(); cadence.initial=true; });
for (const id of ['grain','softness','shutter','margin','marginVariation','detail','detailVariation','edgeWidth','edgeVariation','marginTemporal','detailTemporal','edgeTemporal','edgeMotion']) {
  document.getElementById(id).addEventListener('input',e=>{
    const value=Number(e.target.value);photo.settings[id]=value;
    cadence.initial=true;
    document.querySelector(`output[for="${id}"]`).value=['margin','edgeWidth'].includes(id)?Number(value.toFixed(1))+' px':Math.round(value*100)+'%';
  });
}
document.querySelector('#edgeResolution').addEventListener('change',event=>{photo.settings.edgeResolution=Number(event.target.value);cadence.initial=true;});
const gradeTone=document.querySelector('#grade-tone');
const gradeChannels=['red','green','blue'];
function updateGradeUI(){
  for(const key of ['temperature','tint','exposure','saturation','contrast',...gradeChannels]){
    const channel=gradeChannels.indexOf(key);
    const value=channel<0?photo.colorGrade[key]:photo.colorGrade[gradeTone.value][channel];
    document.querySelector('#grade-'+key).value=value;
    const signed=value===0?'0':(value>0?'+':'')+Math.round(value*100);
    document.querySelector(`output[for="grade-${key}"]`).value=key==='saturation'||key==='contrast'?Math.round(value*100)+'%':key==='exposure'?(value>0?'+':'')+value.toFixed(2)+' EV':signed;
  }
}
for(const key of ['temperature','tint','exposure','saturation','contrast',...gradeChannels]){
  document.querySelector('#grade-'+key).addEventListener('input',e=>{
    const value=Number(e.target.value), channel=gradeChannels.indexOf(key);
    if(channel<0)photo.colorGrade[key]=value;
    else photo.colorGrade[gradeTone.value][channel]=value;
    updateGradeUI();cadence.initial=true;
  });
}
gradeTone.addEventListener('change',updateGradeUI);
document.querySelector('#reset-grade').addEventListener('click',()=>{photo.colorGrade=createColorGrade();updateGradeUI();cadence.initial=true;});
document.querySelector('#capture-fps').addEventListener('change',e=>{
  captureBaseFps=Number(e.target.value);updateCaptureRate();
});
function updateCaptureRate(){
  if(adaptiveEnabled&&!paused){
    if(!wasMoving&&motionActivity.energy>movementThreshold)wasMoving=true;
    else if(wasMoving&&motionActivity.energy<Math.max(.005,movementThreshold*.65)){
      wasMoving=false;cadence.initial=true; // Hold the settled pose after a gesture.
    }
  }
  cadence.fps=adaptiveEnabled?adaptiveCaptureRate(captureBaseFps,paused?0:motionActivity.energy,1,{minFps:minimumFps,maxFps:maximumFps,threshold:movementThreshold}):captureBaseFps;
  document.querySelector('#adaptive-range').textContent=adaptiveEnabled?`${minimumFps===0?'Hold':minimumFps+' fps'} – ${maximumFps} fps`:`Fixed ${captureBaseFps} fps.`;
}
document.querySelector('#adaptive-capture').addEventListener('change',e=>{adaptiveEnabled=e.target.checked;updateCaptureRate();});
function updateAdaptiveControls(){
  document.querySelector('#minimum-fps').value=minimumFps;document.querySelector('#maximum-fps').value=maximumFps;
  document.querySelector('output[for="minimum-fps"]').value=minimumFps===0?'Hold':minimumFps+' fps';
  document.querySelector('output[for="maximum-fps"]').value=maximumFps+' fps';
  document.querySelector('output[for="movement-threshold"]').value=Math.round(movementThreshold*100)+'%';
  updateCaptureRate();
}
document.querySelector('#minimum-fps').addEventListener('input',e=>{minimumFps=Number(e.target.value);maximumFps=Math.max(maximumFps,minimumFps);updateAdaptiveControls();});
document.querySelector('#maximum-fps').addEventListener('input',e=>{maximumFps=Number(e.target.value);minimumFps=Math.min(minimumFps,maximumFps);updateAdaptiveControls();});
document.querySelector('#movement-threshold').addEventListener('input',e=>{movementThreshold=Number(e.target.value);updateAdaptiveControls();});
document.querySelector('#cutout').addEventListener('change',e=>{photo.settings.cutout=e.target.checked;cadence.initial=true;});
document.querySelector('#monochrome').addEventListener('change',e=>{photo.settings.monochrome=e.target.checked;cadence.initial=true;});
document.querySelector('#save-frame').addEventListener('click',()=>photo.download());
new ResizeObserver(() => {
  const {width,height}=viewport.getBoundingClientRect();
  if(width&&height){
    photo.resize(width,height);
    if(flatWorld){flatWorld.resize(width,height);flatFigure.width=Math.round(width*flatWorld.dpr);flatFigure.height=Math.round(height*flatWorld.dpr);}
  }
  cadence.initial=true;
}).observe(viewport);
function attentionPointVisible(position){
  if(flatWorld){const point=flatWorld.project(position);return point.x>=0&&point.x<=flatWorld.width&&point.y>=0&&point.y<=flatWorld.height;}
  const point=position.clone().project(camera);return Math.abs(point.x)<=1&&Math.abs(point.y)<=1&&point.z>=-1&&point.z<=1;
}
function syncAttentionTargets(world){
  for(const id of authoredAttentionIds)attentionTargets.remove(id);authoredAttentionIds.clear();
  for(const mesh of [...attentionMarkers.children]){mesh.geometry.dispose();mesh.material.dispose();attentionMarkers.remove(mesh);}
  for(const target of world.attention||[]){
    const id='world:'+target.id;authoredAttentionIds.add(id);
    attentionTargets.set(id,{position:new THREE.Vector3(target.x,target.height,target.z),importance:target.importance});
    if(!flatMode){
      const marker=new THREE.Mesh(new THREE.SphereGeometry(.09,16,12),new THREE.MeshStandardMaterial({color:'#b55f42',roughness:1}));
      marker.position.set(target.x,target.height,target.z);attentionMarkers.add(marker);
    }
  }
}
function advance(dt) {
  if(!layers)return;
  if(!navigation.destination&&(freeMovement||layers.auto)&&!layers.restPose&&dt>0){
    const walk=layers.motionWeights.walk||0,run=layers.motionWeights.run||0;
    const speed=walk*(layers.report.clips.walk.rootSpeed||.94)+run*(layers.report.clips.run.rootSpeed||1.9);
    const forward=new THREE.Vector3(0,0,1).applyQuaternion(actor.quaternion);
    actor.position.x+=forward.x*speed*dt*layers.speed;
    actor.position.z+=forward.z*speed*dt*layers.speed;
    if(walk+run<.001&&!['walk','run'].includes(layers.desired))freeMovement=false;
  }
  navigation.update(dt,layers);
  actor.updateMatrixWorld(true);
  const attentionCandidates=attentionTargets.snapshot(dt,attentionPointVisible);
  const focusId=idleFacing.update(dt,layers,attentionCandidates,{traveling:!!navigation.destination,origin:layers.bones.head.getWorldPosition(new THREE.Vector3())});
  actor.updateMatrixWorld(true);
  if(flatWorld&&layers.attention){
    const head=layers.bones.head.getWorldPosition(new THREE.Vector3());
    for(const target of attentionCandidates)target.position=flatAttentionPosition(target.position,actor.position,head,camera,photo.width,photo.height);
  }
  layers.attention?.setTargets(focusId?attentionCandidates.filter(target=>target.id===focusId):attentionCandidates);
  layers.update(dt);
  if(dt>0){
    const points=[];
    for(const name of activityBones){layers.bones[name].getWorldPosition(activityPoint);points.push(activityPoint.x,activityPoint.y,activityPoint.z);}
    const head=layers.bones.head;
    head.getWorldQuaternion(activityRotation);
    activityPoint.set(0,0,.2).applyQuaternion(activityRotation).add(head.getWorldPosition(new THREE.Vector3()));
    points.push(activityPoint.x,activityPoint.y,activityPoint.z);
    motionActivity.observe(points,dt);
    photo.edgeMotion.update(motionActivity.energy,dt);
  }
  chair.visible=layers.chairAmount>.01;
  chairMaterials.forEach(m=>{m.opacity=layers.chairAmount;});
  poseHistory?.record(dt);
}
let interactionUntil=0, pointerStart=null;
controls.addEventListener('start',()=>{cameraReturn.cancel();interactionUntil=performance.now()+60000;});
controls.addEventListener('end',()=>{interactionUntil=performance.now()+600;});
const raycaster=new THREE.Raycaster(),groundPlane=new THREE.Plane(new THREE.Vector3(0,1,0),0);
const destinationMarker=new THREE.Mesh(new THREE.RingGeometry(.14,.16,48),new THREE.MeshBasicMaterial({color:'#9a7455',transparent:true,opacity:.6,depthWrite:false,side:THREE.DoubleSide}));
destinationMarker.rotation.x=-Math.PI/2;destinationMarker.visible=false;scene.add(destinationMarker);
inputCanvas.addEventListener('pointerdown',event=>{
  cameraReturn.cancel();
  pointerStart=(event.button===0||flatMode&&event.button===2)?{x:event.clientX,y:event.clientY,lastX:event.clientX,lastY:event.clientY,id:event.pointerId,button:event.button,dragged:false}:null;
  if(flatMode&&pointerStart){inputCanvas.setPointerCapture(event.pointerId);interactionUntil=performance.now()+60000;}
});
inputCanvas.addEventListener('pointermove',event=>{
  if(!flatMode||!pointerStart||event.pointerId!==pointerStart.id)return;
  if(Math.hypot(event.clientX-pointerStart.x,event.clientY-pointerStart.y)>5)pointerStart.dragged=true;
  if(pointerStart.dragged){flatWorld.pan.x+=event.clientX-pointerStart.lastX;flatWorld.pan.y+=event.clientY-pointerStart.lastY;}
  pointerStart.lastX=event.clientX;pointerStart.lastY=event.clientY;
});
inputCanvas.addEventListener('contextmenu',event=>{if(flatMode)event.preventDefault();});
inputCanvas.addEventListener('wheel',event=>{
  if(!flatMode)return;event.preventDefault();
  cameraReturn.cancel();
  const rect=viewport.getBoundingClientRect(),x=event.clientX-rect.left,y=event.clientY-rect.top;
  const before=flatWorld.screenToWorld(x,y);
  flatWorld.zoom=THREE.MathUtils.clamp(flatWorld.zoom*Math.exp(-event.deltaY*.001),.3,3);
  const after=flatWorld.project(before);flatWorld.pan.x+=x-after.x;flatWorld.pan.y+=y-after.y;
},{passive:false});
inputCanvas.addEventListener('pointercancel',()=>{pointerStart=null;interactionUntil=performance.now()+300;});
inputCanvas.addEventListener('pointerup',event=>{
  const start=pointerStart;pointerStart=null;
  if(flatMode){interactionUntil=performance.now()+300;if(inputCanvas.hasPointerCapture(event.pointerId))inputCanvas.releasePointerCapture(event.pointerId);}
  if(!start||start.button!==0||start.dragged||event.pointerId!==start.id||Math.hypot(event.clientX-start.x,event.clientY-start.y)>5||!layers)return;
  const rect=viewport.getBoundingClientRect();
  raycaster.setFromCamera(new THREE.Vector2((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1),camera);
  if(!paused&&(flatMode?flatWorld.interactAt(event.clientX-rect.left,event.clientY-rect.top,actor.position):paperWorld?.interactRay(raycaster,actor.position))){cadence.initial=true;return;}
  const point=flatMode?flatWorld.screenToWorld(event.clientX-rect.left,event.clientY-rect.top):raycaster.ray.intersectPlane(groundPlane,new THREE.Vector3());
  if(!point)return;
  // Resolve the destination in the view the user clicked before resetting it.
  cameraReturn.start();interactionUntil=0;
  // The print is a backdrop; walk on the paper in front of it or to either side.
  if(!flatMode)point.z=Math.max(-1.3,point.z);
  layers.restPose=false;document.querySelector('#rest').checked=false;
  freeMovement=false;
  if(navigation.moveTo(point,layers)){
    document.querySelector('#automatic').checked=false;
    cadence.initial=true;
  }
});
window.addEventListener('keydown',event=>{
  if(event.code!=='KeyE'||event.repeat||paused||event.metaKey||event.ctrlKey||event.altKey||event.target.closest?.('input,textarea,select,[contenteditable]'))return;
  if(flatMode?flatWorld.interactNearest(actor.position):paperWorld?.interactNearest(actor.position)){event.preventDefault();cadence.initial=true;}
});
const heldAnchor=new THREE.Vector3(),heldProjection=new THREE.Vector3();let hasPhotograph=false,heldPixelsPerMeter=1;
const performanceMonitor=createPerformanceMonitor();
let last=performance.now();
function renderStage(now){
  const frameStart=performance.now(),frameInterval=(now-last)/1000;
  let captureMs;
  const dt=Math.min(frameInterval,.25);last=now;
  performanceMonitor.setActive(!paused,'Paused');
  if(!flatMode && !cameraReturn.active && controls.update() && now < interactionUntil)cadence.initial=true;
  // The visible photograph holds between captures, but the body keeps moving
  // so a gesture can wake the camera promptly even from a two-second hold.
  if(layers){
    if(paused)advance(0);
    else {let remaining=dt;while(remaining>1e-7){const step=Math.min(remaining,1/60);advance(step);remaining-=step;}}
  }
  const returning=cameraReturn.update(dt,actor.position);
  // Follow translation; destination clicks also ease away manual framing.
  if(flatMode){
    camera.position.copy(actor.position).add(new THREE.Vector3(.35,1.55,5.6));
    controls.target.copy(actor.position).add(new THREE.Vector3(0,.94,0));
    camera.lookAt(controls.target);camera.updateMatrixWorld(true);
    privateEnvironment?.position.copy(actor.position);
    if(privateFloor){privateFloor.position.x=actor.position.x;privateFloor.position.z=actor.position.z;}
    if(!returning)flatWorld.update(dt,actor.position,{follow:now>=interactionUntil});
  }else if(!returning&&now>=interactionUntil){
    const shift=actor.position.clone().sub(followCenter).multiplyScalar(1-Math.exp(-3.5*dt));
    followCenter.add(shift);controls.target.add(shift);camera.position.add(shift);
    camera.updateMatrixWorld(true);
  }
  key.position.copy(actor.position).add(new THREE.Vector3(-3,6,5));
  key.target.position.copy(actor.position);key.target.updateMatrixWorld(true);
  photo.focusTarget=actor.position.clone().add(new THREE.Vector3(0,1,0));
  updateCaptureRate();
  const elapsed=cadence.tick(paused?0:dt);
  if(elapsed!==null&&layers) {
    const captureStart=performance.now();
    photo.capture(Math.min(elapsed,1/Math.max(cadence.fps,.5)),advance,!paused,poseHistory);
    captureMs=performance.now()-captureStart;
    heldAnchor.copy(actor.position);
    heldProjection.copy(heldAnchor).project(camera);
    heldPixelsPerMeter=Math.max(1,Math.abs(heldAnchor.clone().add(new THREE.Vector3(0,1,0)).project(camera).y-heldProjection.y)*photo.height/2);
    hasPhotograph=true;
    updateMotionUI();
  }
  // Reproject the held cutout for camera panning without adding exposures.
  if(hasPhotograph&&!flatMode){
    const current=heldAnchor.clone().project(camera);
    const box=viewport.getBoundingClientRect();
    photo.canvas.style.transform=`translate(${(current.x-heldProjection.x)*box.width/2}px,${-(current.y-heldProjection.y)*box.height/2}px)`;
  }
  if(flatMode){
    flatWorld.draw({actorPosition:hasPhotograph?heldAnchor:actor.position,parallaxPosition:actor.position,destination:navigation.destination,frame:photo.frame,dt:paused?0:dt});
    flatContext.setTransform(flatWorld.dpr,0,0,flatWorld.dpr,0,0);
    flatContext.clearRect(0,0,flatWorld.width,flatWorld.height);
    if(hasPhotograph){
      const point=flatWorld.project(heldAnchor),scale=flatWorld.scale/heldPixelsPerMeter;
      const anchorX=(heldProjection.x+1)*photo.width/2,anchorY=(1-heldProjection.y)*photo.height/2;
      flatContext.drawImage(photo.canvas,point.x-anchorX*scale,point.y-anchorY*scale,photo.width*scale,photo.height*scale);
    }
    performanceMonitor.record({dt:frameInterval,frameMs:performance.now()-frameStart,captureMs,samples:photo.lastShutterSamples});
    return;
  }
  paperWorld?.update(hasPhotograph?heldAnchor:actor.position,paused?0:dt,photo.frame,actor.position,camera);
  destinationMarker.visible=Boolean(navigation.destination);
  if(navigation.destination)destinationMarker.position.copy(navigation.destination).y=.008;
  const actorVisible=actor.visible,skeletonVisible=skeleton?.visible;
  actor.visible=false;if(skeleton)skeleton.visible=false;
  renderer.setRenderTarget(null);renderer.render(scene,camera);
  actor.visible=actorVisible;if(skeleton)skeleton.visible=skeletonVisible;
  performanceMonitor.record({dt:frameInterval,frameMs:performance.now()-frameStart,captureMs,samples:photo.lastShutterSamples});
}
onWorkspaceVisibility(visible=>{
  performanceMonitor.setActive(visible&&!paused,visible?'Paused':'Hidden');
  renderer.setAnimationLoop(visible?renderStage:null);last=performance.now();
  if(visible)queueMicrotask(refreshWorld);
});
let savedSettings=validateSettings(DEFAULT_SETTINGS),savingDefaults=false,defaultsError=false;
const saveDefaultsButton=document.querySelector('#save-defaults'),defaultsStatus=document.querySelector('#defaults-status');
function currentDefaults(){
  return validateSettings({version:2,capture:{fps:captureBaseFps,adaptive:adaptiveEnabled,minFps:minimumFps,maxFps:maximumFps,threshold:movementThreshold},
    camera:{zoom:cameraReturn.defaultZoom,returnDuration:cameraReturn.duration,returnEasing:cameraReturn.easing},
    imperfections:{...photo.imperfections},
    photo:{...photo.settings},grade:structuredClone(photo.colorGrade),
    motion:{tempo:Number(document.querySelector('#tempo').value),breath:Number(document.querySelector('#breath').value),gaze:Number(document.querySelector('#gaze').value),posture:Number(document.querySelector('#posture').value),automatic:document.querySelector('#automatic').checked,torsoFollow:Number(document.querySelector('#torsoFollow').value),lookFrequency:Number(document.querySelector('#lookFrequency').value),faceThreshold:idleFacing.threshold}});
}
function refreshDefaultsState(){
  if(savingDefaults)return;
  const dirty=JSON.stringify(currentDefaults())!==JSON.stringify(savedSettings);
  saveDefaultsButton.disabled=!dirty;defaultsStatus.textContent=defaultsError?'Save failed':dirty?'Unsaved changes':'Saved';
  reportWorkspaceState({dirty,saving:savingDefaults,error:defaultsError});
}
function applyDefaults(input){
  const settings=validateSettings(input);savedSettings=structuredClone(settings);
  photo.imperfections={...settings.imperfections};
  for(const key of ['enabled','intensity','frequency','variation','blend','dustIntensity','smudgeIntensity','hairIntensity']){
    const element=document.querySelector('#overlay-'+key),value=photo.imperfections[key];
    if(key==='enabled')element.checked=value;else element.value=value;
    const output=document.querySelector('output[for="overlay-'+key+'"]');
    if(output)output.value=Math.round(value*100)+'%';
  }
  cameraReturn.defaultZoom=settings.camera.zoom;
  cameraReturn.duration=settings.camera.returnDuration;cameraReturn.easing=settings.camera.returnEasing;
  document.querySelector('#camera-duration').value=cameraReturn.duration;
  document.querySelector('output[for="camera-duration"]').value=cameraReturn.duration.toFixed(2)+' s';
  document.querySelector('#camera-easing').value=cameraReturn.easing;
  document.querySelector('#default-zoom').value=settings.camera.zoom;
  document.querySelector('output[for="default-zoom"]').value=settings.camera.zoom.toFixed(2)+'×';
  if(flatWorld)flatWorld.zoom=settings.camera.zoom;
  else {camera.zoom=settings.camera.zoom;camera.updateProjectionMatrix();}
  ({fps:captureBaseFps,adaptive:adaptiveEnabled,minFps:minimumFps,maxFps:maximumFps,threshold:movementThreshold}=settings.capture);
  photo.settings={...settings.photo};photo.colorGrade=structuredClone(settings.grade);
  document.querySelector('#edgeResolution').value=settings.photo.edgeResolution;
  document.querySelector('#capture-fps').value=captureBaseFps;document.querySelector('#adaptive-capture').checked=adaptiveEnabled;
  document.querySelector('#movement-threshold').value=movementThreshold;
  for(const id of ['grain','softness','shutter','margin','marginVariation','detail','detailVariation','edgeWidth','edgeVariation','marginTemporal','detailTemporal','edgeTemporal','edgeMotion']){
    const value=settings.photo[id];document.getElementById(id).value=value;
    document.querySelector(`output[for="${id}"]`).value=['margin','edgeWidth'].includes(id)?Number(value.toFixed(1))+' px':Math.round(value*100)+'%';
  }
  for(const id of ['cutout','monochrome'])document.getElementById(id).checked=settings.photo[id];
  for(const id of ['breath','gaze','posture','tempo']){
    const value=settings.motion[id];document.getElementById(id).value=value;
    document.querySelector(`output[for="${id}"]`).value=value.toFixed(2)+(id==='tempo'?'×':'');
    if(layers&&id!=='tempo')layers.weights[id]=value;
  }
  for(const id of ['torsoFollow','lookFrequency']){const value=settings.motion[id];document.getElementById(id).value=value;document.querySelector(`output[for="${id}"]`).value=Math.round(value*100)+'%';if(layers?.attention)layers.attention[id==='torsoFollow'?'torsoFollow':'frequency']=value;}
  idleFacing.threshold=settings.motion.faceThreshold;
  document.querySelector('#faceThreshold').value=idleFacing.threshold;
  document.querySelector('output[for="faceThreshold"]').value=idleFacing.threshold.toFixed(2);
  document.querySelector('#automatic').checked=settings.motion.automatic;
  if(layers){layers.speed=settings.motion.tempo;layers.setAutomatic(settings.motion.automatic);}
  updateGradeUI();updateAdaptiveControls();refreshDefaultsState();cadence.initial=true;
}
applyDefaults(DEFAULT_SETTINGS);
for(const key of ['enabled','intensity','frequency','variation','blend','dustIntensity','smudgeIntensity','hairIntensity']){
  const element=document.querySelector('#overlay-'+key);
  element.addEventListener(['intensity','frequency','variation','dustIntensity','smudgeIntensity','hairIntensity'].includes(key)?'input':'change',()=>{
    photo.imperfections[key]=key==='enabled'?element.checked:['intensity','frequency','variation','dustIntensity','smudgeIntensity','hairIntensity'].includes(key)?Number(element.value):element.value;
    const output=document.querySelector('output[for="overlay-'+key+'"]');
    if(output)output.value=Math.round(photo.imperfections[key]*100)+'%';
    cadence.initial=true;
  });
}
document.querySelector('#default-zoom').addEventListener('input',event=>{
  cameraReturn.defaultZoom=Number(event.target.value);
  document.querySelector('output[for="default-zoom"]').value=cameraReturn.defaultZoom.toFixed(2)+'×';
  cameraReturn.start();interactionUntil=0;cadence.initial=true;
});
document.querySelector('#camera-duration').addEventListener('input',event=>{
  cameraReturn.duration=Number(event.target.value);
  document.querySelector('output[for="camera-duration"]').value=cameraReturn.duration.toFixed(2)+' s';
  if(cameraReturn.active)cameraReturn.start();
});
document.querySelector('#camera-easing').addEventListener('change',event=>{
  cameraReturn.easing=event.target.value;
  if(cameraReturn.active)cameraReturn.start();
});
document.querySelector('aside').addEventListener('input',()=>{defaultsError=false;refreshDefaultsState();});
document.querySelector('aside').addEventListener('change',()=>{defaultsError=false;refreshDefaultsState();});
document.querySelector('#reset-grade').addEventListener('click',refreshDefaultsState);
saveDefaultsButton.addEventListener('click',async()=>{
  const settings=currentDefaults();defaultsError=false;savingDefaults=true;saveDefaultsButton.disabled=true;defaultsStatus.textContent='Saving…';reportWorkspaceState({dirty:true,saving:true});
  try{
    const response=await fetch('/api/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(settings)});
    const result=await response.json();if(!response.ok)throw Error(result.error||'Could not save defaults.');
    savedSettings=validateSettings(result);savingDefaults=false;refreshDefaultsState();
  }catch(error){savingDefaults=false;defaultsError=true;saveDefaultsButton.disabled=false;defaultsStatus.textContent='Save failed';reportWorkspaceState({dirty:true,saving:false,error:true});console.error(error);}
});
document.querySelector('#browse-motions').addEventListener('click',()=>navigateWorkspace('motions'));
const inspectorTabs=[...document.querySelectorAll('[data-inspector]')];
function selectInspector(key){
  for(const button of inspectorTabs){
    const selected=button.dataset.inspector===key;button.setAttribute('data-selected',String(selected));
    document.getElementById('inspector-'+button.dataset.inspector).hidden=!selected;
  }
}
for(const button of inspectorTabs){
  button.addEventListener('click',()=>selectInspector(button.dataset.inspector));
  button.addEventListener('keydown',event=>{
    let index=inspectorTabs.indexOf(button);
    if(event.key==='ArrowRight')index=(index+1)%inspectorTabs.length;
    else if(event.key==='ArrowLeft')index=(index+inspectorTabs.length-1)%inspectorTabs.length;
    else if(event.key==='Home')index=0;else if(event.key==='End')index=inspectorTabs.length-1;else return;
    event.preventDefault();selectInspector(inspectorTabs[index].dataset.inspector);inspectorTabs[index].focus();
  });
}
window.addEventListener('keydown',event=>{
  if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='s'){
    event.preventDefault();if(!saveDefaultsButton.disabled)saveDefaultsButton.click();
  }
});
function portableCapture(motion,params){
  const previous=retargetBindPose.map(({bone})=>({bone,position:bone.position.clone(),quaternion:bone.quaternion.clone()}));
  const position=actor.position.clone(),rotation=actor.quaternion.clone();
  try{
    actor.position.set(0,0,0);actor.quaternion.identity();
    for(const pose of retargetBindPose){pose.bone.position.copy(pose.position);pose.bone.quaternion.copy(pose.quaternion);}
    model.updateWorldMatrix(true,true);
    return retargetMotionClip(model,motion,{start:Number(params.in)||0,end:Number(params.out)||motion.duration,inPlace:true});
  }finally{
    actor.position.copy(position);actor.quaternion.copy(rotation);
    for(const pose of previous){pose.bone.position.copy(pose.position);pose.bone.quaternion.copy(pose.quaternion);}
    model.updateWorldMatrix(true,true);
  }
}
async function applyWorkspaceMotion(){
  if(!layers||!pendingWorkspaceCommand)return;
  const command=pendingWorkspaceCommand;pendingWorkspaceCommand=null;const ticket=++motionRequest;
  if(command.type==='clear-motion'){
    selectedCapture={};motionLoadError='';const url=new URL(location.href);for(const key of ['motion','in','out']){captureParams.delete(key);url.searchParams.delete(key);}history.replaceState(null,'',url);navigation.cancel();freeMovement=false;layers.setMotion('idle');cadence.initial=true;updateMotionUI();return;
  }
  motionLoadError='Loading capture…';
  try{
    const response=await fetch('/assets/library/catalog.json');if(!response.ok)throw Error('Motion catalog unavailable');
    const catalog=await response.json(),entry=catalog.clips.find(entry=>entry.id===command.params.motion);
    if(!entry)throw Error('Motion not found');
    const motion=await loadLibraryMotion(entry);if(ticket!==motionRequest)return;
    const clip=portableCapture(motion,command.params);
    selectedCapture={motion};
    captureParams.set('motion',entry.id);
    const captureURL=new URL(location.href);for(const key of ['motion','in','out']){if(command.params[key]!==undefined)captureURL.searchParams.set(key,String(command.params[key]));else captureURL.searchParams.delete(key);}history.replaceState(null,'',captureURL);
    captureParams.set('in',String(Number(command.params.in)||0));captureParams.set('out',String(Number(command.params.out)||motion.duration));
    navigation.cancel();freeMovement=false;layers.restPose=false;document.querySelector('#rest').checked=false;
    layers.playCapture(clip,entry.name);document.querySelector('#automatic').checked=false;
    motionLoadError='';cadence.initial=true;selectInspector('motion');updateMotionUI();
  }catch(error){if(ticket===motionRequest)motionLoadError='Could not load capture.';console.error(error);}
}
onWorkspaceCommand(async command=>{
  if(command?.type==='stop-play'){paused=true;updatePlayLabel();return;}
  if(command?.type==='restart-play'){
    paused=true;const world=await loadWorld();
    await flatWorld?.setDocument(world,{reset:true});await paperWorld?.setDocument(world,{reset:true});syncAttentionTargets(world);
    navigation.cancel();idleFacing.reset();freeMovement=false;actor.position.set(world.spawn.x,0,world.spawn.z);actor.rotation.set(0,0,0);
    layers?.setMotion('idle');layers?.ground.reset();
    if(layers){for(const action of Object.values(layers.motionActions||{}))action.time=0;layers.mixer.update(0);}
    motionActivity.reset();photo.edgeMotion.reset();actor.updateMatrixWorld(true);poseHistory?.reset();resetCamera();hasPhotograph=false;cadence.initial=true;
    paused=false;last=performance.now();updatePlayLabel();return;
  }
  if(command?.type==='motion'&&typeof command.params?.motion==='string'||command?.type==='clear-motion'){
    pendingWorkspaceCommand=command;applyWorkspaceMotion();
  }
});
let refreshingWorld=false,refreshWorldAgain=false;
async function refreshWorld(){
  if(refreshingWorld){refreshWorldAgain=true;return;}
  refreshingWorld=true;
  try{
    const world=await loadWorld(),previous=flatWorld?.document?.spawn;
    syncAttentionTargets(world);
    if(!flatWorld){await paperWorld?.setDocument(world);cadence.initial=true;return;}
    await flatWorld.setDocument(world);
    if(!previous||previous.x!==world.spawn.x||previous.z!==world.spawn.z){
      navigation.cancel();freeMovement=false;actor.position.set(world.spawn.x,0,world.spawn.z);
      layers?.ground.reset();actor.updateMatrixWorld(true);poseHistory?.reset();resetCamera();hasPhotograph=false;
    }
    cadence.initial=true;
  }catch(error){console.error('Could not refresh saved world',error);}
  finally{refreshingWorld=false;if(refreshWorldAgain){refreshWorldAgain=false;refreshWorld();}}
}
window.addEventListener('storage',event=>{if(event.key===WORLD_STORAGE_KEY)refreshWorld();});
window.addEventListener('world-document-saved',refreshWorld);
window.addEventListener('focus',refreshWorld);
const worldSelect=document.querySelector('#world-mode');worldSelect.value=flatMode?'2d':'3d';
worldSelect.addEventListener('change',event=>{
  const url=new URL(location.href);
  if(event.target.value==='3d')url.searchParams.set('world','3d');else url.searchParams.delete('world');
  location.href=url.href;
});
Promise.all([
  fetch('/models/catalog.json').then(r=>{if(!r.ok)throw new Error('Model catalog missing');return r.json();}),
  worldReady,
  photo.imperfectionsReady,
  fetch('/api/settings',{cache:'no-store'}).then(async response=>{if(!response.ok)throw Error('Settings unavailable');applyDefaults(await response.json());}),
]).then(([data])=>{catalog=data;selectModel('meshy');}).catch(error=>{console.error(error);loading.textContent='Could not prepare the scene. Check the local assets, then reload.';});
