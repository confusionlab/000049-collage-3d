import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as T from 'three';
import {readGLB} from '../scripts/gltf-node.mjs';
import {normalizeCharacter} from '../src/character-rig.js';
import {sampleMotion,blendPoses,createMotionRetargeter,retargetMotionClip} from '../src/motion-library.js';
import {MotionController} from '../src/motion-controller.js';
const root='assets/library/';
async function load(id){const m=JSON.parse(await fs.readFile(`${root}clips/${id}.json`));const b=await fs.readFile(`${root}clips/${id}.bin`);return {...m,values:new Float32Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength))};}

test('catalog resolves every raw file and prepared sample; capture data is finite and normalized',async()=>{
 const catalog=JSON.parse(await fs.readFile(root+'catalog.json'));assert.equal(catalog.failures.length,0);assert.equal(catalog.clips.length,153);assert.equal(catalog.clips.filter(c=>c.featured).length,110);
 for(const e of catalog.clips){
  const m=await load(e.id);assert.equal(m.values.length,m.frameCount*m.bones.length*7);assert.ok(m.values.every(Number.isFinite),e.id);assert.ok(Math.abs((m.frameCount-1)/m.fps-m.duration)<1e-5);
  for(let f=0;f<m.frameCount;f+=10)for(let j=0;j<m.bones.length;j++){const i=(f*m.bones.length+j)*7+3;const length=Math.hypot(...m.values.subarray(i,i+4));assert.ok(Math.abs(length-1)<1e-5,`${e.id} quaternion`);}
  for(const source of e.originals)await fs.access(source.url.slice(1));assert.ok(e.license.name);assert.ok(e.trim.end>e.trim.start);
 }
});

test('sampling preserves capture travel, clamps endpoints and strips only XZ in place',async()=>{
 const m=await load('style-neutral_fw');const a=sampleMotion(m,0),b=sampleMotion(m,5),fixed=sampleMotion(m,5,{inPlace:true});
 assert.ok(a[0].position.distanceTo(b[0].position)>1);assert.ok(b[0].position.y>.6&&b[0].position.y<1.3,'BVH root height must not include bind ground twice');assert.equal(fixed[0].position.x,0);assert.equal(fixed[0].position.z,0);assert.equal(fixed[0].position.y,b[0].position.y);
 assert.deepEqual(sampleMotion(m,-1),a);assert.deepEqual(sampleMotion(m,m.duration+10),sampleMotion(m,m.duration));
 assert.deepEqual(blendPoses(a,b,0),a);blendPoses(a,b,1).forEach((p,i)=>assert.ok(p.position.distanceTo(b[i].position)<1e-12));
});

for(const id of ['eric','carla','claudia'])test(`${id}: both source formats retarget, export, enter collage and fade back`,async()=>{
 for(const source of ['style-neutral_fw','rohr-03-01_Standing_Looking_Around']){
  const model=(await readGLB(`public/models/${id}.glb`)).scene;normalizeCharacter(model);const m=await load(source);const r=createMotionRetargeter(model,m);
  for(const t of [0,1,2]){r.apply(sampleMotion(m,t,{inPlace:true}));const height=model.getObjectByName('hip').getWorldPosition(new T.Vector3()).y;assert.ok(height>.5&&height<1.4,`retarget height ${height}`);for(const b of r.target)assert.ok(b.matrixWorld.elements.every(Number.isFinite));}
  for(const b of r.target){b.position.copy(r.rest.get(b).position);b.quaternion.copy(r.rest.get(b).rotation);}model.updateMatrixWorld(true);
  const before=r.target.map(b=>b.quaternion.toArray());const clip=retargetMotionClip(model,m,{start:1,end:2.5,inPlace:true});assert.equal(clip.duration,1.5);assert.ok(clip.validate());assert.ok(T.AnimationClip.parse(T.AnimationClip.toJSON(clip)).validate());assert.deepEqual(r.target.map(b=>b.quaternion.toArray()),before);
  const controller=new MotionController(model,JSON.parse(await fs.readFile(`public/motions/${id}.json`)));controller.playCapture(clip,'Test capture');for(let i=0;i<60;i++)controller.update(1/60);assert.equal(controller.phase,'capture');assert.equal(controller.status,'Test capture');assert.equal(controller.motionWeights.capture,1);
  const time=controller.motionActions.capture.time;controller.update(0);assert.equal(controller.motionActions.capture.time,time);
  controller.setMotion('walk');for(let i=0;i<60;i++)controller.update(1/60);assert.equal(controller.phase,'walk');assert.equal(controller.motionWeights.capture,0);assert.ok(Math.abs(Object.values(controller.motionWeights).reduce((a,b)=>a+b)-1)<1e-6);controller.dispose();
 }
});
