import {transformedObject,flushBehaviorSignals} from './object-behavior.js';
import {imageHit} from './image-hit-test.js';
import * as THREE from 'three';
import {WorldObjectMedia} from './world-media.js';
import {imageParallaxOffset} from './image-parallax.js';
import {defaultWorld,validateWorld} from './world-document.js';
import {renderImageCutout,imageCutoutFrame} from './image-cutout.js';

function makePaper(){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
  const ctx=canvas.getContext('2d'), pixels=ctx.createImageData(256,256);
  let state=82441;
  const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
  for(let i=0;i<pixels.data.length;i+=4){
    const grain=(random()-.5)*9;
    pixels.data[i]=239+grain;pixels.data[i+1]=234+grain;pixels.data[i+2]=224+grain;pixels.data[i+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  for(let i=0;i<360;i++){
    const x=random()*256,y=random()*256,dx=(random()-.5)*5,dy=(random()-.5)*3;
    ctx.strokeStyle=`rgba(128,112,88,${.025+random()*.035})`;ctx.lineWidth=.5;
    for(const ox of [-256,0,256])for(const oy of [-256,0,256]){
      ctx.beginPath();ctx.moveTo(x+ox,y+oy);ctx.lineTo(x+dx+ox,y+dy+oy);ctx.stroke();
    }
  }
  return canvas;
}

// A flat sheet coordinate system: +X is right, +Z is down the page.
// pan is a manual offset in CSS pixels; cameraCenter is a followed world point.
export class FlatWorld {
  constructor(canvas,{imageUrl='/images/park-collage-landscape.png'}={}){
    this.canvas=canvas;this.ctx=canvas.getContext('2d');
    this.zoom=1;this.pan=new THREE.Vector2();this.cameraCenter=new THREE.Vector2();
    this.width=1;this.height=1;this.dpr=1;
    this.paper=makePaper();this.pattern=this.ctx.createPattern(this.paper,'repeat');
    this.images=[];this.loadVersion=0;
    const world=defaultWorld();world.images[0].src=imageUrl;
    this.ready=this.setDocument(world);
  }
  async setDocument(input,{reset=false}={}){
    if(!reset&&this.document&&JSON.stringify(input)===JSON.stringify(this.document))return this.document;
    const document=validateWorld(input),version=++this.loadVersion;
    const images=await Promise.all(document.images.map(layer=>new Promise(resolve=>{
      const image=new Image();image.onload=()=>resolve({...layer,image});
      image.onerror=()=>resolve({...layer,image:null});image.src=layer.src;
    })));
    if(version===this.loadVersion){for(const layer of this.images)layer.mediaRuntime?.dispose();this.document=document;this.images=images;for(const layer of images)if((layer.states||layer.behavior?.enabled)&&layer.image)layer.mediaRuntime=new WorldObjectMedia(layer,layer.image);}
    return document;
  }
  animationControllers(){return this.images.filter(l=>l.mediaRuntime?.behavior).map(l=>({id:l.id,name:l.name,behavior:l.mediaRuntime.behavior}));}
  interactAt(x,y,actorPosition){
    for(const layer of [...this.images].reverse()){
      if(!layer.mediaRuntime?.behavior)continue;const shown=layer.shown||layer,center=layer.drawnCenter||this.project(shown),angle=-shown.rotation,dx=x-center.x,dy=y-center.y,w=shown.width*this.scale,h=w*layer.image.naturalHeight/layer.image.naturalWidth;
      const u=.5+(dx*Math.cos(angle)-dy*Math.sin(angle))/w,v=.5+(dx*Math.sin(angle)+dy*Math.cos(angle))/h;
      if((shown.opacity??1)>.01&&imageHit(layer.mediaRuntime.source,u,v,layer.cutout,layer.drawnFrame||0)&&layer.mediaRuntime.behavior.interact(actorPosition))return true;
    }return false;
  }
  interactNearest(actorPosition){
    const objects=this.images.filter(l=>l.mediaRuntime?.behavior).sort((a,b)=>a.mediaRuntime.behavior.distance(actorPosition)-b.mediaRuntime.behavior.distance(actorPosition));
    return objects.some(l=>l.mediaRuntime.behavior.interact(actorPosition));
  }
  resize(width,height){
    this.width=Math.max(1,width);this.height=Math.max(1,height);
    this.dpr=Math.min(globalThis.devicePixelRatio||1,2);
    this.canvas.width=Math.round(this.width*this.dpr);this.canvas.height=Math.round(this.height*this.dpr);
  }
  get scale(){return this.height*.17*Math.max(.1,Math.min(8,this.zoom));}
  project(position){
    return {x:this.width*.5+this.pan.x+(position.x-this.cameraCenter.x)*this.scale,
      y:this.height*.7+this.pan.y+(position.z-this.cameraCenter.y)*this.scale};
  }
  screenToWorld(x,y){
    return new THREE.Vector3((x-this.width*.5-this.pan.x)/this.scale+this.cameraCenter.x,0,
      (y-this.height*.7-this.pan.y)/this.scale+this.cameraCenter.y);
  }
  update(dt,actorPosition,{follow=true}={}){
    if(!follow||!actorPosition)return;
    const blend=1-Math.exp(-Math.max(0,Math.min(dt,.25))*4);
    this.cameraCenter.x+=(actorPosition.x-this.cameraCenter.x)*blend;
    this.cameraCenter.y+=(actorPosition.z-this.cameraCenter.y)*blend;
  }
  draw({actorPosition,parallaxPosition=actorPosition,destination,frame=0,dt=0}={}){
    const ctx=this.ctx,w=this.width,h=this.height,origin=this.project({x:0,z:0}),scale=this.scale;
    ctx.setTransform(this.dpr,0,0,this.dpr,0,0);ctx.clearRect(0,0,w,h);
    ctx.fillStyle='#efeae0';ctx.fillRect(0,0,w,h);
    // Grain is fixed to the sheet as the viewport pans and zooms.
    const textureZoom=scale/(this.height*.17);
    ctx.save();ctx.translate(origin.x,origin.y);ctx.scale(textureZoom,textureZoom);
    ctx.fillStyle=this.pattern;
    ctx.fillRect(-origin.x/textureZoom,-origin.y/textureZoom,w/textureZoom,h/textureZoom);
    ctx.restore();
    flushBehaviorSignals(this.images.map(layer=>layer.mediaRuntime));
    for(const layer of this.images){
      if(!layer.image)continue;
      const source=layer.mediaRuntime?.update(dt,parallaxPosition)||layer.image;
      const shown=transformedObject(layer,layer.mediaRuntime?.pose);layer.shown=shown;layer.drawnFrame=frame;
      const imageHeight=shown.width*layer.image.naturalHeight/layer.image.naturalWidth;
      const offset=imageParallaxOffset(shown,parallaxPosition,{height:imageHeight,viewWidth:w/scale,viewHeight:h/scale});
      const center=this.project({x:shown.x+offset.x,z:shown.z+offset.z}),iw=shown.width*scale,ih=imageHeight*scale;
      const cached=layer.cutoutRaster;
      const radius=cached?Math.hypot(cached.canvas.width,cached.canvas.height)*iw/cached.sourceWidth/2:Math.hypot(iw,ih)/2;
      if((cached||!layer.cutout?.enabled)&&(center.x+radius<0||center.x-radius>w||center.y+radius<0||center.y-radius>h))continue;
      const edge=Math.max(.75,scale*.012);
      ctx.save();ctx.translate(center.x,center.y);ctx.rotate(shown.rotation);ctx.globalAlpha=shown.opacity;layer.drawnCenter=center;
      if(layer.cutout?.enabled){
        const key=imageCutoutFrame(layer.cutout,frame);
        if(!layer.cutoutRaster||layer.cutoutFrame!==key||layer.cutoutSource!==source){layer.cutoutRaster=renderImageCutout(source,layer.cutout,frame);layer.cutoutFrame=key;layer.cutoutSource=source;}
        const cut=layer.cutoutRaster,sx=iw/cut.sourceWidth,sy=ih/cut.sourceHeight;
        ctx.drawImage(cut.canvas,-iw/2-cut.padding*sx,-ih/2-cut.padding*sy,cut.canvas.width*sx,cut.canvas.height*sy);
        ctx.restore();continue;
      }
      ctx.save();ctx.shadowColor='rgba(66,49,30,.17)';ctx.shadowBlur=scale*.07;ctx.shadowOffsetX=scale*.014;ctx.shadowOffsetY=scale*.035;
      ctx.fillStyle='#f7f2e8';ctx.fillRect(-iw/2-edge,-ih/2-edge,iw+edge*2,ih+edge*2);
      ctx.restore();ctx.drawImage(source,-iw/2,-ih/2,iw,ih);ctx.restore();
    }
    // Authored focus points are small printed markers on the collage sheet.
    for(const target of this.document?.attention||[]){
      const p=this.project(target),radius=Math.max(4,scale*.1);
      ctx.save();ctx.translate(p.x,p.y);ctx.beginPath();
      for(let i=0;i<20;i++){const angle=i/20*Math.PI*2,r=radius*(1+.045*Math.sin(i*7.3));const x=Math.cos(angle)*r,y=Math.sin(angle)*r;i?ctx.lineTo(x,y):ctx.moveTo(x,y);}
      ctx.closePath();ctx.fillStyle='#b95e43';ctx.shadowColor='#59433235';ctx.shadowBlur=3;ctx.shadowOffsetY=1;ctx.fill();
      ctx.shadowColor='transparent';ctx.strokeStyle='#f6ead3';ctx.lineWidth=Math.max(1,radius*.13);ctx.beginPath();ctx.arc(0,0,radius*.45,0,Math.PI*2);ctx.stroke();ctx.restore();
    }
    if(destination){
      const target=this.project(destination),r=scale*.13;
      ctx.save();ctx.strokeStyle='rgba(97,80,59,.55)';ctx.lineWidth=1.2;ctx.setLineDash([3,4]);
      ctx.beginPath();ctx.arc(target.x,target.y,r,0,Math.PI*2);ctx.stroke();
      ctx.setLineDash([]);ctx.fillStyle='rgba(97,80,59,.45)';ctx.beginPath();ctx.arc(target.x,target.y,2,0,Math.PI*2);ctx.fill();ctx.restore();
    }
    if(actorPosition){
      const actor=this.project(actorPosition);
      ctx.save();ctx.translate(actor.x,actor.y);ctx.scale(scale*.32,scale*.075);
      const shadow=ctx.createRadialGradient(0,0,0,0,0,1);
      shadow.addColorStop(0,'rgba(61,47,30,.22)');shadow.addColorStop(.5,'rgba(61,47,30,.10)');shadow.addColorStop(1,'rgba(61,47,30,0)');
      ctx.fillStyle=shadow;ctx.fillRect(-1,-1,2,2);ctx.restore();
    }
  }
}
