import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validateSettings} from '../src/settings-document.js';
const source=JSON.parse(fs.readFileSync(new URL('../src/default-settings.json',import.meta.url),'utf8'));
const fallback={enabled:true,intensity:.35,frequency:.2,variation:.8,blend:'screen',dustIntensity:1,smudgeIntensity:.35,hairIntensity:.7};
const document=()=>({...structuredClone(source),imperfections:{...fallback}});

test('settings without overlays acquire independent layer defaults and retain existing film settings',()=>{
 const old=structuredClone(source);delete old.imperfections;
 const a=validateSettings(old),b=validateSettings(old);
 assert.deepEqual(a.imperfections,fallback);assert.deepEqual(a.photo,validateSettings(source).photo);
 a.imperfections.dustIntensity=.9;assert.equal(b.imperfections.dustIntensity,1);assert.equal(old.imperfections,undefined);
});
test('all blend modes and independent layer endpoints survive validation',()=>{
 for(const blend of ['screen','multiply','overlay','soft-light'])for(const value of [0,1]){
  const doc=document();doc.imperfections={enabled:!!value,intensity:value,frequency:value,variation:value,blend,dustIntensity:value,smudgeIntensity:1-value,hairIntensity:value};
  const result=validateSettings(doc);assert.deepEqual(result.imperfections,doc.imperfections);
  assert.deepEqual(validateSettings(JSON.parse(JSON.stringify(result))),result);
 }
});
test('legacy texture choices migrate to three layers without changing master settings',()=>{
 for(const texture of ['dust','smudges','mixed']){
  const doc=document();doc.imperfections={enabled:false,intensity:.68,frequency:.1,variation:.22,blend:'multiply',texture};
  const normalized=validateSettings(doc).imperfections;
  assert.deepEqual(normalized,{enabled:false,intensity:.68,frequency:.1,variation:.22,blend:'multiply',dustIntensity:1,smudgeIntensity:.35,hairIntensity:.7});
  assert.equal(doc.imperfections.texture,texture,'migration must not mutate the input');
 }
 const partial=document();delete partial.imperfections.smudgeIntensity;partial.imperfections.dustIntensity=.27;
 assert.equal(validateSettings(partial).imperfections.smudgeIntensity,.35);assert.equal(validateSettings(partial).imperfections.dustIntensity,.27);
});
test('invalid overlay groups, unsupported fields and legacy enum values are rejected',()=>{
 for(const value of [null,false,[],{},'dust',{...fallback,texture:'scratches'},{...fallback,texture:null},{...fallback,blend:'color-dodge'},{...fallback,unsupported:1},{...fallback,enabled:1}]){
  assert.throws(()=>validateSettings({...document(),imperfections:value}));
 }
 for(const key of ['enabled','intensity','frequency','variation','blend']){
  const doc=document();delete doc.imperfections[key];assert.throws(()=>validateSettings(doc),key+' must be present in an explicit group');
 }
});
test('master and layer settings reject coercion, nonfinite and out of range values',()=>{
 for(const key of ['intensity','frequency','variation','dustIntensity','smudgeIntensity','hairIntensity'])for(const value of [-.01,1.01,NaN,Infinity,'0.5',null]){
  const doc=document();doc.imperfections[key]=value;assert.throws(()=>validateSettings(doc));
 }
});
