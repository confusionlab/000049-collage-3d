import {validateWorld} from './world-document.js';

export function boxSelection(doc,a,b,ratio=()=>1){
  const box=[{x:Math.min(a.x,b.x),z:Math.min(a.z,b.z)},{x:Math.max(a.x,b.x),z:Math.min(a.z,b.z)},
    {x:Math.max(a.x,b.x),z:Math.max(a.z,b.z)},{x:Math.min(a.x,b.x),z:Math.max(a.z,b.z)}];
  const intersects=polygon=>{
    for(const shape of [box,polygon])for(let i=0;i<shape.length;i++){
      const p=shape[i],q=shape[(i+1)%shape.length],nx=p.z-q.z,nz=q.x-p.x;
      const left=box.map(v=>v.x*nx+v.z*nz),right=polygon.map(v=>v.x*nx+v.z*nz);
      if(Math.max(...left)<Math.min(...right)||Math.max(...right)<Math.min(...left))return false;
    }
    return true;
  };
  const ids=new Set();
  for(const image of doc.images){
    const c=Math.cos(image.rotation||0),s=Math.sin(image.rotation||0),w=image.width/2,h=w*ratio(image);
    const polygon=[[-w,-h],[w,-h],[w,h],[-w,h]].map(([x,z])=>({x:image.x+c*x-s*z,z:image.z+s*x+c*z}));
    if(intersects(polygon))ids.add(image.id);
  }
  for(const point of doc.attention)if(point.x>=box[0].x&&point.x<=box[2].x&&point.z>=box[0].z&&point.z<=box[2].z)ids.add(point.id);
  return ids;
}
export function copySelection(doc,ids){
  return {type:'collage-world-selection',version:1,
    images:structuredClone(doc.images.filter(i=>ids.has(i.id))),
    attention:structuredClone(doc.attention.filter(i=>ids.has(i.id)))};
}
export function parseSelection(text){
  let input;try{input=JSON.parse(text);}catch{return null;}
  if(input?.type!=='collage-world-selection')return null;
  const checked=validateWorld({...input,spawn:{x:0,z:0}});
  return {type:input.type,version:1,images:checked.images,attention:checked.attention};
}
export function pasteSelection(doc,packet,offset=.3,id=()=>crypto.randomUUID()){
  const value=parseSelection(JSON.stringify(packet));
  if(!value||!value.images.length&&!value.attention.length)return null;
  if(doc.images.length+value.images.length>200||doc.attention.length+value.attention.length>200)throw Error('A world can contain up to 200 images and 200 attention points.');
  const all=[...value.images,...value.attention];
  const dx=Math.max(-1000-Math.min(...all.map(i=>i.x)),Math.min(offset,1000-Math.max(...all.map(i=>i.x))));
  const dz=Math.max(-1000-Math.min(...all.map(i=>i.z)),Math.min(offset,1000-Math.max(...all.map(i=>i.z))));
  for(const item of all){item.id=id();item.x+=dx;item.z+=dz;}
  // Settings are independent deep copies; src remains the original asset URL.
  const result=validateWorld({...doc,images:[...doc.images,...value.images],attention:[...doc.attention,...value.attention]});
  return {document:result,ids:new Set(all.map(i=>i.id))};
}
export function moveSelection(doc,original,ids,dx,dz){
  const source=[...original.images,...original.attention].filter(i=>ids.has(i.id));
  if(!source.length)return;
  dx=Math.max(-1000-Math.min(...source.map(i=>i.x)),Math.min(dx,1000-Math.max(...source.map(i=>i.x))));
  dz=Math.max(-1000-Math.min(...source.map(i=>i.z)),Math.min(dz,1000-Math.max(...source.map(i=>i.z))));
  const byId=new Map(source.map(i=>[i.id,i]));
  for(const item of [...doc.images,...doc.attention]){const before=byId.get(item.id);if(before){item.x=before.x+dx;item.z=before.z+dz;}}
}

export function reorderSelection(images,ids,direction,extreme=false){
  if(extreme){
    const selected=images.filter(i=>ids.has(i.id)),others=images.filter(i=>!ids.has(i.id));
    return direction>0?[...others,...selected]:[...selected,...others];
  }
  const result=[...images];
  if(direction>0){
    for(let i=result.length-2;i>=0;i--)if(ids.has(result[i].id)&&!ids.has(result[i+1].id))[result[i],result[i+1]]=[result[i+1],result[i]];
  }else{
    for(let i=1;i<result.length;i++)if(ids.has(result[i].id)&&!ids.has(result[i-1].id))[result[i],result[i-1]]=[result[i-1],result[i]];
  }
  return result;
}
