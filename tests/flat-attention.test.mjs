import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera,Vector3} from 'three';
import {flatAttentionPosition} from '../src/flat-attention.js';

test('2D attention rays project exactly onto the sheet marker as character and camera move',()=>{
  for(const actor of [new Vector3(),new Vector3(3,0,-2),new Vector3(-5,0,4)])for(const [width,height] of [[1000,700],[600,800]]){
    const camera=new PerspectiveCamera(38,width/height,.05,70);
    camera.position.copy(actor).add(new Vector3(.35,1.55,5.6));camera.lookAt(actor.clone().add(new Vector3(0,.94,0)));camera.updateMatrixWorld(true);
    const anchor=actor.clone().project(camera),ppm=Math.abs(actor.clone().add(new Vector3(0,1,0)).project(camera).y-anchor.y)*height/2;
    const head=actor.clone().add(new Vector3(0,1.64,0));
    for(const [x,z] of [[1,-2],[-2,-1],[.5,1]]){
      const target=actor.clone().add(new Vector3(x,3,z));
      const actual=flatAttentionPosition(target,actor,head,camera,width,height).project(camera);
      assert.ok(Math.abs((actual.x-anchor.x)*width/2/ppm-x)<1e-9);
      assert.ok(Math.abs(-(actual.y-anchor.y)*height/2/ppm-z)<1e-9);
      target.y=20;
      assert.ok(flatAttentionPosition(target,actor,head,camera,width,height).project(camera).distanceTo(actual)<1e-9,'3D height cannot silently move a 2D focus target away from its marker');
    }
  }
});


test('flat focus mapping preserves fore and aft while crossing depth smoothly',()=>{
  const actor=new Vector3(),head=new Vector3(0,1.64,0),camera=new PerspectiveCamera(38,1000/700,.05,70);
  camera.position.set(0,1.55,5.6);camera.lookAt(0,.94,0);camera.updateMatrixWorld(true);
  const front=flatAttentionPosition(new Vector3(0,1.45,2),actor,head,camera,1000,700);
  const rear=flatAttentionPosition(new Vector3(0,1.45,-2),actor,head,camera,1000,700);
  assert.ok(front.z>head.z,'a front-sheet point must be in front of the body');
  assert.ok(rear.z<head.z,'a rear-sheet point must remain behind the body');
  const a=flatAttentionPosition(new Vector3(1,1.45,-.001),actor,head,camera,1000,700);
  const b=flatAttentionPosition(new Vector3(1,1.45,.001),actor,head,camera,1000,700);
  assert.ok(a.distanceTo(b)<.01,'crossing the depth plane must not cause a jump');
});
