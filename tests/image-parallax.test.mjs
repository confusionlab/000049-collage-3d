import test from 'node:test';
import assert from 'node:assert/strict';
import {imageParallaxOffset} from '../src/image-parallax.js';
import {defaultWorld,validateWorld} from '../src/world-document.js';
const layer={x:0,z:0,width:6,parallax:{horizontal:1,vertical:1}};
const view={height:4,viewWidth:12,viewHeight:8};
const offset=(position,changes={})=>imageParallaxOffset({...layer,...changes},position,view);

test('parallax axes disable independently, reverse, and use X/Z movement',()=>{
  assert.deepEqual(offset({x:5,z:5},{parallax:{horizontal:0,vertical:0}}),{x:0,z:0});
  assert.deepEqual(imageParallaxOffset({...layer,parallax:undefined},{x:5,z:5}),{x:0,z:0});
  assert.deepEqual(offset({x:0,z:0}),{x:0,z:0});
  const a=offset({x:2,z:3}),b=offset({x:2,z:3},{parallax:{horizontal:-1,vertical:0}});
  assert.ok(a.x>0&&a.z>0);assert.equal(b.x,-a.x);assert.equal(b.z,0);
  assert.equal(offset({x:2,z:-9}).x,a.x);assert.equal(offset({x:9,z:3}).z,a.z);
});
test('distant authored objects cannot accumulate travel or drift on repeat visits',()=>{
  const far={...layer,x:850,z:-900},before=structuredClone(far);
  for(const x of [-1e9,-1000,0,1000,1e9]){
    const result=imageParallaxOffset(far,{x,z:-x},view);
    assert.ok(Math.abs(result.x)<=3&&Math.abs(result.z)<=2);
  }
  assert.deepEqual(imageParallaxOffset(far,{x:852,z:-897},view),offset({x:2,z:3}));
  assert.deepEqual(far,before);
  const first=offset({x:1,z:2});offset({x:1e6,z:-1e6});assert.deepEqual(offset({x:1,z:2}),first);
});
test('wide views retain a smooth local response at distant visible objects',()=>{
  const far={...layer,x:100,z:80},wide={height:4,viewWidth:240,viewHeight:180};
  const a=imageParallaxOffset(far,{x:0,z:0},wide),b=imageParallaxOffset(far,{x:10,z:10},wide);
  assert.ok(b.x-a.x>.1&&b.z-a.z>.05,'zoomed-out movement must remain measurable');
  assert.ok(Math.abs(a.x)<3&&Math.abs(a.z)<2);
  const near=imageParallaxOffset(far,{x:10,z:10},{...wide,viewWidth:240.001});
  assert.ok(Math.abs(near.x-b.x)<.0001,'no viewport-entry or zoom threshold jumps');
});
test('parallax validation preserves legacy worlds and round trips both axes',()=>{
  const old=defaultWorld();assert.deepEqual(validateWorld(old),old);
  const world=defaultWorld();world.images[0].parallax={horizontal:-.42,vertical:.67,unknown:true};
  const saved=validateWorld(world);assert.deepEqual(saved.images[0].parallax,{horizontal:-.42,vertical:.67});
  assert.deepEqual(validateWorld(JSON.parse(JSON.stringify(saved))),saved);
  for(const invalid of [null,[],3,{horizontal:1.01},{vertical:-1.01},{vertical:NaN},{horizontal:'0.4'},{horizontal:null}]){
    world.images[0].parallax=invalid;assert.throws(()=>validateWorld(world));
  }
});

test('flat and perspective renderers move images without changing source geometry or static cutout cache',async()=>{
  const Canvas=await import('@napi-rs/canvas');
  const THREE=await import('three');
  const {FlatWorld}=await import('../src/flat-world.js');
  const {createPaperWorld}=await import('../src/paper-world.js');
  const originalDocument=globalThis.document,originalImage=globalThis.Image;
  const source=Canvas.createCanvas(60,40),ctx=source.getContext('2d');ctx.fillStyle='#ee1010';ctx.fillRect(0,0,60,40);
  const bytes=source.toBuffer('image/png');
  globalThis.document={createElement:()=>Canvas.createCanvas(1,1)};
  globalThis.Image=class extends Canvas.Image{set src(value){super.src=bytes;}};
  try{
    const world=defaultWorld();Object.assign(world.images[0],{x:0,z:0,width:3,parallax:{horizontal:1,vertical:1},cutout:{enabled:true,playback:'static',resolution:192}});
    const canvas=Canvas.createCanvas(1200,700),flat=new FlatWorld(canvas);await flat.ready;await flat.setDocument(world);flat.resize(1200,700);
    const center=()=>{
      const pixels=canvas.getContext('2d').getImageData(0,0,1200,700).data;let x=0,y=0,n=0;
      for(let i=0;i<pixels.length;i+=4)if(pixels[i]>150&&pixels[i+1]<60&&pixels[i+2]<60){const p=i/4;x+=p%1200;y+=Math.floor(p/1200);n++;}
      assert.ok(n>100);return {x:x/n,y:y/n};
    };
    flat.draw({parallaxPosition:{x:0,z:0}});const before=center(),raster=flat.images[0].cutoutRaster;
    flat.draw({parallaxPosition:{x:2,z:1},frame:9});const after=center();
    assert.ok(after.x>before.x+10&&after.y>before.y+5);
    assert.equal(flat.images[0].cutoutRaster,raster);assert.equal(flat.images[0].x,0);assert.equal(flat.images[0].z,0);
    const scene=new THREE.Scene(),paper=await createPaperWorld(scene);await paper.setDocument(world);
    paper.update(new THREE.Vector3(),0,0);const mesh=paper.picture.children[0],texture=mesh.material.map.image;
    paper.update(new THREE.Vector3(2,0,1),.016,9);
    assert.ok(mesh.position.x>0&&mesh.position.y<1);assert.equal(mesh.position.z,0);assert.equal(mesh.material.map.image,texture);
    paper.dispose();
  }finally{globalThis.document=originalDocument;globalThis.Image=originalImage;}
});
