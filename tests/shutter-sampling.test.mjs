import {test} from 'node:test';
import assert from 'node:assert/strict';
import {shutterSamples} from '../src/shutter-sampling.js';

test('shutter sample density follows exposure duration including exact thresholds',()=>{
  for(const [duration,count] of [[.000001,8],[.04,8],[.040001,12],[.09,12],[.090001,16],[2,16]]) {
    assert.equal(shutterSamples(duration).length,count);
  }
});

test('shutter samples cover both endpoints in order with normalized gentle bell exposure',()=>{
  for(const duration of [.02,.06,.15])for(const frame of [0,1,31,123456]) {
    const samples=shutterSamples(duration,frame),count=samples.length;
    assert.equal(samples[0].time,0);assert.equal(samples.at(-1).time,1);
    assert.ok(Math.abs(samples.reduce((sum,sample)=>sum+sample.weight,0)-1)<1e-14);
    for(let i=0;i<count;i++) {
      const {time,weight}=samples[i];
      assert.ok(Number.isFinite(time)&&Number.isFinite(weight)&&weight>0);
      assert.ok(time>=0&&time<=1);
      if(i>0)assert.ok(time>samples[i-1].time);
      if(i>0&&i<count-1)assert.ok(time>=(i-.5)/(count-1)&&time<(i+.5)/(count-1));
    }
    const weights=samples.map(sample=>sample.weight);
    assert.ok(Math.min(...weights)/Math.max(...weights)>=.2-1e-14,'endpoints retain at least one fifth of peak exposure weight');
    assert.ok(samples[Math.floor(count/2)].weight>samples[0].weight*4,'mid-exposure has more influence than endpoints');
    assert.ok(new Set(weights.map(weight=>weight.toFixed(8))).size>count/2,'avoid equally weighted ghost replicas');
  }
});

test('temporal jitter is repeatable per frame and changes interior strata across frames',()=>{
  const a=shutterSamples(.1,42),b=shutterSamples(.1,43);
  assert.deepEqual(a,shutterSamples(.1,42));
  assert.notDeepEqual(a,b);
  assert.ok(a.slice(1,-1).every((sample,i)=>sample.time!==b[i+1].time));
});

test('closed shutter has one current-pose sample and invalid inputs are rejected',()=>{
  assert.deepEqual(shutterSamples(0),[{time:1,weight:1}]);
  assert.deepEqual(shutterSamples(0,900),[{time:1,weight:1}]);
  for(const duration of [-.1,NaN,Infinity,undefined])assert.throws(()=>shutterSamples(duration),RangeError);
  for(const frame of [NaN,Infinity,'2'])assert.throws(()=>shutterSamples(.1,frame),TypeError);
});
