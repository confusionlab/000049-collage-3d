import test from 'node:test';
import assert from 'node:assert/strict';
import {boxSelection,copySelection,pasteSelection,parseSelection,moveSelection,reorderSelection} from '../src/world-selection.js';
const document=()=>({version:1,images:[{id:'photo',src:'/images/test.png',x:0,z:0,width:4,rotation:Math.PI/4}],attention:[{id:'focus',x:8,z:8,height:1.4,importance:.9}],spawn:{x:0,z:0}});
test('marquee tests rotated geometry, partial overlap and focus points, in either direction',()=>{
 const doc=document();assert.equal(boxSelection(doc,{x:2,z:2},{x:2.5,z:2.5}).size,0,'empty corner of the axis-aligned bounds');
 assert.deepEqual([...boxSelection(doc,{x:2.5,z:-.1},{x:3,z:.1})],['photo']);
 assert.deepEqual([...boxSelection(doc,{x:9,z:9},{x:7,z:7})],['focus']);
 assert.equal(boxSelection(doc,{x:-10,z:-10},{x:10,z:10}).size,2);
});
test('repeated paste assigns distinct IDs, preserves stacking order, and shares source references',()=>{
 const doc=document();doc.images.push({...doc.images[0],id:'top',x:1});
 const packet=copySelection(doc,new Set(['photo','top','focus']));let n=0;
 const first=pasteSelection(doc,packet,.3,()=>String(++n)),second=pasteSelection(first.document,packet,.6,()=>String(++n));
 assert.equal(new Set(second.document.images.map(i=>i.id)).size,6);
 assert.deepEqual(second.document.images.slice(-2).map(i=>i.x),[.6,1.6]);
 assert.ok(second.document.images.every(i=>i.src===doc.images[0].src));assert.equal(doc.images.length,2);
 assert.equal(parseSelection('ordinary clipboard text'),null);
 assert.throws(()=>parseSelection(JSON.stringify({...packet,images:[{...packet.images[0],src:'https://example.com/image.png'}]})));
});
test('group movement and paste clamp as a group, and capacity failures leave documents unchanged',()=>{
 const doc=document();doc.images[0].x=999;doc.attention[0].x=997;
 const original=structuredClone(doc);moveSelection(doc,original,new Set(['photo','focus']),10,0);
 assert.equal(doc.images[0].x,1000);assert.equal(doc.attention[0].x,998);
 const packet=copySelection(doc,new Set(['photo','focus']));let n=0;const result=pasteSelection(doc,packet,.6,()=>String(++n));
 assert.equal(result.document.images[1].x,1000);assert.equal(result.document.attention[1].x,998);
 doc.images=Array.from({length:200},(_,i)=>({...doc.images[0],id:String(i)}));const before=structuredClone(doc);
 assert.throws(()=>pasteSelection(doc,packet));assert.deepEqual(doc,before);
});

test('layer order shortcuts move groups one level or to either end without reversing them',()=>{
 const images=['a','b','c','d','e'].map(id=>({id})),ids=new Set(['b','d']);
 const order=(dir,end=false)=>reorderSelection(images,ids,dir,end).map(i=>i.id).join('');
 assert.equal(order(1),'acbed');assert.equal(order(-1),'badce');
 assert.equal(order(1,true),'acebd');assert.equal(order(-1,true),'bdace');
 assert.equal(reorderSelection(images,new Set(['d','e']),1).map(i=>i.id).join(''),'abcde');
 assert.equal(reorderSelection(images,new Set(['a','b']),-1).map(i=>i.id).join(''),'abcde');
 assert.equal(images.map(i=>i.id).join(''),'abcde');
});
