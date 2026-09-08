import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Bone,Group,Quaternion,Vector3} from 'three';
import {PoseHistory} from '../src/pose-history.js';

function fixture(seconds=2.5) {
  const model=new Group(),hip=new Bone(),hand=new Bone();
  model.position.set(4,2,-3);model.rotation.set(.1,.4,.2);model.scale.setScalar(.8);
  model.add(hip);hip.add(hand);hand.position.set(.3,.4,0);
  model.updateMatrixWorld(true);
  let extra=0;
  const history=new PoseHistory(model,{seconds,getExtra:()=>extra,setExtra:value=>{extra=value;}});
  return {model,hip,hand,history,setExtra:value=>{extra=value;},getExtra:()=>extra};
}

test('pose history samples elapsed animation time and interpolates bones and chair amount',()=>{
  const {model,hip,hand,history,setExtra,getExtra}=fixture();
  const rootMatrix=model.matrix.toArray();
  hip.position.set(2,1,-1);
  hip.quaternion.setFromAxisAngle(new Vector3(0,1,0),Math.PI/2);
  hand.position.set(.7,.8,.2);
  setExtra(1);history.record(.4);
  assert.equal(history.time,.4);
  history.apply(-.2);
  assert.deepEqual(hip.position.toArray(),[1,.5,-.5]);
  assert.ok(hip.quaternion.angleTo(new Quaternion().setFromAxisAngle(new Vector3(0,1,0),Math.PI/4))<1e-7);
  assert.ok(hand.position.distanceTo(new Vector3(.5,.6,.1))<1e-12);
  assert.equal(getExtra(),.5);
  assert.deepEqual(model.matrix.toArray(),rootMatrix,'sampling must not change the model root transform');
  assert.ok(hand.matrixWorld.elements.every(Number.isFinite));
});

test('restoring and clamping preserve the latest stored values exactly',()=>{
  const {hip,hand,history,setExtra,getExtra}=fixture();
  hip.position.set(Math.PI,Math.E,1/3);
  hip.quaternion.setFromAxisAngle(new Vector3(1,2,3).normalize(),1.23456789);
  hand.position.set(.123456789,.234567891,.345678912);
  setExtra(.987654321);history.record(.3);
  const latest=[...hip.position.toArray(),...hip.quaternion.toArray(),...hand.position.toArray()];
  for(const offset of [-.15,-100]) {
    history.apply(offset);
    history.restore();
    assert.deepEqual([...hip.position.toArray(),...hip.quaternion.toArray(),...hand.position.toArray()],latest);
    assert.equal(getExtra(),.987654321);
  }
  history.apply(100);
  assert.deepEqual([...hip.position.toArray(),...hip.quaternion.toArray(),...hand.position.toArray()],latest);
  history.apply(-100);
  assert.deepEqual(hip.position.toArray(),[0,0,0],'past offsets clamp to the oldest available pose');
  assert.equal(getExtra(),0);
});

test('history pruning keeps the preceding boundary sample for shutter interpolation',()=>{
  const {hip,history}=fixture(.75);
  for(let step=1;step<=8;step++) {
    hip.position.x=step;
    history.record(.25);
  }
  assert.equal(history.time,2);
  assert.deepEqual(history.samples.map(sample=>sample.time),[1,1.25,1.5,1.75,2],
    'keep the window and exactly one sample preceding its cutoff');
  history.apply(-.875);
  assert.equal(hip.position.x,4.5,'boundary interpolation must use the retained earlier pose');
  history.apply(-10);
  assert.equal(hip.position.x,4,'pruned history must clamp to the retained boundary sample');
});

test('paused updates replace the current sample and reset establishes a fresh baseline',()=>{
  const {hip,history,setExtra,getExtra}=fixture();
  hip.position.x=2;history.record(.1);
  const sampleCount=history.samples.length;
  for(let edit=0;edit<100;edit++) {
    hip.position.x=edit/10;setExtra(edit/100);history.record(0);
  }
  assert.equal(history.time,.1,'pause must not advance the history clock');
  assert.equal(history.samples.length,sampleCount,'paused edits must not create unbounded duplicate samples');
  hip.position.x=-1;history.restore();
  assert.equal(hip.position.x,9.9);assert.equal(getExtra(),.99);
  history.record(-1);
  assert.equal(history.time,.1,'negative elapsed time must not rewind the history');
  history.reset();
  assert.equal(history.time,0);assert.equal(history.samples.length,1);
  hip.position.x=100;history.apply(-100);
  assert.equal(hip.position.x,9.9,'reset must retain only the current pose as its baseline');
});

test('shutter history samples actor travel and heading without advancing navigation',()=>{
  const stage=new Group(),actor=new Group(),model=new Group(),hip=new Bone(),hand=new Bone();
  stage.position.x=5;stage.add(actor);actor.add(model);model.add(hip);hip.add(hand);
  hip.position.y=1;hand.position.x=1;
  actor.position.set(-2,0,1);actor.rotation.y=-.4;
  stage.updateMatrixWorld(true);
  const modelTransform=model.matrix.toArray();
  const history=new PoseHistory(model,{extraObjects:[actor,actor,hip]});
  assert.equal(history.objects.length,3,'duplicate actors and already tracked bones must be stored only once');
  actor.position.set(2,0,3);actor.rotation.y=1.2;
  stage.updateMatrixWorld(true);history.record(.2);
  const latestPosition=actor.position.toArray(),latestRotation=actor.quaternion.toArray();
  const latestHandWorld=hand.matrixWorld.toArray();

  for(let shutterSample=0;shutterSample<3;shutterSample++) {
    history.apply(-.1);
    assert.deepEqual(actor.position.toArray(),[0,0,2]);
    assert.ok(actor.quaternion.angleTo(new Quaternion().setFromAxisAngle(new Vector3(0,1,0),.4))<1e-7);
    const handWorld=new Vector3().setFromMatrixPosition(hand.matrixWorld);
    assert.ok(handWorld.distanceTo(new Vector3(5+Math.cos(.4),1,2-Math.sin(.4)))<1e-12,
      'historical actor translation and yaw must immediately reach the bone world matrices');
    history.restore();
    assert.deepEqual(actor.position.toArray(),latestPosition);
    assert.deepEqual(actor.quaternion.toArray(),latestRotation);
    assert.deepEqual(hand.matrixWorld.toArray(),latestHandWorld);
  }
  assert.equal(history.time,.2,'shutter sampling must not advance navigation time');
  assert.deepEqual(model.matrix.toArray(),modelTransform,'the normalized model transform must stay unchanged');

  const sampleCount=history.samples.length;
  actor.position.x=2.125;actor.rotation.y=1.25;
  history.record(0);
  const pausedPosition=actor.position.toArray(),pausedRotation=actor.quaternion.toArray();
  history.apply(-.1);history.restore();
  assert.equal(history.time,.2);
  assert.equal(history.samples.length,sampleCount,'paused actor edits must replace the latest pose');
  assert.deepEqual(actor.position.toArray(),pausedPosition);
  assert.deepEqual(actor.quaternion.toArray(),pausedRotation);
});
