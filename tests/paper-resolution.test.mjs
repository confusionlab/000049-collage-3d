import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AnalogCamera} from '../src/analog-camera.js';

test('paper resolution resizes mask storage live without resizing the photograph',()=>{
  const sizes=[];
  const camera={settings:{edgeResolution:384},width:800,height:600,mask:{setSize:(w,h)=>sizes.push([w,h])}};
  const resize=()=>AnalogCamera.prototype.resizeMask.call(camera);
  resize();assert.deepEqual(sizes.at(-1),[512,384]);
  const original=camera.pixels;resize();assert.equal(camera.pixels,original,'unchanged resolution must reuse storage');
  for(const resolution of [192,768,1024,384]){
    camera.settings.edgeResolution=resolution;resize();
    assert.equal(camera.maskHeight,resolution);
    assert.equal(camera.maskWidth,Math.round(resolution*4/3));
    assert.equal(camera.pixels.length,camera.maskWidth*resolution*4);
    assert.equal(camera.width,800);assert.equal(camera.height,600);
  }
  camera.width=600;resize();assert.deepEqual(sizes.at(-1),[384,384],'aspect change must resize mask width');
});
