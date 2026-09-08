import { tornPaperEdge } from './torn-paper.js';

export const DEFAULT_IMAGE_CUTOUT=Object.freeze({enabled:true,mode:'keep',playback:'static',paths:Object.freeze([]),margin:6,marginVariation:.33,marginTemporal:0,detail:.83,detailVariation:.65,detailTemporal:0,edgeWidth:5,edgeDirection:'outward',edgeVariation:.49,edgeTemporal:0,edgeStraightBias:.75,resolution:768});

// Shared with the project-file validator; importing this module does not require a DOM.
export function normalizeImageCutout(input){
  if(input===undefined)return undefined;
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid image cutout.');
  const out={...DEFAULT_IMAGE_CUTOUT,...input};
  if(typeof out.enabled!=='boolean'||!['keep','hole'].includes(out.mode))throw Error('Invalid image cutout mode.');
  if(!['outward','inward'].includes(out.edgeDirection))throw Error('Invalid image cutout edge direction.');
  if(!['static','dynamic'].includes(out.playback))throw Error('Invalid image cutout playback.');
  const result={enabled:out.enabled,mode:out.mode,playback:out.playback,edgeDirection:out.edgeDirection};
  if(!Array.isArray(out.paths)||out.paths.length>64)throw Error('Invalid image cutout paths.');
  let total=0;
  result.paths=out.paths.map(path=>{
    if(!Array.isArray(path)||path.length<3||path.length>2048||(total+=path.length)>131072)throw Error('Invalid image cutout path.');
    return path.map(point=>{
      if(!Array.isArray(point)||point.length!==2||point.some(n=>typeof n!=='number'||!Number.isFinite(n)||n<0||n>1))throw Error('Invalid image cutout point.');
      return [...point];
    });
  });
  if(input.pathOperations!==undefined){
    if(!Array.isArray(input.pathOperations)||input.pathOperations.length!==result.paths.length||input.pathOperations.some(op=>!['add','subtract'].includes(op)))throw Error('Invalid mask operations.');
    result.pathOperations=[...input.pathOperations];
  }
  for(const key of ['margin','marginVariation','marginTemporal','detail','detailVariation','detailTemporal','edgeWidth','edgeVariation','edgeTemporal','edgeStraightBias','resolution']){
    const min=key==='resolution'?192:0,max=key==='resolution'?1536:key==='margin'?128:key==='edgeWidth'?64:1;
    if(typeof out[key]!=='number'||!Number.isFinite(out[key])||out[key]<min||out[key]>max)throw Error(`Invalid image cutout ${key}.`);
    result[key]=key==='resolution'?Math.round(out[key]):out[key];
  }
  return result;
}

// Rasterize the union first: overlapping keep paths never punch holes in each other.
export function imageSelectionMask(alpha,width,height,paths=[],mode='keep',operations=[]){
  const selected=new Uint8Array(width*height);
  if(paths.length){
    if(operations[0]==='subtract')selected.fill(1);
    for(const [index,path] of paths.entries())for(let y=0;y<height;y++){
      const scan=(y+.5)/height,hits=[];
      for(let i=0;i<path.length;i++){
        const a=path[i],b=path[(i+1)%path.length];
        if((a[1]>scan)!==(b[1]>scan))hits.push((a[0]+(scan-a[1])*(b[0]-a[0])/(b[1]-a[1]))*width);
      }
      hits.sort((a,b)=>a-b);
      for(let i=0;i+1<hits.length;i+=2)for(let x=Math.max(0,Math.ceil(hits[i]-.5));x<Math.min(width,Math.ceil(hits[i+1]-.5));x++)selected[y*width+x]=operations[index]==='subtract'?0:1;
    }
  }
  const result=new Uint8Array(alpha.length);
  for(let i=0;i<alpha.length;i++)result[i]=alpha[i]>8&&(!paths.length||(mode==='hole'?!selected[i]:selected[i]))?1:0;
  return result;
}

function noise(x,y){
  const hash=(a,b)=>{const n=Math.sin(a*127.1+b*311.7)*43758.5453;return n-Math.floor(n);};
  const ix=Math.floor(x),iy=Math.floor(y),u=(x-ix)**2*(3-2*(x-ix)),v=(y-iy)**2*(3-2*(y-iy));
  return (hash(ix,iy)*(1-u)+hash(ix+1,iy)*u)*(1-v)+(hash(ix,iy+1)*(1-u)+hash(ix+1,iy+1)*u)*v;
}

export function expandImageMask(mask,width,height,settings,frame=0){
  const radius=settings.margin;
  if(radius===0)return mask.slice();
  const d=new Float32Array(mask.length),diagonal=Math.SQRT2;
  for(let i=0;i<mask.length;i++)d[i]=mask[i]?0:width+height;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x;
    if(x)d[i]=Math.min(d[i],d[i-1]+1);
    if(y)d[i]=Math.min(d[i],d[i-width]+1);
    if(x&&y)d[i]=Math.min(d[i],d[i-width-1]+diagonal);
    if(x+1<width&&y)d[i]=Math.min(d[i],d[i-width+1]+diagonal);
  }
  for(let y=height-1;y>=0;y--)for(let x=width-1;x>=0;x--){
    const i=y*width+x;
    if(x+1<width)d[i]=Math.min(d[i],d[i+1]+1);
    if(y+1<height)d[i]=Math.min(d[i],d[i+width]+1);
    if(x&&y+1<height)d[i]=Math.min(d[i],d[i+width-1]+diagonal);
    if(x+1<width&&y+1<height)d[i]=Math.min(d[i],d[i+width+1]+diagonal);
  }
  const spatial=settings.marginVariation,time=settings.marginTemporal,spread=spatial*.95+time*.5;
  const lo=radius*Math.max(0,1-spread),hi=radius*(1+spread),scale=384/Math.max(width,height);
  const result=new Uint8Array(d.length);
  for(let i=0;i<d.length;i++){
    const distance=d[i];
    if(distance<=lo){result[i]=1;continue;}if(distance>hi)continue;
    const x=i%width*scale*.027,y=Math.floor(i/width)*scale*.027;
    const local=radius*Math.max(0,1+spatial*.95*(noise(x+11.7,y+4.3)-.5)*2+time*(noise(x+frame*13.71,y+frame*7.91)-.5));
    result[i]=distance<=local?1:0;
  }
  return result;
}

// Clockwise islands and counterclockwise holes are all retained. Right turns
// separate components touching at a single pixel corner instead of joining them.
export function traceImageMask(mask,width,height){
  const edges=new Map(),stride=width+1,filled=(x,y)=>x>=0&&y>=0&&x<width&&y<height&&mask[y*width+x];
  const add=(x,y,nx,ny)=>{const key=y*stride+x;if(!edges.has(key))edges.set(key,[]);edges.get(key).push(ny*stride+nx);};
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(filled(x,y)){
    if(!filled(x,y-1))add(x,y,x+1,y);if(!filled(x+1,y))add(x+1,y,x+1,y+1);
    if(!filled(x,y+1))add(x+1,y+1,x,y+1);if(!filled(x-1,y))add(x,y+1,x,y);
  }
  const loops=[];
  while(edges.size){
    const start=edges.keys().next().value,points=[];let key=start,previous=null;
    do{
      points.push([key%stride,Math.floor(key/stride)]);const options=edges.get(key);if(!options)break;
      let pick=0;
      if(previous!==null&&options.length>1){
        const ax=key%stride-previous%stride,ay=Math.floor(key/stride)-Math.floor(previous/stride);
        let best=-Infinity;
        options.forEach((n,i)=>{const bx=n%stride-key%stride,by=Math.floor(n/stride)-Math.floor(key/stride),cross=ax*by-ay*bx,dot=ax*bx+ay*by;const score=cross>0?3:dot>0?2:cross<0?1:0;if(score>best){best=score;pick=i;}});
      }
      const next=options.splice(pick,1)[0];if(!options.length)edges.delete(key);previous=key;key=next;
    }while(key!==start);
    if(points.length>=3){const area=points.reduce((sum,p,i)=>{const q=points[(i+1)%points.length];return sum+p[0]*q[1]-q[0]*p[1];},0)/2;loops.push({points,area,hole:area<0});}
  }
  return loops;
}

function simplifyLoop(points,settings,frame,scale){
  let opposite=1;
  for(let i=2;i<points.length;i++)if((points[i][0]-points[0][0])**2+(points[i][1]-points[0][1])**2>(points[opposite][0]-points[0][0])**2+(points[opposite][1]-points[0][1])**2)opposite=i;
  const simplify=arc=>{
    const keep=new Uint8Array(arc.length);keep[0]=keep[arc.length-1]=1;const stack=[[0,arc.length-1]];
    while(stack.length){
      const [first,last]=stack.pop(),a=arc[first],b=arc[last],dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy;let max=1,index=-1;
      for(let i=first+1;i<last;i++){
        const p=arc[i],t=length?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length)):0;
        const detail=Math.max(0,Math.min(1,settings.detail+settings.detailVariation*(noise(p[0]/scale*.027+173,p[1]/scale*.027+89)-.5)+settings.detailTemporal*(noise(p[0]/scale*.027+frame*13.7,p[1]/scale*.027+frame*7.9)-.5)));
        const tolerance=(.25+3*(1-detail)**2)*scale,ratio=((p[0]-a[0]-t*dx)**2+(p[1]-a[1]-t*dy)**2)/(tolerance*tolerance);
        if(ratio>max){max=ratio;index=i;}
      }
      if(index>=0){keep[index]=1;stack.push([first,index],[index,last]);}
    }
    return arc.filter((_,i)=>keep[i]);
  };
  const result=[...simplify(points.slice(0,opposite+1)).slice(0,-1),...simplify([...points.slice(opposite),points[0]]).slice(0,-1)];
  return result.length>=3?result:points;
}

// Static layers flatten once, even when temporal values have been configured.
export function imageCutoutFrame(cutout,frame=0){
  const animated=cutout?.enabled!==false&&cutout?.playback==='dynamic'&&(cutout.marginTemporal||cutout.detailTemporal||cutout.edgeTemporal);
  return animated&&Number.isFinite(frame)?Math.max(0,Math.floor(frame)):0;
}

const cache=new WeakMap(),preparedCache=new WeakMap();
const canvasOf=(width,height)=>{const canvas=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(width,height):document.createElement('canvas');canvas.width=width;canvas.height=height;return canvas;};
export function renderImageCutout(image,cutout,frame=0){
  const originalWidth=image.naturalWidth||image.videoWidth||image.width,originalHeight=image.naturalHeight||image.videoHeight||image.height;
  if(!(originalWidth>0&&originalHeight>0))throw Error('Image must be loaded before cutting.');
  const seed=imageCutoutFrame(cutout,frame);
  // Look up before deep normalization/cloning; serialization still observes
  // in-place path edits. Reject omitted invalid scalar fields before they can
  // alias defaults through JSON's omission semantics.
  if(cutout&&typeof cutout==='object')for(const name of Object.keys(cutout)){
    const value=cutout[name];
    if(name in DEFAULT_IMAGE_CUTOUT&&(value===undefined||typeof value==='function'||typeof value==='symbol'))normalizeImageCutout(cutout);
  }
  const key=(cutout===undefined?'absent:':'present:')+JSON.stringify([cutout,seed,originalWidth,originalHeight]);
  let entries=cache.get(image);
  if(entries?.has(key))return entries.get(key);
  const settings=normalizeImageCutout(cutout);
  const ratio=Math.min(1,(settings?.resolution??768)/Math.max(originalWidth,originalHeight));
  const sourceWidth=Math.max(1,Math.round(originalWidth*ratio)),sourceHeight=Math.max(1,Math.round(originalHeight*ratio));
  const padding=settings?.enabled?Math.ceil(settings.margin*2.5+settings.edgeWidth*9+4):0;
  const canvas=canvasOf(sourceWidth+padding*2,sourceHeight+padding*2),ctx=canvas.getContext('2d');
  ctx.drawImage(image,padding,padding,sourceWidth,sourceHeight);
  if(settings?.enabled){
    // Raster/contour preparation does not depend on paper-edge styling. Keep
    // one raster and three contour sets per image so animated tears reuse them.
    const rasterKey=`${originalWidth}:${originalHeight}:${sourceWidth}:${sourceHeight}`;
    let prepared=preparedCache.get(image);
    if(!prepared||prepared.key!==rasterKey){
      const raster=canvasOf(sourceWidth,sourceHeight),rctx=raster.getContext('2d');
      rctx.drawImage(image,0,0,sourceWidth,sourceHeight);
      const rgba=rctx.getImageData(0,0,sourceWidth,sourceHeight).data,alpha=new Uint8Array(sourceWidth*sourceHeight);
      for(let i=0;i<alpha.length;i++)alpha[i]=rgba[i*4+3];
      prepared={key:rasterKey,alpha,contours:new Map()};preparedCache.set(image,prepared);
    }
    const geometrySeed=settings.marginTemporal||settings.detailTemporal?seed:0;
    const geometryKey=JSON.stringify([settings.mode,settings.paths,settings.pathOperations,settings.paths.length?[settings.margin,settings.marginVariation,settings.marginTemporal]:null,settings.detail,settings.detailVariation,settings.detailTemporal,geometrySeed]);
    let loops=prepared.contours.get(geometryKey);
    if(!loops){
      const {alpha}=prepared,mask=imageSelectionMask(alpha,sourceWidth,sourceHeight,settings.paths,settings.mode,settings.pathOperations);
      // Without a drawn path the mask already equals native alpha. Dilation
      // followed by intersection cannot add any source pixels, so skip it.
      const expanded=settings.paths.length?expandImageMask(mask,sourceWidth,sourceHeight,settings,seed):mask;
      for(let i=0;i<expanded.length;i++)if(alpha[i]<=8)expanded[i]=0;
      loops=traceImageMask(expanded,sourceWidth,sourceHeight).map(loop=>({...loop,points:simplifyLoop(loop.points,settings,seed,Math.max(sourceWidth,sourceHeight)/768)}));
      prepared.contours.set(geometryKey,loops);
      while(prepared.contours.size>3)prepared.contours.delete(prepared.contours.keys().next().value);
    }
    const backing=canvasOf(canvas.width,canvas.height),ink=canvasOf(canvas.width,canvas.height),bctx=backing.getContext('2d'),ictx=ink.getContext('2d');
    bctx.beginPath();ictx.beginPath();const fibers=[];
    for(const loop of loops){
      const edge=tornPaperEdge(loop.points,1,settings.edgeVariation,settings.edgeStraightBias,seed,settings.edgeTemporal,settings.edgeWidth,settings.resolution);
      // The same material-side convention applies to islands and holes.
      // Keep/Hole decides what survives; edgeDirection decides which side of
      // that boundary is occupied by exposed white paper.
      const profiles=edge.map(point=>{
        const anchor=[point.inner[0]*.8+point.outer[0]*.2+padding,point.inner[1]*.8+point.outer[1]*.2+padding];
        const sign=loop.hole?-1:1,dx=(point.outer[0]-point.inner[0])*sign,dy=(point.outer[1]-point.inner[1])*sign;
        const outside=settings.edgeDirection==='outward';
        const outer=outside?[anchor[0]+dx,anchor[1]+dy]:anchor;
        const inner=outside?anchor:[anchor[0]-dx,anchor[1]-dy];
        if(settings.edgeWidth>0&&point.random>.97&&point.roughness>.3)fibers.push({outer,normal:point.normal.map(n=>n*sign),random:point.random,roughness:point.roughness});
        return {outer,inner};
      });
      for(const [context,keyName] of [[bctx,'outer'],[ictx,'inner']]){
        if(!profiles.length)continue;context.moveTo(...profiles[0][keyName]);for(let i=1;i<profiles.length;i++)context.lineTo(...profiles[i][keyName]);context.closePath();
      }
    }
    bctx.fillStyle='#fffdf5';bctx.fill('evenodd');ictx.fillStyle='#fff';ictx.fill('evenodd');
    // Source alpha is retained. The backing contributes only the torn edge band,
    // never opaque paper beneath a PNG's unrelated transparent pixels.
    bctx.globalCompositeOperation='destination-out';bctx.drawImage(ink,0,0);
    bctx.globalCompositeOperation='source-over';bctx.strokeStyle='rgba(255,253,245,.7)';bctx.lineWidth=.45;bctx.lineCap='round';
    for(const fiber of fibers){
      const [x,y]=fiber.outer,[nx,ny]=fiber.normal,length=Math.min(2,settings.edgeWidth*.3)*fiber.roughness;
      bctx.beginPath();bctx.moveTo(x-nx*.4,y-ny*.4);bctx.lineTo(x+nx*length,y+ny*length);bctx.stroke();
    }
    ctx.globalCompositeOperation='destination-in';ctx.drawImage(ink,0,0);
    ctx.globalCompositeOperation='destination-over';
    // Put paper down before its shadow. Under destination-over, drawing both
    // together would put the subsequently submitted white fill behind shadow.
    ctx.drawImage(backing,0,0);
    if(settings.edgeWidth>0){ctx.shadowColor='rgba(47,39,29,.3)';ctx.shadowBlur=Math.min(1.5,settings.edgeWidth*.25);ctx.shadowOffsetY=.6;}
    ctx.drawImage(backing,0,0);ctx.shadowColor='transparent';ctx.shadowBlur=0;ctx.shadowOffsetY=0;ctx.globalCompositeOperation='source-over';
  }
  const result={canvas,padding,sourceWidth,sourceHeight};
  if(!entries){entries=new Map();cache.set(image,entries);}entries.set(key,result);while(entries.size>3)entries.delete(entries.keys().next().value);
  return result;
}
