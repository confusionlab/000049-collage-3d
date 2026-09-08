import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeObjectStates,ObjectStatePlayback,mediaSources,remapMediaSources} from '../src/world-media-settings.js';
import {defaultWorld,validateWorld} from '../src/world-document.js';
import {copySelection,pasteSelection} from '../src/world-selection.js';
const image={type:'image',src:'/images/poster.png'};
const sequence={type:'sequence',frames:['/images/1.png','/images/2.png','/images/3.png'],fps:2,loop:false};
const states=()=>[{id:'default',name:'Still',media:image,trigger:{type:'default'}},{id:'near',name:'Near',media:sequence,trigger:{type:'proximity',radius:5}}];
test('proximity switches visual states, plays at authored FPS, holds and rearms after exit',()=>{
 const clock=new ObjectStatePlayback(),s=states();assert.equal(clock.update(s,1,9).id,'default');
 assert.equal(clock.update(s,1,4).id,'near');assert.equal(clock.frame(sequence,0),0);
 clock.update(s,.5,4);assert.equal(clock.frame(sequence,0),1);
 clock.update(s,10,4);assert.equal(clock.frame(sequence,0),2);
 assert.equal(clock.update(s,0,5.1).id,'near','exit hysteresis');
 assert.equal(clock.update(s,0,6).id,'default');assert.equal(clock.update(s,0,4).id,'near');assert.equal(clock.frame(sequence,0),0);
});
test('loop, pause, default video and editor preview share one frame clock',()=>{
 const clock=new ObjectStatePlayback(),s=states(),media={...sequence,loop:true};s[1].media=media;
 clock.update(s,0,0);clock.update(s,2,0);assert.equal(clock.frame(media,0),1);
 clock.update(s,0,0);assert.equal(clock.frame(media,0),1);
 assert.equal(clock.update(s,0,100,{previewId:'near'}).id,'near');
 const video={type:'video',fps:6,loop:false};clock.time=9;assert.equal(clock.frame(video,2),11);
 clock.time=1;assert.equal(clock.frame(video,2),6);
});
test('state validation rejects unsupported triggers, invalid FPS and untrusted media locations',()=>{
 assert.deepEqual(normalizeObjectStates(states()),states());
 for(const change of [s=>s[0].trigger={type:'proximity'},s=>s[1].trigger.radius=-1,s=>s[1].media.fps=0,s=>s[1].media.loop='yes',s=>s[1].media.frames=['https://evil.invalid/1.png','/images/2.png'],s=>s[1].id='default']){
  const value=structuredClone(states());change(value);assert.throws(()=>normalizeObjectStates(value));
 }
 assert.throws(()=>normalizeObjectStates(Array.from({length:17},(_,i)=>({...states()[1],id:String(i)}))));
});
test('objects preserve shared effects, multiple states and asset references through copies and portable remapping',()=>{
 const doc=defaultWorld();doc.images[0].states=states();doc.images[0].parallax={horizontal:.4,vertical:.2};
 const checked=validateWorld(doc),copy=pasteSelection(checked,copySelection(checked,new Set(['park']))).document.images[1];
 assert.deepEqual(copy.states,checked.images[0].states);assert.notEqual(copy.states,checked.images[0].states);
 assert.equal(copy.states[1].media.frames[0],checked.images[0].states[1].media.frames[0]);
 remapMediaSources(copy,src=>src.replace('/images/','/worlds/images/'));
 assert.ok(mediaSources(copy).every(src=>src.startsWith('/worlds/images/')));
 assert.deepEqual(validateWorld(defaultWorld()),defaultWorld());
});
