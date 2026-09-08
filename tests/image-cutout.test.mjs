import test from 'node:test';
import assert from 'node:assert/strict';
import * as Canvas from '@napi-rs/canvas';
import { DEFAULT_IMAGE_CUTOUT,normalizeImageCutout,imageCutoutFrame,imageSelectionMask,expandImageMask,traceImageMask,renderImageCutout } from '../src/image-cutout.js';
import { validateWorld,defaultWorld } from '../src/world-document.js';

const box=(x0,y0,x1,y1)=>[[x0,y0],[x1,y0],[x1,y1],[x0,y1]];
test('legacy documents stay cutout-free and explicit cutouts normalize known fields',()=>{
  assert.equal(normalizeImageCutout(undefined),undefined);
  assert.ok(!('cutout' in validateWorld(defaultWorld()).images[0]));
  const normalized=normalizeImageCutout({paths:[box(0,0,1,1)],extra:'ignored'});
  assert.equal(normalized.margin,6);assert.equal(normalized.extra,undefined);
  assert.throws(()=>normalizeImageCutout({paths:[[[0,0],[1,1]]]}));
  assert.throws(()=>normalizeImageCutout({paths:[Array.from({length:2049},()=>[0,0])]}));
  assert.throws(()=>normalizeImageCutout({edgeWidth:-1}));assert.throws(()=>normalizeImageCutout({resolution:1537}));
});
test('keep unions overlapping paths; holes subtract union and source alpha is preserved',()=>{
  const alpha=new Uint8Array(100).fill(255);alpha[55]=0;
  const paths=[box(.1,.1,.6,.9),box(.4,.1,.9,.9)],keep=imageSelectionMask(alpha,10,10,paths),hole=imageSelectionMask(alpha,10,10,paths,'hole');
  assert.equal(keep[44],1);assert.equal(keep[55],0);assert.equal(keep[0],0);
  assert.equal(hole[44],0);assert.equal(hole[0],1);assert.equal(hole[55],0);
  assert.deepEqual(imageSelectionMask(alpha,10,10,[],'hole'),Uint8Array.from(alpha,a=>a?1:0));
});
test('topology traces all disconnected islands, enclosed holes, and corner-touching pixels',()=>{
  const mask=new Uint8Array(144);for(let y=1;y<9;y++)for(let x=1;x<9;x++)mask[y*12+x]=1;
  for(let y=3;y<7;y++)for(let x=3;x<7;x++)mask[y*12+x]=0;
  mask[10*12+10]=1;mask[11*12+11]=1;
  const loops=traceImageMask(mask,12,12);
  assert.equal(loops.filter(l=>l.hole).length,1);assert.equal(loops.filter(l=>!l.hole).length,3);
  assert.equal(loops.reduce((n,l)=>n+l.area,0),mask.reduce((n,v)=>n+v,0));
});
test('margin dilation retains selected pixels and zero margin never changes geometry',()=>{
  const mask=new Uint8Array(64*64);mask[32*64+32]=1;
  const fixed={...DEFAULT_IMAGE_CUTOUT,margin:6,marginVariation:0};
  assert.equal(expandImageMask(mask,64,64,fixed)[32*64+38],1);
  assert.equal(expandImageMask(mask,64,64,fixed)[32*64+39],0);
  assert.deepEqual(expandImageMask(mask,64,64,{...fixed,margin:0,marginTemporal:1},8),mask);
  assert.notDeepEqual(expandImageMask(mask,64,64,{...fixed,marginTemporal:1},1),expandImageMask(mask,64,64,{...fixed,marginTemporal:1},2));
});
globalThis.OffscreenCanvas=class{constructor(w,h){return Canvas.createCanvas(w,h);}};
const pixel=(result,x,y)=>result.canvas.getContext('2d').getImageData(Math.round(x+result.padding),Math.round(y+result.padding),1,1).data;
const source=()=>{const c=Canvas.createCanvas(100,100),ctx=c.getContext('2d');ctx.fillStyle='#bb3322';ctx.fillRect(10,10,70,80);ctx.clearRect(30,30,30,40);ctx.fillRect(88,10,8,10);return c;};
test('native raster preserves PNG holes and islands, with white inner rim and transparent corners',()=>{
  const result=renderImageCutout(source(),{margin:0,edgeWidth:3,edgeVariation:0,detail:1,detailVariation:0});
  assert.equal(pixel(result,0,0)[3],0);assert.equal(pixel(result,45,50)[3],0);
  assert.equal(pixel(result,90,15)[3],255);assert.ok(pixel(result,30,50)[3]>0);
  assert.ok(pixel(result,30,50)[1]>180,'inner hole rim is white paper');
  assert.ok(pixel(result,20,50)[0]>150);assert.ok(pixel(result,20,50)[1]<100);
});
test('native keep and hole paths change the correct alpha regions and preserve transparent PNG gaps',()=>{
  const image=source(),paths=[box(.1,.1,.5,.9)],options={paths,margin:0,edgeWidth:0,detail:1,detailVariation:0};
  const keep=renderImageCutout(image,{...options,mode:'keep'}),hole=renderImageCutout(image,{...options,mode:'hole'});
  assert.equal(pixel(keep,20,50)[3],255);assert.equal(pixel(keep,70,50)[3],0);assert.equal(pixel(keep,40,50)[3],0);
  assert.equal(pixel(hole,20,50)[3],0);assert.equal(pixel(hole,70,50)[3],255);assert.equal(pixel(hole,40,50)[3],0);
});
test('native cache reuses static identity, varies temporal frames, and caps raster dimensions',()=>{
  const image=source(),settings={margin:0};
  assert.equal(renderImageCutout(image,settings,1),renderImageCutout(image,settings,9));
  const changing={...settings,playback:'dynamic',edgeTemporal:1},a=renderImageCutout(image,changing,1),b=renderImageCutout(image,changing,2);
  assert.notEqual(a.canvas,b.canvas);assert.equal(b,renderImageCutout(image,changing,2));
  assert.notDeepEqual(a.canvas.getContext('2d').getImageData(0,0,a.canvas.width,a.canvas.height).data,b.canvas.getContext('2d').getImageData(0,0,b.canvas.width,b.canvas.height).data);
  const large=Canvas.createCanvas(2000,1000),out=renderImageCutout(large,{enabled:false,resolution:768});
  assert.equal(out.sourceWidth,768);assert.equal(out.sourceHeight,384);assert.equal(out.padding,0);
});

test('default margin attaches rim to native alpha and JPEG bounds without a transparent moat',()=>{
  const image=source(),out=renderImageCutout(image,{edgeVariation:0});
  for(let x=8;x<=12;x++)assert.ok(pixel(out,x,50)[3]>0,`PNG rim gap at ${x}`);
  assert.equal(pixel(out,45,50)[3],0);
  const opaque=Canvas.createCanvas(100,100),ctx=opaque.getContext('2d');ctx.fillStyle='#a33';ctx.fillRect(0,0,100,100);
  const jpeg=renderImageCutout(opaque,{edgeVariation:0});
  for(let x=-2;x<=2;x++)assert.ok(pixel(jpeg,x,50)[3]>0,`opaque rim gap at ${x}`);
});

test('cache keys detect edited paths and do not hide invalid explicit settings',()=>{
  const image=source(),settings={margin:0,edgeWidth:0,paths:[box(.1,.1,.5,.9)]};
  const first=renderImageCutout(image,settings);
  settings.paths[0][1][0]=.8;
  assert.notEqual(renderImageCutout(image,settings),first);
  renderImageCutout(image,{});
  assert.throws(()=>renderImageCutout(image,{margin:undefined}));
  renderImageCutout(image,undefined);
  assert.throws(()=>renderImageCutout(image,null));
});

test('edge direction is independent of keep/hole and follows retained material on inner boundaries',()=>{
  const image=Canvas.createCanvas(100,100),ctx=image.getContext('2d');ctx.fillStyle='#b33';ctx.fillRect(0,0,100,100);
  const base={paths:[box(.3,.3,.7,.7)],margin:0,edgeWidth:4,edgeVariation:0,detail:1,detailVariation:0};
  const white=p=>p[0]>240&&p[1]>240&&p[3]>240,red=p=>p[0]>150&&p[1]<100&&p[3]>240;
  for(const mode of ['keep','hole']){
    const outward=renderImageCutout(image,{...base,mode,edgeDirection:'outward'}),inward=renderImageCutout(image,{...base,mode,edgeDirection:'inward'});
    const retained=mode==='keep'?32:28,removed=mode==='keep'?28:32;
    assert.ok(red(pixel(outward,retained,50)),`${mode}: outward preserves printed material`);
    assert.ok(white(pixel(inward,retained,50)),`${mode}: inward occupies printed material`);
    assert.ok(white(pixel(outward,removed,50)),`${mode}: outward occupies removed side`);
    assert.ok(pixel(inward,removed,50)[3]<20,`${mode}: inward leaves removed side transparent apart from subtle shadow`);
    assert.equal(pixel(outward,50,50)[3],mode==='keep'?255:0);assert.equal(pixel(inward,50,50)[3],mode==='keep'?255:0);
  }
  assert.equal(normalizeImageCutout({}).edgeDirection,'outward');assert.equal(normalizeImageCutout({}).edgeWidth,5);
  assert.throws(()=>normalizeImageCutout({edgeDirection:'negative'}));
});

test('edge-only changes reuse source preparation and match a fresh render after cache eviction',()=>{
  const previous=globalThis.OffscreenCanvas;let reads=0;
  globalThis.OffscreenCanvas=class{constructor(w,h){const c=Canvas.createCanvas(w,h),ctx=c.getContext('2d'),get=ctx.getImageData.bind(ctx);ctx.getImageData=(...args)=>{reads++;return get(...args);};return c;}};
  try{
    const image=source();renderImageCutout(image,{playback:'dynamic',edgeTemporal:.5},1);
    const initialReads=reads;
    for(let frame=2;frame<=8;frame++)renderImageCutout(image,{playback:'dynamic',edgeTemporal:.5,edgeWidth:frame,edgeDirection:frame%2?'inward':'outward'},frame);
    assert.equal(reads,initialReads,'edge changes should not read or rasterize source alpha again');
    const settings={playback:'dynamic',edgeTemporal:.5,edgeWidth:4,edgeDirection:'inward'},cached=renderImageCutout(image,settings,9),fresh=renderImageCutout(source(),settings,9);
    assert.deepEqual(cached.canvas.getContext('2d').getImageData(0,0,cached.canvas.width,cached.canvas.height).data,fresh.canvas.getContext('2d').getImageData(0,0,fresh.canvas.width,fresh.canvas.height).data);
  }finally{globalThis.OffscreenCanvas=previous;}
});

test('Static is the default and flattens stored temporal effects into one reusable raster',()=>{
 const image=source(),options={marginTemporal:.7,detailTemporal:.8,edgeTemporal:.9};
 assert.equal(normalizeImageCutout(options).playback,'static');
 const first=renderImageCutout(image,options,0);
 for(const frame of [1,9,200]){
  assert.equal(imageCutoutFrame(options,frame),0);
  assert.equal(renderImageCutout(image,options,frame),first);
 }
 const dynamic={...options,playback:'dynamic'};
 assert.equal(imageCutoutFrame(dynamic,9),9);
 const a=renderImageCutout(image,dynamic,9),b=renderImageCutout(image,dynamic,10);
 assert.notEqual(a.canvas,b.canvas);
 assert.notDeepEqual(a.canvas.getContext('2d').getImageData(0,0,a.canvas.width,a.canvas.height).data,b.canvas.getContext('2d').getImageData(0,0,b.canvas.width,b.canvas.height).data);
 assert.equal(renderImageCutout(image,dynamic,10),b,'paused frame reuses raster');
 const reverted={...dynamic,playback:'static'};
 assert.deepEqual(normalizeImageCutout(reverted).edgeTemporal,.9,'switching modes preserves temporal values');
 assert.equal(renderImageCutout(image,reverted,10),renderImageCutout(image,reverted,500));
 assert.equal(imageCutoutFrame({...dynamic,enabled:false},9),0);
 assert.equal(imageCutoutFrame({playback:'dynamic'},9),0);
 for(const playback of ['animated',true,null])assert.throws(()=>normalizeImageCutout({playback}));
});
