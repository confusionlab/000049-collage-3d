import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CaptureCadence,cutContour} from '../src/cut-contour.js';

for(const fps of [5,6,8])for(const refresh of [60,120]) {
  test(`${fps} fps capture is independent of ${refresh} Hz display`,()=>{
    const clock=new CaptureCadence(fps);
    let time=0,count=0;
    for(let i=0;i<refresh*10;i++) {
      const dt=clock.tick(1/refresh);
      if(dt!==null){time+=dt;count++;}
    }
    assert.ok(Math.abs(count-fps*10)<=1,`${count} captured frames`);
    assert.ok(time<=10+1e-9&&time>10-1/fps-.02,'simulation time must not be multiplied by capture rate');
  });
}

test('a stalled tab cannot produce a giant simulation step',()=>{
  const clock=new CaptureCadence(6);
  clock.tick(0);
  assert.ok(clock.tick(30)<=.25);
});

function silhouette(width=100,height=150) {
  const pixels=new Uint8Array(width*height*4);
  for(let y=25;y<125;y++)for(let x=0;x<width;x++) {
    const half=y<45?9:y<83?22:13;
    if(Math.abs(x-width/2)<half)pixels[((height-1-y)*width+x)*4]=255;
  }
  return pixels;
}
function inside(x,y,poly) {
  let result=false;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++) {
    const [xi,yi]=poly[i],[xj,yj]=poly[j];
    if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)result=!result;
  }
  return result;
}
test('scissor contour contains the silhouette and a surrounding background margin',()=>{
  const pixels=silhouette();const poly=cutContour(pixels,100,150,8,0);
  assert.ok(poly.length>=8);
  for(let y=0;y<150;y++)for(let x=0;x<100;x++) {
    if(pixels[((149-y)*100+x)*4])assert.ok(inside(x,y,poly),'must not snip off the subject');
  }
  assert.ok(inside(26,60,poly),'environment remains outside the shoulder');
  assert.ok(!inside(0,0,poly),'outside stays transparent');
  assert.deepEqual(poly,cutContour(pixels,100,150,8,0),'paused frame must be repeatable');
  assert.ok(poly.flat().every(Number.isFinite));
});
test('empty masks produce no bogus cutout',()=>{
  assert.deepEqual(cutContour(new Uint8Array(100*100*4),100,100,6),[]);
});

test('detailed zero-margin cuts follow limb gaps and small silhouette features',()=>{
  const width=100,height=150,pixels=silhouette(width,height);
  // A gap between the legs and a small protruding hand.
  for(let y=92;y<125;y++)for(let x=46;x<55;x++)pixels[((height-1-y)*width+x)*4]=0;
  for(let y=65;y<68;y++)for(let x=72;x<77;x++)pixels[((height-1-y)*width+x)*4]=255;
  const fine=cutContour(pixels,width,height,0,0,1);
  // Give simplification background space to work without removing subject pixels.
  const fineWithMargin=cutContour(pixels,width,height,4,0,1);
  const coarseWithMargin=cutContour(pixels,width,height,4,0,0);
  assert.ok(!inside(50.5,110.5,fine),'leg gap must remain outside the paper');
  assert.ok(inside(75.5,66.5,fine),'small protruding hand must remain in the cutout');
  assert.ok(fineWithMargin.length>coarseWithMargin.length,'detail retains more contour features when background margin permits simplification');
  for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
    if(pixels[((height-1-y)*width+x)*4]) {
      assert.ok(inside(x+.5,y+.5,fine),'fine zero-margin cut must retain subject pixels');
      assert.ok(inside(x+.5,y+.5,fineWithMargin),'fine cut with margin must retain subject pixels');
      assert.ok(inside(x+.5,y+.5,coarseWithMargin),'coarse cut with margin must retain subject pixels');
    }
  }
});

function rectangularMask({teeth=false}={}) {
  const width=256,height=384,pixels=new Uint8Array(width*height*4);
  for(let y=40;y<344;y++)for(let x=80;x<180+(teeth&&y%12<4?4:0);x++) {
    pixels[((height-1-y)*width+x)*4]=255;
  }
  return {pixels,width,height};
}

test('spatial margin and detail variation stay fixed across capture frames',()=>{
  const {pixels,width,height}=rectangularMask({teeth:true});
  const first=cutContour(pixels,width,height,14,0,.5,.8,.9);
  for(const frame of [1,17,600]) {
    assert.deepEqual(cutContour(pixels,width,height,14,frame,.5,.8,.9),first,
      'the same silhouette must not acquire a new cut pattern each frame');
  }
});

test('margin variation cannot add background when margin is zero',()=>{
  const pixels=silhouette();
  const zero=cutContour(pixels,100,150,0,0,1,0,0);
  for(const variation of [.25,.7,1]) {
    assert.deepEqual(cutContour(pixels,100,150,0,12,1,variation,0),zero,
      'zero background margin must remain an exact zero at every variation amount');
  }
});

test('background variation produces both close and generous cuts along one straight side',()=>{
  const {pixels,width,height}=rectangularMask();
  const uniform=cutContour(pixels,width,height,14,0,1,0,0);
  const varied=cutContour(pixels,width,height,14,0,1,1,0);
  const widths=poly=>{
    const result=[];
    // Stay away from the rounded corners and measure retained background pixels.
    for(let y=70;y<314;y+=12) {
      let x=0;
      while(x<80&&!inside(x+.5,y+.5,poly))x++;
      result.push(80-x);
    }
    return result;
  };
  assert.ok(widths(uniform).every(width=>width===14),'baseline has constant width');
  const localWidths=widths(varied);
  assert.ok(Math.min(...localWidths)<7,'some regions should cut close to the subject');
  assert.ok(Math.max(...localWidths)>21,'other regions should retain a generous patch');
  assert.ok(new Set(localWidths).size>5,'variation should create a range of local widths');
  for(let y=40;y<344;y+=3)for(let x=80;x<180;x+=3) {
    assert.ok(inside(x+.5,y+.5,varied),'varying background width must retain the rectangular subject');
  }
});

test('detail variation mixes simplified regions with regions retaining fine features',()=>{
  const {pixels,width,height}=rectangularMask({teeth:true});
  const uniform=cutContour(pixels,width,height,0,0,.5,0,0);
  const varied=cutContour(pixels,width,height,0,0,.5,0,1);
  const localCornerCounts=poly=>{
    const regions=[0,0,0,0];
    for(const [x,y] of poly) {
      if(x>=180&&y>=48&&y<336)regions[Math.floor((y-48)/72)]++;
    }
    return regions;
  };
  assert.ok(localCornerCounts(uniform).every(count=>count>=20),'uniform detail retains the repeated small contour corners');
  const regions=localCornerCounts(varied);
  assert.ok(Math.max(...regions)>=20,'at least one region must retain fine contour corners');
  assert.ok(Math.min(...regions)<=12,'another region must simplify the same-sized features with fewer corners');
  assert.notDeepEqual(varied,uniform);
  assert.ok(varied.flat().every(Number.isFinite));
});

for(const margin of [0,1]) {
  test(`detail variation retains every curved subject pixel and thin protrusion at margin ${margin}`,()=>{
    const width=384,height=384,pixels=new Uint8Array(width*height*4);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
      const circle=(x-192)**2+(y-192)**2<=80**2;
      const protrusion=x>=270&&x<=285&&y>=181&&y<=184;
      if(circle||protrusion)pixels[((height-1-y)*width+x)*4]=255;
    }
    const contour=cutContour(pixels,width,height,margin,0,1,1,1);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
      if(pixels[((height-1-y)*width+x)*4]) {
        assert.ok(inside(x+.5,y+.5,contour),`subject pixel (${x}, ${y}) must remain inside the cutout`);
      }
    }
  });
}

test('per-frame cut variation changes each photograph, is repeatable, and respects zero margin',()=>{
  const pixels=silhouette(),args=[pixels,100,150,7];
  const first=cutContour(...args,1,.83,.33,.65,1);
  const second=cutContour(...args,2,.83,.33,.65,1);
  assert.notDeepEqual(first,second,'different exposures need different cut shapes');
  assert.deepEqual(first,cutContour(...args,1,.83,.33,.65,1),'paused exposure stays identical');
  assert.deepEqual(cutContour(...args,1,.83,.33,.65,0),cutContour(...args,2,.83,.33,.65,0),'zero temporal amount restores a fixed pattern');
  for(const frame of [0,1,2,3,4,5])for(const margin of [0,1,7]){
    const contour=cutContour(pixels,100,150,margin,frame,.83,1,1,1);
    for(let y=0;y<150;y++)for(let x=0;x<100;x++)if(pixels[((149-y)*100+x)*4])assert.ok(inside(x+.5,y+.5,contour),'changing cuts must preserve the figure');
    if(margin===0){assert.ok(!inside(0,0,contour));assert.ok(!inside(26,60,contour),'zero margin must not gain background');}
  }
});

test('margin temporal variation does not implicitly jitter detail when it is independently disabled',()=>{
  const {pixels,width,height}=rectangularMask({teeth:true});
  const zeroMargin=cutContour(pixels,width,height,0,1,.5,0,0,1,0);
  assert.deepEqual(zeroMargin,cutContour(pixels,width,height,0,2,.5,0,0,1,0),
    'zero margin and zero detail temporal must remain fixed even if margin temporal is enabled');
  const first=cutContour(pixels,width,height,12,1,.5,0,0,1,0);
  const next=cutContour(pixels,width,height,12,2,.5,0,0,1,0);
  assert.notDeepEqual(first,next,'margin temporal must work with zero spatial variation');
});

test('detail temporal changes contour simplification without changing the background width field',()=>{
  const {pixels,width,height}=rectangularMask({teeth:true});
  const bounds=contour=>[Math.min(...contour.map(p=>p[0])),Math.max(...contour.map(p=>p[0])),
    Math.min(...contour.map(p=>p[1])),Math.max(...contour.map(p=>p[1]))];
  const fixed=cutContour(pixels,width,height,12,1,.5,0,0,0,0);
  const first=cutContour(pixels,width,height,12,1,.5,0,0,0,1);
  const next=cutContour(pixels,width,height,12,2,.5,0,0,0,1);
  assert.notDeepEqual(first,next,'detail temporal must change the simplification independently');
  assert.deepEqual(bounds(first),bounds(fixed),'detail temporal cannot expand or shrink the fixed background width field');
  assert.deepEqual(bounds(next),bounds(fixed));
  assert.deepEqual(first,cutContour(pixels,width,height,12,1,.5,0,0,0,1),'the same exposure must remain repeatable');
  assert.deepEqual(fixed,cutContour(pixels,width,height,12,200,.5,0,0,0,0),'zero temporal values must make both fields independent of frame');
  assert.deepEqual(cutContour(pixels,width,height,12,1,.5,.5,.5,.6),cutContour(pixels,width,height,12,1,.5,.5,.5,.6,.6),
    'legacy callers with one temporal argument must retain shared temporal behavior');
});
