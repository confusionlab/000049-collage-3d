import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Vector2,Vector3,PerspectiveCamera} from 'three';
import {CameraReturn} from '../src/camera-return.js';
import {validateSettings} from '../src/settings-document.js';
import fs from 'node:fs';

test('camera return eases zoom and pan without snapping, follows a moving actor, and can be interrupted',()=>{
  const flatWorld={zoom:2.5,pan:new Vector2(180,-90),cameraCenter:new Vector2(-2,3)};
  const motion=new CameraReturn({flatWorld,duration:1,defaultZoom:.8});
  const actor=new Vector3(1,0,-1);
  motion.start();motion.update(0,actor);
  assert.equal(flatWorld.zoom,2.5);assert.deepEqual(flatWorld.pan.toArray(),[180,-90]);
  motion.update(1/60,actor);
  assert.ok(flatWorld.zoom<2.5&&flatWorld.zoom>2.49,'smooth easing must begin gently');
  for(let i=0;i<70;i++){actor.x+=.01;motion.update(1/60,actor);if(!motion.active)break;}
  assert.ok(Math.abs(flatWorld.zoom-.8)<1e-12);assert.equal(flatWorld.pan.length(),0);
  assert.ok(Math.abs(flatWorld.cameraCenter.x-actor.x)<1e-12);assert.ok(Math.abs(flatWorld.cameraCenter.y-actor.z)<1e-12);
  flatWorld.zoom=2;motion.start();motion.update(.2,actor);
  const before=flatWorld.zoom;motion.start();motion.update(0,actor);
  assert.equal(flatWorld.zoom,before,'a repeated click must continue from the visible zoom');
  motion.cancel();assert.equal(motion.update(.2,actor),false);assert.equal(flatWorld.zoom,before);
});

test('return duration and easing are independent of render frequency',()=>{
  const sample=(fps,easing)=>{
    const flatWorld={zoom:2,pan:new Vector2(100,0),cameraCenter:new Vector2()};
    const motion=new CameraReturn({flatWorld,duration:2,easing});motion.start();
    for(let i=0;i<fps/2;i++)motion.update(1/fps,new Vector3());
    return flatWorld.zoom;
  };
  for(const easing of ['smooth','ease-out','linear'])assert.ok(Math.abs(sample(30,easing)-sample(120,easing))<1e-12);
  assert.ok(sample(60,'smooth')>sample(60,'linear'));
  assert.ok(sample(60,'ease-out')<sample(60,'linear'));
});

test('perspective return reaches the moving character and restores the chosen zoom',()=>{
  const camera=new PerspectiveCamera();camera.position.set(12,7,-3);camera.zoom=2;
  const controls={target:new Vector3(-3,0,1),enableDamping:true,update(){}};
  const followCenter=new Vector3(),actor=new Vector3(4,0,2);
  const motion=new CameraReturn({camera,controls,followCenter,defaultZoom:1.5});
  motion.start();assert.deepEqual(camera.position.toArray(),[12,7,-3]);
  for(let i=0;i<60;i++){actor.x+=.01;motion.update(1/60,actor);if(!motion.active)break;}
  assert.ok(camera.position.distanceTo(actor.clone().add(new Vector3(1.2,3.2,8)))<1e-12);
  assert.equal(camera.zoom,1.5);assert.equal(controls.enableDamping,true);
  assert.deepEqual(followCenter.toArray(),actor.toArray());
});

test('camera defaults migrate older settings and reject invalid return controls',()=>{
  const settings=JSON.parse(fs.readFileSync(new URL('../src/default-settings.json',import.meta.url)));
  delete settings.camera;
  assert.deepEqual(validateSettings(settings).camera,{zoom:1,returnDuration:.85,returnEasing:'smooth'});
  settings.camera={zoom:1.3,returnDuration:2,returnEasing:'ease-out'};
  assert.deepEqual(validateSettings(settings).camera,settings.camera);
  for(const camera of [{zoom:0},{zoom:1,returnDuration:0},{zoom:1,returnEasing:'unknown'}]){
    assert.throws(()=>validateSettings({...settings,camera}));
  }
});
