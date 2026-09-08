import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {inflateSync} from 'node:zlib';
import * as THREE from 'three';
import {DEFAULT_IMPERFECTIONS,imperfectionFrame,IMPERFECTION_TEXTURES} from '../src/film-imperfections.js';
import {AnalogCamera} from '../src/analog-camera.js';
import {validateSettings} from '../src/settings-document.js';
const control={dust:'dustIntensity',smudges:'smudgeIntensity',hair:'hairIntensity'};

test('all three layers coexist with positive strength and deterministic paused photographs',()=>{
  const settings={...DEFAULT_IMPERFECTIONS};
  for(let frame=0;frame<256;frame++){
    const sample=imperfectionFrame(settings,frame);
    assert.deepEqual(sample,imperfectionFrame(settings,frame));
    assert.deepEqual(Object.keys(sample.layers),['dust','smudges','hair']);
    for(const [name,layer] of Object.entries(sample.layers)){
      const maximum=settings.intensity*settings[control[name]];
      assert.ok(layer.opacity>=maximum*(1-settings.variation*.65)&&layer.opacity<=maximum);
      assert.ok(layer.opacity>0);
      assert.ok([layer.angle,layer.scale,layer.flip,...layer.offset].every(Number.isFinite));
    }
  }
});

test('each layer selects eight actual variants without immediate repeats regardless of change rate',()=>{
  for(const frequency of [0,.2,1])for(const variation of [0,1])for(const name of Object.keys(control)){
    const layers=Array.from({length:24},(_,frame)=>imperfectionFrame({...DEFAULT_IMPERFECTIONS,frequency,variation},frame).layers[name]);
    assert.equal(new Set(layers.slice(0,8).map(layer=>layer.variant)).size,8);
    for(let i=1;i<layers.length;i++)assert.notEqual(layers[i].variant,layers[i-1].variant);
  }
});

test('change rate modulates opacity rather than switching layers off; zero variation holds strength and placement',()=>{
  for(const name of Object.keys(control)){
    const fixed=Array.from({length:100},(_,frame)=>imperfectionFrame({...DEFAULT_IMPERFECTIONS,frequency:0},frame).layers[name].opacity);
    assert.equal(new Set(fixed).size,1);
    const varying=Array.from({length:100},(_,frame)=>imperfectionFrame(DEFAULT_IMPERFECTIONS,frame).layers[name].opacity);
    assert.ok(new Set(varying).size>50);
    const slow=imperfectionFrame({...DEFAULT_IMPERFECTIONS,frequency:.01},1).layers[name];
    const fast=imperfectionFrame({...DEFAULT_IMPERFECTIONS,frequency:1},1).layers[name];
    assert.notEqual(slow.opacity,fast.opacity);assert.equal(slow.variant,fast.variant);assert.equal(slow.angle,fast.angle);
    for(let frame=0;frame<30;frame++){
      const layer=imperfectionFrame({...DEFAULT_IMPERFECTIONS,variation:0},frame).layers[name];
      assert.equal(layer.opacity,DEFAULT_IMPERFECTIONS.intensity*DEFAULT_IMPERFECTIONS[control[name]]);
      assert.equal(layer.angle,0);assert.equal(layer.scale,1);assert.equal(layer.flip,1);
      assert.ok(layer.offset.every(value=>value===0));
    }
  }
});

test('master and layer intensities independently disable only the requested marks',()=>{
  for(const changes of [{enabled:false},{intensity:0}]){
    assert.ok(Object.values(imperfectionFrame({...DEFAULT_IMPERFECTIONS,...changes},5).layers).every(layer=>layer.opacity===0));
  }
  for(const [name,key] of Object.entries(control)){
    const baseline=imperfectionFrame(DEFAULT_IMPERFECTIONS,7),muted=imperfectionFrame({...DEFAULT_IMPERFECTIONS,[key]:0},7);
    assert.equal(muted.layers[name].opacity,0);
    for(const other of Object.keys(control))if(other!==name)assert.deepEqual(muted.layers[other],baseline.layers[other]);
  }
  for(const [index,blend] of ['screen','multiply','overlay','soft-light'].entries())assert.equal(imperfectionFrame({...DEFAULT_IMPERFECTIONS,blend},1).blend,index);
});

// Decode the generated grayscale PNGs so sparsity assertions cover runtime
// image pixels, not just the preprocessing manifest's claimed statistics.
function grayscalePng(bytes){
  let width,height,compressed=[];
  for(let offset=8;offset<bytes.length;){
    const length=bytes.readUInt32BE(offset),type=bytes.toString('ascii',offset+4,offset+8),data=bytes.subarray(offset+8,offset+8+length);
    if(type==='IHDR'){width=data.readUInt32BE(0);height=data.readUInt32BE(4);assert.equal(data[8],8);assert.equal(data[9],0);}
    if(type==='IDAT')compressed.push(data);offset+=length+12;
  }
  const raw=inflateSync(Buffer.concat(compressed)),pixels=new Uint8Array(width*height);
  for(let y=0;y<height;y++){
    const filter=raw[y*(width+1)];
    for(let x=0;x<width;x++){
      const index=y*width+x,a=x?pixels[index-1]:0,b=y?pixels[index-width]:0,c=x&&y?pixels[index-width-1]:0;
      let predictor=0;
      if(filter===1)predictor=a;if(filter===2)predictor=b;if(filter===3)predictor=Math.floor((a+b)/2);
      if(filter===4){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);predictor=pa<=pb&&pa<=pc?a:pb<=pc?b:c;}
      assert.ok(filter<=4);pixels[index]=(raw[y*(width+1)+1+x]+predictor)&255;
    }
  }
  return {width,height,pixels};
}

test('runtime atlases contain distinct sparse scan-derived marks with retained provenance',()=>{
  const manifest=JSON.parse(fs.readFileSync('assets/source/film-imperfections/derived/manifest.json'));
  for(const [name,url] of Object.entries(IMPERFECTION_TEXTURES)){
    const entry=manifest.layers[name],bytes=fs.readFileSync('public'+url),image=grayscalePng(bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'),entry.sha256);
    assert.equal(image.width,2048);assert.equal(image.height,1024);
    assert.equal(entry.variants.length,8);assert.equal(new Set(entry.variants.map(variant=>variant.tileSha256)).size,8);
    entry.variants.forEach((variant,index)=>{
      assert.ok(fs.existsSync(variant.source.split('#')[0]));assert.match(variant.sourceSha256,/^[a-f0-9]{64}$/);
      assert.equal(variant.marks.length,name==='dust'?5:1);
      let count=0,peak=0;
      for(let y=0;y<512;y++)for(let x=0;x<512;x++){
        const value=image.pixels[(Math.floor(index/4)*512+y)*image.width+(index%4)*512+x];
        if(value>16)count++;peak=Math.max(peak,value);
      }
      const coverage=count/(512*512);
      assert.equal(coverage,variant.coverageAbove16);assert.equal(peak,variant.peak);assert.ok(peak>=120);
      assert.ok(coverage>0&&coverage<({dust:.002,hair:.006,smudges:.03}[name]),`${name} must remain localized rather than a dense field`);
    });
  }
});

test('camera assigns all scan layers together and reuses the subject mask for local placement',()=>{
  const photo=Object.create(AnalogCamera.prototype);
  photo.imperfections={...DEFAULT_IMPERFECTIONS};photo.frame=3;photo.settings={cutout:true};
  photo.maskWidth=8;photo.maskHeight=8;photo.pixels=new Uint8Array(8*8*4);
  for(let y=1;y<=6;y++)for(let x=3;x<=4;x++)photo.pixels[(y*8+x)*4]=255;
  photo.imperfectionTextures={dust:{id:'dust'},smudges:{id:'smudges'},hair:{id:'hair'}};
  const uniforms={imperfectionBlend:{value:0},imperfectionBounds:{value:new THREE.Vector4()}};
  for(const name of ['Dust','Smudges','Hair'])Object.assign(uniforms,{['tImperfection'+name]:{value:null},
    ['imperfection'+name+'Transform']:{value:new THREE.Vector4()},['imperfection'+name+'Offset']:{value:new THREE.Vector2()},['imperfection'+name+'Opacity']:{value:0}});
  photo.material={uniforms};photo.updateImperfections();
  assert.deepEqual(uniforms.imperfectionBounds.value.toArray(),[3/8,1/8,2/8,6/8]);
  for(const name of ['Dust','Smudges','Hair']){
    assert.equal(uniforms['tImperfection'+name].value,photo.imperfectionTextures[name.toLowerCase()]);
    assert.ok(uniforms['imperfection'+name+'Opacity'].value>0);
  }
  photo.imperfections.hairIntensity=0;photo.updateImperfections();
  assert.equal(uniforms.imperfectionHairOpacity.value,0);assert.ok(uniforms.imperfectionDustOpacity.value>0);
});

test('legacy texture settings migrate into independent layers and reject out-of-range intensities',()=>{
  const document=JSON.parse(fs.readFileSync(new URL('../src/default-settings.json',import.meta.url)));
  document.imperfections={enabled:true,intensity:.4,frequency:.2,variation:.8,blend:'screen',texture:'mixed'};
  const migrated=validateSettings(document).imperfections;
  assert.equal(migrated.texture,undefined);assert.equal(migrated.dustIntensity,1);assert.equal(migrated.smudgeIntensity,.35);assert.equal(migrated.hairIntensity,.7);
  for(const key of Object.values(control))for(const value of [-.1,1.1,NaN,'1']){
    assert.throws(()=>validateSettings({...document,imperfections:{...migrated,[key]:value}}));
  }
});

test('white-edge motion response migrates to zero and validates its saved range',()=>{
  const document=JSON.parse(fs.readFileSync(new URL('../src/default-settings.json',import.meta.url)));
  delete document.photo.edgeMotion;
  assert.equal(validateSettings(document).photo.edgeMotion,0);
  document.photo.edgeMotion=.7;assert.equal(validateSettings(document).photo.edgeMotion,.7);
  for(const value of [-1,1.1,NaN,'1']){document.photo.edgeMotion=value;assert.throws(()=>validateSettings(document));}
});
