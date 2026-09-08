import {renderImageCutout} from './image-cutout.js';

// Lazy alpha readback only on clicks, bounded independently of the render cache.
// Cutout canvas identity changes with its settings/frame, so holes and animated
// edges cannot reuse stale hit masks. Faint cast shadows do not intercept clicks.
const alphaCache=new Map();
export function imageHit(image,u,v,cutout,frame=0){
  if(!image||(!image.naturalWidth&&!image.width))return false;
  let source=image,x,y;
  if(cutout?.enabled){
    const result=renderImageCutout(image,cutout,frame);source=result.canvas;
    x=Math.floor(u*result.sourceWidth+result.padding);y=Math.floor(v*result.sourceHeight+result.padding);
  }else{
    x=Math.floor(u*(image.naturalWidth||image.width));y=Math.floor(v*(image.naturalHeight||image.height));
  }
  const width=source.naturalWidth||source.width,height=source.naturalHeight||source.height;
  if(x<0||y<0||x>=width||y>=height)return false;
  let alpha=alphaCache.get(source);
  if(!alpha){
    const canvas=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(width,height):document.createElement('canvas');
    canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(source,0,0);
    const rgba=ctx.getImageData(0,0,width,height).data;alpha=new Uint8Array(width*height);
    for(let i=0;i<alpha.length;i++)alpha[i]=rgba[i*4+3];
    alphaCache.set(source,alpha);if(alphaCache.size>8)alphaCache.delete(alphaCache.keys().next().value);
  }
  return alpha[y*width+x]>=24;
}
