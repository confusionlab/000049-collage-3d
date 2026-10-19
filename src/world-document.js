import {normalizeBehavior} from './object-behavior.js';
import {normalizeObjectStates} from './world-media-settings.js';
import { normalizeImageCutout } from './image-cutout.js';

export const WORLD_STORAGE_KEY='collage-world-revision';

export function defaultWorld(){
  return {version:1,images:[{id:'park',name:'Park',src:'/images/park-collage-landscape.png',x:0,z:-1.7,width:6,rotation:0}],spawn:{x:0,z:0},attention:[]};
}

// Shared by the editor, viewer and project-file server. Return plain, known
// fields only: imported documents cannot supply file paths to write or code.
export function validateWorld(input){
  if(!input||input.version!==1||!Array.isArray(input.images))throw Error('Unsupported world file.');
  if(input.images.length>200)throw Error('A world can contain up to 200 images.');
  const number=(value,label,min,max)=>{
    if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw Error(`Invalid ${label}.`);
    return value;
  };
  const ids=new Set();
  const images=input.images.map(image=>{
    if(!image||typeof image.id!=='string'||!image.id||image.id.length>128||ids.has(image.id))throw Error('Each image needs a unique identifier.');
    ids.add(image.id);
    if(typeof image.src!=='string'||image.src.length>40*1024*1024)throw Error('Invalid image source.');
    const embedded=/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(image.src);
    const local=/^\/(?:images|worlds\/images)\/[A-Za-z0-9_.\/-]+$/.test(image.src)&&!image.src.includes('..');
    if(!embedded&&!local)throw Error('Use an imported image or an image from this project.');
    return {id:image.id,name:typeof image.name==='string'?image.name.slice(0,100):'Image',src:image.src,
      x:number(image.x,'image position',-1000,1000),z:number(image.z,'image position',-1000,1000),
      width:number(image.width,'image size',.02,500),rotation:number(image.rotation??0,'image rotation',-10000,10000),
      ...(image.states===undefined?{}:{states:normalizeObjectStates(image.states)}),
      ...(image.behavior===undefined?{}:{behavior:normalizeBehavior(image.behavior,normalizeObjectStates(image.states)||[{id:'default'}])}),
      ...(image.parallax===undefined?{}:{parallax:validateParallax(image.parallax,number)}),
      ...(image.cutout===undefined?{}:{cutout:normalizeImageCutout(image.cutout)})};
  });
  const points=input.attention??[];
  if(!Array.isArray(points)||points.length>200)throw Error('A world can contain up to 200 attention points.');
  const attention=points.map(point=>{
    if(!point||typeof point.id!=='string'||!point.id||point.id.length>128||ids.has(point.id))throw Error('Each attention point needs a unique identifier.');
    ids.add(point.id);
    return {id:point.id,name:typeof point.name==='string'?point.name.slice(0,100):'Attention point',
      x:number(point.x,'attention position',-1000,1000),z:number(point.z,'attention position',-1000,1000),
      height:number(point.height??1.45,'attention height',0,20),importance:number(point.importance??.8,'attention importance',0,1)};
  });
  const spawn=input.spawn??{x:0,z:0};
  return {version:1,images,spawn:{x:number(spawn.x,'starting position',-1000,1000),z:number(spawn.z,'starting position',-1000,1000)},attention};
}

async function readResponse(response){
  const data=await response.json().catch(()=>null);
  if(!response.ok)throw Error(data?.error||'Could not save or load the project world. Run the local project server.');
  return validateWorld(data);
}

export async function loadWorld(){
  return readResponse(await fetch('/api/world',{cache:'no-store'}));
}

export async function saveWorld(world){
  const saved=await readResponse(await fetch('/api/world',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(validateWorld(world))}));
  // The document and images live on disk. This small signal only refreshes
  // other already-open tabs; failure to notify cannot invalidate a disk save.
  try{localStorage.setItem(WORLD_STORAGE_KEY,String(Date.now()));}catch{}
  globalThis.dispatchEvent?.(new Event('world-document-saved'));
  return saved;
}

function validateParallax(value,number){
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid image parallax.');
  return {horizontal:number(value.horizontal===undefined?0:value.horizontal,'horizontal parallax',-1,1),
    vertical:number(value.vertical===undefined?0:value.vertical,'vertical parallax',-1,1)};
}
