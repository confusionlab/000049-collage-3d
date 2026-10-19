import {transformedObject,flushBehaviorSignals} from './object-behavior.js';
import {imageHit} from './image-hit-test.js';
import * as THREE from 'three';
import {WorldObjectMedia} from './world-media.js';
import {imageParallaxOffset} from './image-parallax.js';
import {defaultWorld,validateWorld} from './world-document.js';
import {renderImageCutout,imageCutoutFrame} from './image-cutout.js';

// The paper world is spatial: the photograph has an edge the person can walk past.
// Texture grain stays attached to the paper instead of swimming with the camera.
function paperTexture() {
  const canvas=document.createElement('canvas');canvas.width=canvas.height=512;
  const ctx=canvas.getContext('2d'), pixels=ctx.createImageData(512,512);
  let state=7319;
  const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
  for(let i=0;i<pixels.data.length;i+=4){
    const grain=(random()-.5)*7;
    pixels.data[i]=238+grain;pixels.data[i+1]=233+grain;pixels.data[i+2]=223+grain;pixels.data[i+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  // Short, quiet fibers; repeat wrapped copies keep the tile edges seamless.
  for(let i=0;i<950;i++){
    const x=random()*512,y=random()*512,dx=(random()-.5)*5,dy=(random()-.5)*2;
    ctx.strokeStyle=`rgba(126,112,89,${.02+random()*.035})`;ctx.lineWidth=.45;
    for(const ox of [-512,0,512])for(const oy of [-512,0,512]){
      ctx.beginPath();ctx.moveTo(x+ox,y+oy);ctx.lineTo(x+dx+ox,y+dy+oy);ctx.stroke();
    }
  }
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.repeat.set(25,25);texture.anisotropy=4;
  return texture;
}
function contactTexture(){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
  const ctx=canvas.getContext('2d'), gradient=ctx.createRadialGradient(64,64,4,64,64,64);
  gradient.addColorStop(0,'rgba(69,59,43,.24)');
  gradient.addColorStop(.35,'rgba(69,59,43,.14)');
  gradient.addColorStop(1,'rgba(69,59,43,0)');
  ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}

export async function createPaperWorld(scene){
  const root=new THREE.Group();root.name='Paper world';
  const grain=paperTexture(), contact=contactTexture();
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(100,100),new THREE.MeshStandardMaterial({
    map:grain,color:0xffffff,roughness:1,metalness:0,
  }));
  floor.name='Seamless paper ground';floor.rotation.x=-Math.PI/2;floor.position.y=-.012;
  floor.receiveShadow=true;root.add(floor);
  const picture=new THREE.Group();picture.name='World photographs';root.add(picture);
  let layers=[],loadVersion=0,savedDocument=null;
  const disposeLayers=()=>{for(const layer of layers){layer.mediaRuntime?.dispose();layer.mesh.geometry.dispose();layer.mesh.material.dispose();layer.texture.dispose();}layers=[];picture.clear();};
  function updateLayer(layer,frame,source=layer.image){
    const settings=layer.data.cutout,key=imageCutoutFrame(settings,frame);
    if(settings?.enabled&&(!layer.cutoutRaster||layer.cutoutFrame!==key||layer.cutoutSource!==source)){layer.cutoutRaster=renderImageCutout(source,settings,frame);layer.cutoutFrame=key;layer.cutoutSource=source;}
    const cut=settings?.enabled?layer.cutoutRaster:null;
    if((cut?.canvas||source)!==layer.canvas){
      layer.canvas=cut?.canvas||source;layer.texture.image=layer.canvas;layer.texture.needsUpdate=true;
    }
    const shown=transformedObject(layer.data,layer.mediaRuntime?.pose);
    const width=shown.width,height=width*layer.image.naturalHeight/layer.image.naturalWidth;
    const padding=cut?cut.padding/cut.sourceWidth*width:0;
    layer.mesh.scale.set(width+padding*2,height+(cut?cut.padding/cut.sourceHeight*height*2:0),1);
    layer.mesh.position.set(layer.data.x,height/2,layer.data.z);
    layer.mesh.rotation.z=-shown.rotation;layer.mesh.material.opacity=shown.opacity;
  }
  async function setDocument(input,{reset=false}={}){
    if(!reset&&savedDocument&&JSON.stringify(input)===JSON.stringify(savedDocument))return;
    const document=validateWorld(input),version=++loadVersion;
    const loaded=await Promise.all(document.images.map(async data=>{
      const image=new Image();try{await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src=data.src;});}catch{return null;}
      return {data,image};
    }));
    if(version!==loadVersion)return;
    disposeLayers();savedDocument=document;
    for(const value of loaded){
      if(!value)continue;
      const texture=new THREE.Texture(value.image);texture.colorSpace=THREE.SRGBColorSpace;texture.needsUpdate=true;
      const mesh=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({map:texture,transparent:true,alphaTest:.01,side:THREE.DoubleSide,toneMapped:false}));
      mesh.renderOrder=layers.length;const layer={...value,texture,mesh,canvas:undefined};
      if(value.data.states||value.data.behavior?.enabled)layer.mediaRuntime=new WorldObjectMedia(value.data,value.image);
      layers.push(layer);picture.add(mesh);updateLayer(layer,0);
    }
  }
  await setDocument(defaultWorld());
  const shadow=new THREE.Mesh(new THREE.PlaneGeometry(1.2,.72),new THREE.MeshBasicMaterial({map:contact,transparent:true,opacity:.7,depthWrite:false,toneMapped:false}));
  shadow.name='Figure contact shadow';shadow.rotation.x=-Math.PI/2;shadow.position.y=-.005;root.add(shadow);
  scene.background=new THREE.Color('#eee9df');scene.fog=new THREE.Fog('#eee9df',12,38);
  scene.add(root);
  return {
    root,floor,picture,shadow,setDocument,
    animationControllers(){return layers.filter(l=>l.mediaRuntime?.behavior).map(l=>({id:l.data.id,name:l.data.name,behavior:l.mediaRuntime.behavior}));},
    interactNearest(position){return [...layers].filter(l=>l.mediaRuntime?.behavior).sort((a,b)=>a.mediaRuntime.behavior.distance(position)-b.mediaRuntime.behavior.distance(position)).some(l=>l.mediaRuntime.behavior.interact(position));},
    interactRay(raycaster,position){for(const hit of raycaster.intersectObjects(picture.children)){const layer=layers.find(l=>l.mesh===hit.object);if(layer?.mediaRuntime?.behavior&&layer.mesh.material.opacity>.01&&hit.uv&&imageHit(layer.canvas,hit.uv.x,1-hit.uv.y)&&layer.mediaRuntime.behavior.interact(position))return true;}return false;},
    update(position,dt,frame=0,parallaxPosition=position,camera=null){
      const viewHeight=camera?.isPerspectiveCamera?2*camera.position.distanceTo(parallaxPosition||root.position)*Math.tan(THREE.MathUtils.degToRad(camera.fov)*.5)/camera.zoom:0;
      flushBehaviorSignals(layers.map(layer=>layer.mediaRuntime));
      for(const layer of layers){
        const source=layer.mediaRuntime?.update(dt,parallaxPosition)||layer.image;
        if(layer.data.cutout?.enabled||layer.mediaRuntime)updateLayer(layer,frame,source);
        const shown=transformedObject(layer.data,layer.mediaRuntime?.pose),height=shown.width*layer.image.naturalHeight/layer.image.naturalWidth;
        const offset=imageParallaxOffset(shown,parallaxPosition,{height,viewWidth:viewHeight*(camera?.aspect||1),viewHeight});
        // In the perspective test, vertical parallax lifts the upright photograph.
        layer.mesh.position.set(shown.x+offset.x,height/2-offset.z,shown.z);
      }
      // Position is the character's world-space ground/root location. No lag:
      // contact stays attached even when the photograph holds between captures.
      if(position){shadow.position.x=position.x;shadow.position.z=position.z;}
    },
    dispose(){
      root.removeFromParent();disposeLayers();
      root.traverse(object=>{if(object.isMesh){object.geometry.dispose();object.material.dispose();}});
      grain.dispose();contact.dispose();
    },
  };
}
