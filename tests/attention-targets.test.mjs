import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Object3D,Vector3} from 'three';
import {AttentionTargets} from '../src/attention-targets.js';

test('attention targets keep stable IDs, report motion, and respect visibility',()=>{
  const targets=new AttentionTargets(),point=new Vector3(0,1,2);
  targets.set('sign',{position:point,importance:.9});point.x=99;
  assert.equal(targets.snapshot(1)[0].position.x,0,'caller mutations do not move a static target');
  targets.set('sign',{position:new Vector3(1,1,2),importance:.9});
  let target=targets.snapshot(1,()=>false)[0];
  assert.equal(targets.entries.size,1);assert.equal(target.visible,false);assert.ok(target.motion>.5);
  const held=targets.snapshot(0)[0].motion;assert.equal(targets.snapshot(0)[0].motion,held,'pause must not consume motion');
  for(let i=0;i<60;i++)target=targets.snapshot(1/60)[0];
  assert.ok(target.motion<.01,'stationary targets lose motion salience');
  targets.remove('sign');assert.deepEqual(targets.snapshot(1),[]);
});

test('moving objects resolve world space and hidden ancestors suppress attention',()=>{
  const targets=new AttentionTargets(),parent=new Object3D(),child=new Object3D();parent.add(child);parent.position.x=3;child.position.set(1,2,3);
  targets.set('moving',{object:child});
  assert.deepEqual(targets.snapshot(.1)[0].position.toArray(),[4,2,3]);
  parent.visible=false;assert.equal(targets.snapshot(.1)[0].visible,false);
  parent.visible=true;child.position.x+=.2;assert.ok(targets.snapshot(.1)[0].motion>0);
  targets.clear();assert.deepEqual(targets.snapshot(.1),[]);
  assert.throws(()=>targets.set('bad',{position:{x:NaN,y:0,z:1}}));
  assert.throws(()=>targets.set('bad',{position:new Vector3(),importance:2}));
});
