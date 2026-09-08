import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {AnalogCamera} from '../src/analog-camera.js';
import {createColorGrade} from '../src/color-grading.js';

function fixture(){
  const uniforms=Object.fromEntries(['tExposure','softness','grain','fade','gradeSaturation','gradeContrast','monochrome','seed','focus'].map(key=>[key,{value:0}]));
  for(const key of ['gradeGain','gradeShadows','gradeMidtones','gradeHighlights'])uniforms[key]={value:new Vector3()};
  const camera={width:100,frame:4,settings:{shutter:.48,softness:0,grain:0,fade:0},colorGrade:createColorGrade(),
    targets:[0,1,2].map(id=>({texture:{id}})),material:{uniforms},camera:{position:new Vector3(0,1,5)},
    renderer:{setRenderTarget(){},render(){}},quad:{render(){}},accumulationQuad:{render(){}},
    accumulationMaterial:{uniforms:{previous:{},blend:{}}},renderMask(){},compose(){},updateImperfections(){}};
  return camera;
}

test('dense shutter capture preserves fallback elapsed time and finishes at the latest pose',()=>{
  for(const dt of [1/12,1/6,1/3]){
    const camera=fixture(),times=[];let elapsed=0;
    camera.renderer.render=()=>times.push(elapsed);
    AnalogCamera.prototype.capture.call(camera,dt,delta=>{elapsed+=delta;},true);
    assert.ok(Math.abs(elapsed-dt)<1e-12,'more samples must not speed up the animation');
    assert.equal(times.length,camera.lastShutterSamples);
    assert.ok(Math.abs(times.at(-1)-dt)<1e-12,'latest scene sample supplies current depth');
    assert.ok(times.every((value,index)=>!index||value>times[index-1]));
    assert.ok(camera.material.uniforms.tExposure.value.id>0,'film receives accumulated exposure');
  }
});

test('paused capture renders once; history replay restores even after a rendering failure',()=>{
  const camera=fixture();let renders=0,elapsed=0;
  camera.renderer.render=()=>renders++;
  AnalogCamera.prototype.capture.call(camera,.2,delta=>elapsed+=delta,false);
  assert.equal(renders,1);assert.equal(elapsed,0);assert.equal(camera.frame,4);
  const offsets=[];let restored=false;
  camera.renderer.render=()=>{if(offsets.length===3)throw Error('renderer failure');};
  const history={apply(offset){offsets.push(offset);},restore(){restored=true;}};
  assert.throws(()=>AnalogCamera.prototype.capture.call(camera,.2,()=>assert.fail('history capture cannot advance simulation'),true,history));
  assert.equal(restored,true);assert.equal(offsets.length,3);
});
