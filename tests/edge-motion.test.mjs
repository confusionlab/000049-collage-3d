import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EdgeMotion} from '../src/edge-motion.js';
import {MotionActivity} from '../src/adaptive-capture.js';

test('edge response preserves the base at zero and adds up to six pixels even with no base rim',()=>{
  const edge=new EdgeMotion();edge.update(1,5);
  for(const base of [0,2.2,10])assert.equal(edge.width(base,0),base);
  assert.equal(edge.extraWidth(),0);
  assert.ok(edge.width(0,1)>5.999&&edge.width(0,1)<=6);
  assert.ok(Math.abs(edge.extraWidth(.5)*2-edge.extraWidth(1))<1e-12);
  assert.equal(edge.width(2.2,1),2.2+edge.extraWidth(1));
  assert.equal(edge.extraWidth(10),edge.extraWidth(1));
  assert.equal(edge.extraWidth(-1),0);
});

test('edge width rises smoothly, rejects breathing noise, and settles gently to the base',()=>{
  const edge=new EdgeMotion();
  for(let i=0;i<120;i++)edge.update(.04+(i%2)*.035,1/60);
  assert.equal(edge.extraWidth(1),0,'quiet movement must not flicker the paper width');
  let last=0;
  for(let i=0;i<30;i++){
    edge.update(1,1/60);
    const width=edge.extraWidth(1);
    assert.ok(width>=last&&width-last<.54,'rise is gradual rather than a six-pixel jump');last=width;
  }
  assert.ok(last>5.5,'strong motion should be apparent within half a second');
  edge.update(0,.1);
  assert.ok(edge.extraWidth(1)<last&&edge.extraWidth(1)>last*.8,'fall should ease rather than snap');
  edge.update(0,10);
  assert.ok(Math.abs(edge.width(2.2,1)-2.2)<2e-6);
});

test('edge smoothing uses elapsed time independent of display or capture frequency',()=>{
  const results=[];
  for(const hz of [30,60,120]){
    const edge=new EdgeMotion();
    for(const [energy,seconds] of [[.3,1],[.9,2],[0,1]])for(let i=0;i<hz*seconds;i++){
      edge.update(energy,1/hz);
      // Reading/rendering the same value at any cadence has no state effect.
      for(let render=0;render<hz/10;render++)edge.width(2.2,.8);
    }
    results.push(edge.extraWidth(1));
  }
  assert.ok(Math.max(...results)-Math.min(...results)<1e-12);
});

test('pause freezes smoothing, response remains editable, and reset or invalid values stay finite',()=>{
  const edge=new EdgeMotion();edge.update(.7,.4);const amount=edge.amount;
  for(const dt of [0,-1,NaN,Infinity])for(let i=0;i<20;i++)assert.equal(edge.update(1,dt),amount);
  assert.equal(edge.extraWidth(.2),edge.extraWidth(1)*.2);
  assert.equal(edge.amount,amount);
  assert.ok(Number.isFinite(edge.update(NaN,.1)));
  assert.ok(Number.isFinite(edge.width(NaN,Infinity)));
  edge.reset();assert.equal(edge.amount,0);assert.equal(edge.width(2.2,1),2.2);
});

test('actual activity measurement drives more white width as world-space movement speeds increase',()=>{
  const widths=[];
  for(const speed of [.01,.3,1]){
    const activity=new MotionActivity(),edge=new EdgeMotion();
    for(let frame=0;frame<240;frame++){
      const x=speed*frame/60;
      const energy=activity.observe([x,1,0,x,1.6,0],1/60);
      edge.update(energy,1/60);
    }
    widths.push(edge.extraWidth(1));
  }
  assert.equal(widths[0],0);
  assert.ok(widths[1]>.5&&widths[1]<4);
  assert.ok(widths[2]>5.9&&widths[2]>widths[1]);
});
