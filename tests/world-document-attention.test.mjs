import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultWorld,validateWorld} from '../src/world-document.js';
const focus=()=>({id:'focus',name:'Look here',x:1.5,z:.3,height:1.45,importance:.8});
test('older worlds load with no attention points and keep their images and spawn',()=>{
 const old=defaultWorld();delete old.attention;
 const result=validateWorld(old);
 assert.deepEqual(result.attention,[]);assert.deepEqual(result.images,old.images);assert.deepEqual(result.spawn,old.spawn);
});
test('attention authoring round trips with defaults and known fields only',()=>{
 const world=defaultWorld();world.attention=[{...focus(),extra:'ignored'},{id:'second',x:-2,z:4}];
 const result=validateWorld(JSON.parse(JSON.stringify(world)));
 assert.deepEqual(result.attention[0],focus());assert.equal(result.attention[1].height,1.45);assert.equal(result.attention[1].importance,.8);
 assert.deepEqual(validateWorld(result),result);
});
test('malformed or duplicated attention points cannot enter the saved scene',()=>{
 for(const points of [{},[{...focus(),height:NaN}],[{...focus(),height:-1}],[{...focus(),importance:1.1}],[{...focus(),x:Infinity}],[focus(),focus()],[{...focus(),id:'park'}],Array.from({length:201},(_,i)=>({...focus(),id:String(i)}))]){
  assert.throws(()=>validateWorld({...defaultWorld(),attention:points}));
 }
});
test('new documents and their attention arrays are independent',()=>{
 const a=defaultWorld(),b=defaultWorld();a.attention.push(focus());assert.deepEqual(b.attention,[]);
});
