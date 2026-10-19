import {createItemPicker,showEditorMenu} from './editor-popover.js';
import {createBehaviorEditor} from './behavior-editor.js';
import {transformedObject} from './object-behavior.js';
import {DEFAULT_CHROMA_KEY} from './chroma-key.js';
import {bakeVideo} from './bake-video.js';
import {reportWorkspaceState,onWorkspaceVisibility,onWorkspaceCommand} from './workspace-bridge.js';
import {defaultWorld,loadWorld,saveWorld,validateWorld} from './world-document.js';
import {DEFAULT_IMAGE_CUTOUT,renderImageCutout,imageCutoutFrame} from './image-cutout.js';
import {boxSelection,copySelection,parseSelection,pasteSelection,moveSelection,reorderSelection} from './world-selection.js';
import {objectStates,mediaPoster,mediaSources,remapMediaSources} from './world-media-settings.js';
import {uploadAsset,importVideo,importSequence} from './world-media-import.js';
import {WorldObjectMedia} from './world-media.js';
import {imageHit} from './image-hit-test.js';
import './world-editor.css';

const $=selector=>document.querySelector(selector);
const canvas=$('#editor-canvas'),ctx=canvas.getContext('2d'),wrap=$('#canvas-wrap');
canvas.tabIndex=-1;
const clone=value=>structuredClone(value),images=new Map(),mediaPreviews=new Map();
let stateId='default',previewState=false,previewLast=performance.now(),mediaImportTarget=null;
let doc=defaultWorld(),selected=null,width=1,height=1,dpr=1,zoom=1,center={x:0,z:0},drag=null,space=false,focusTool=false,selectedFocus=null;
let selectionIds=new Set(),clipboard=null,pasteCount=0;
let undo=[],redo=[],dirty=false,revision=0,saveTimer,saving=false,pendingSave=false;
let workspaceError=null,workspaceVisible=true,previewFrame=0,previewTimer=null,drawRequest=null,maskTool=false,polygonMask=null,maskPointer=null,maskAlt=false,cutoutEdit=null;
const reportState=()=>reportWorkspaceState({dirty:dirty||!!cutoutEdit,saving,error:workspaceError});
const status=(text,error=false)=>{workspaceError=error?text:null;$('#save-status').textContent=text;reportState();};
const scale=()=>height*.17*zoom;
const project=p=>({x:width/2+(p.x-center.x)*scale(),y:height*.7+(p.z-center.z)*scale()});
const world=p=>({x:(p.x-width/2)/scale()+center.x,z:(p.y-height*.7)/scale()+center.z});
const item=()=>doc.images.find(image=>image.id===selected);
const currentState=()=>item()?objectStates(item()).find(state=>state.id===stateId)||objectStates(item())[0]:null;
const focusItem=()=>doc.attention.find(point=>point.id===selectedFocus);
const behaviorUI=createBehaviorEditor({root:$('#behavior-controls'),panel:$('#animation-panel'),getLayer:item,getState:currentState,getDocument:()=>doc,changed,redraw:()=>queueDraw(),stopMask:()=>{maskTool=false;polygonMask=null;$('#draw-mask').setAttribute('data-active','false');}});
const mediaPickerHost=document.createElement('div');mediaPickerHost.className='media-picker-host';$('#object-state').after(mediaPickerHost);
const mediaPicker=createItemPicker({host:mediaPickerHost,id:'media-picker',getItems:()=>item()?objectStates(item()):[],getValue:()=>currentState()?.id,onSelect:id=>{$('#object-state').value=id;$('#object-state').dispatchEvent(new Event('change'));},onRename:(id,name)=>{if(!item())return;const before=clone(doc);materializeStates(item()).find(state=>state.id===id).name=name;changed(before);},getActions:id=>{const state=item()&&objectStates(item()).find(s=>s.id===id);return state?[...['image','video','sequence'].map(type=>({label:`Replace with ${type}…`,action:()=>chooseMedia(type,{objectId:item().id,stateId:id})})),{label:'Delete media',danger:true,disabled:state.trigger.type==='default',action:()=>{$('#object-state').value=id;$('#object-state').dispatchEvent(new Event('change'));$('#remove-state').click();}}]:[];},getFooter:()=>[{label:'+ Add media',disabled:(item()?objectStates(item()).length:0)>=16,action:()=>$('#add-state').click()}]});
function objectActions(anchor){if(!item())return;showEditorMenu({...anchor,items:[{label:'Rename object',action:()=>objectPicker.rename()},{label:'Edit animation',action:()=>{showInspectorTab('attrib');$('#behavior-edit').click();}},{separator:true},{label:'Bring forward',disabled:$('#forward').disabled,action:()=>$('#forward').click()},{label:'Move back',disabled:$('#backward').disabled,action:()=>$('#backward').click()},{separator:true},{label:'Delete object',danger:true,action:()=>$('#delete-image').click()}]});}
const objectMore=document.createElement('button');objectMore.id='object-actions';objectMore.textContent='⋯';objectMore.title='Object actions';$('#inspector .section-title').append(objectMore);objectMore.onclick=e=>objectActions({anchor:e.currentTarget});
const objectPickerHost=document.createElement('div');objectPickerHost.className='object-picker-host';$('#inspector .section-title').insertBefore(objectPickerHost,objectMore);$('#inspector .section-title h2').hidden=true;
const objectPicker=createItemPicker({host:objectPickerHost,id:'object-picker',getItems:()=>doc.images,getValue:()=>selected,onSelect:id=>{selectItem(id,false);updateUI();draw();},onRename:(id,name)=>{const before=clone(doc),image=doc.images.find(i=>i.id===id);if(image){image.name=name;changed(before);}},placeholder:'Select an object'});
const shownObject=image=>{const pose=behaviorUI.pose(image);return pose?transformedObject(image,pose):image;};
function updateTransformFields(){
  if(!item())return;const image=shownObject(item());
  for(const field of ['x','z','width'])$('#image-'+field).value=Number(image[field].toFixed(3));
  $('#image-rotation').value=Number(((image.rotation||0)*180/Math.PI).toFixed(1));
}

function syncSelection(){
  const all=[...doc.images,...doc.attention];
  selectionIds=new Set([...selectionIds].filter(id=>all.some(i=>i.id===id)));
  const only=selectionIds.size===1?[...selectionIds][0]:null;
  selected=doc.images.some(i=>i.id===only)?only:null;
  selectedFocus=doc.attention.some(i=>i.id===only)?only:null;
}
function selectItem(id,extend=false){
  commitCutoutEdit();if(id!==selected){polygonMask=null;previewState=false;stateId='default';}
  if(!extend)selectionIds.clear();
  if(id){if(extend&&selectionIds.has(id))selectionIds.delete(id);else selectionIds.add(id);}
  syncSelection();
}

const label=image=>image.name&&image.name!=='Image'?image.name:image.src.includes('park-collage')?'Park collage':`Photograph ${doc.images.indexOf(image)+1}`;
const localPoint=e=>{const box=canvas.getBoundingClientRect();return {x:e.clientX-box.left,y:e.clientY-box.top};};
function imageFor(src){
  if(images.has(src))return images.get(src);
  const image=new Image();images.set(src,image);image.onload=queueDraw;image.onerror=()=>status('Image unavailable',true);image.src=src;return image;
}
function ratio(image){const asset=imageFor(image.src);return asset.naturalHeight&&asset.naturalWidth?asset.naturalHeight/asset.naturalWidth:9/16;}
function corners(image){
  const p=project(image),w=image.width*scale(),h=w*ratio(image),a=image.rotation||0,c=Math.cos(a),s=Math.sin(a);
  return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([sx,sy])=>({x:p.x+c*sx*w/2-s*sy*h/2,y:p.y+s*sx*w/2+c*sy*h/2}));
}
function imageUV(image,point,clamp=false){
  const p=project(image),a=-(image.rotation||0),dx=point.x-p.x,dy=point.y-p.y,w=image.width*scale(),h=w*ratio(image);
  const u=.5+(dx*Math.cos(a)-dy*Math.sin(a))/w,v=.5+(dx*Math.sin(a)+dy*Math.cos(a))/h;
  return clamp?[Math.max(0,Math.min(1,u)),Math.max(0,Math.min(1,v))]:[u,v];
}
function imagePoint(image,[u,v]){
  const p=project(image),a=image.rotation||0,x=(u-.5)*image.width*scale(),y=(v-.5)*image.width*scale()*ratio(image);
  return {x:p.x+x*Math.cos(a)-y*Math.sin(a),y:p.y+x*Math.sin(a)+y*Math.cos(a)};
}
function displayedImage(layer,animation=undefined){
  const poster=imageFor(layer.src);if(!layer.states)return poster;
  const key=JSON.stringify(layer.states);let entry=mediaPreviews.get(layer.id);
  if(!entry||entry.key!==key){entry?.runtime.dispose();entry={key,runtime:new WorldObjectMedia(layer,poster,{onChange:queueDraw})};mediaPreviews.set(layer.id,entry);}
  const preview=animation===undefined?behaviorUI.preview(layer):animation;
  const state=layer.id===selected?currentState():objectStates(layer).find(s=>s.id===layer.behavior?.initial)||objectStates(layer)[0];
  return entry.runtime.update(previewState&&!drag&&layer.id===selected?previewDelta:0,null,{previewId:preview?.stateId||state.id,previewTime:preview?.time??null})||poster;
}
let previewDelta=0;
function queueDraw(){if(drawRequest===null&&workspaceVisible)drawRequest=requestAnimationFrame(()=>{drawRequest=null;draw();});}
function updateTemporalPreview(){
  const needed=workspaceVisible&&!drag&&(previewState||behaviorUI.playing||doc.images.some(image=>image.cutout?.enabled&&imageCutoutFrame(image.cutout,1)>0));
  if(!needed){clearTimeout(previewTimer);previewTimer=null;return;}
  if(previewTimer===null)previewTimer=setTimeout(()=>{previewTimer=null;previewFrame++;queueDraw();},1000/Math.max(behaviorUI.playing?30:6,previewState?(currentState()?.media.fps||6):6));
}
const paper=document.createElement('canvas');paper.width=paper.height=192;
const pctx=paper.getContext('2d'),pixels=pctx.createImageData(192,192);
let seed=1273;for(let i=0;i<pixels.data.length;i+=4){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const n=(seed/4294967296-.5)*7;pixels.data[i]=239+n;pixels.data[i+1]=234+n;pixels.data[i+2]=224+n;pixels.data[i+3]=255;}pctx.putImageData(pixels,0,0);
const paperPattern=ctx.createPattern(paper,'repeat');
function draw(){
  if(!workspaceVisible)return;
  const now=performance.now();previewDelta=Math.min(.25,(now-previewLast)/1000);previewLast=now;
  for(const [id,entry] of mediaPreviews)if(!doc.images.some(i=>i.id===id)){entry.runtime.dispose();mediaPreviews.delete(id);}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle=paperPattern;ctx.fillRect(0,0,width,height);
  for(const image of doc.images){
    const preview=behaviorUI.preview(image),shown=preview?transformedObject(image,preview.pose):image;
    const p=project(shown),w=shown.width*scale(),h=w*ratio(image),asset=displayedImage(image,preview);
    ctx.save();ctx.translate(p.x,p.y);ctx.rotate(shown.rotation||0);ctx.globalAlpha=shown.opacity??1;
    if(maskTool&&image.id===selected&&(asset.naturalWidth||asset.width)){ctx.globalAlpha=.25;ctx.drawImage(asset,-w/2,-h/2,w,h);ctx.globalAlpha=1;}
    if(image.cutout?.enabled&&(asset.naturalWidth||asset.width)){
      const result=renderImageCutout(asset,image.cutout,previewFrame),sx=w/result.sourceWidth,sy=h/result.sourceHeight;
      ctx.drawImage(result.canvas,-w/2-result.padding*sx,-h/2-result.padding*sy,result.canvas.width*sx,result.canvas.height*sy);
    }else{
      if(!image.cutout?.enabled){ctx.shadowColor='#46321e30';ctx.shadowBlur=7;ctx.shadowOffsetY=3;ctx.fillStyle='#faf5e9';ctx.fillRect(-w/2-1.2,-h/2-1.2,w+2.4,h+2.4);ctx.shadowColor='transparent';}
      if((asset.naturalWidth||asset.width))ctx.drawImage(asset,-w/2,-h/2,w,h);
    }
    ctx.restore();
  }
  for(const point of doc.attention){
    const p=project(point),active=selectionIds.has(point.id),r=6+point.importance*4;
    ctx.save();ctx.strokeStyle=active?'#8f4f2e':'#a77c57';ctx.fillStyle=active?'#d8ae84':'#f7eddd';ctx.lineWidth=active?2:1.3;
    ctx.beginPath();ctx.moveTo(p.x,p.y-r);ctx.lineTo(p.x+r,p.y);ctx.lineTo(p.x,p.y+r);ctx.lineTo(p.x-r,p.y);ctx.closePath();ctx.fill();ctx.stroke();
    ctx.fillStyle='#a1653f';ctx.beginPath();ctx.arc(p.x,p.y,2,0,Math.PI*2);ctx.fill();
    if(active){ctx.font='11px "DM Sans", sans-serif';ctx.fillStyle='#7c5739';ctx.fillText(point.name,p.x+r+7,p.y+4);}ctx.restore();
  }
  const spawn=project(doc.spawn);ctx.save();ctx.strokeStyle='#94704b';ctx.lineWidth=1.5;ctx.setLineDash([3,3]);ctx.beginPath();ctx.arc(spawn.x,spawn.y,11,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);ctx.beginPath();ctx.moveTo(spawn.x-5,spawn.y);ctx.lineTo(spawn.x+5,spawn.y);ctx.moveTo(spawn.x,spawn.y-5);ctx.lineTo(spawn.x,spawn.y+5);ctx.stroke();ctx.restore();
  for(const image of doc.images.filter(image=>selectionIds.has(image.id))){
    const points=corners(shownObject(image));ctx.save();ctx.strokeStyle='#886a45';ctx.lineWidth=1.3;ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.stroke();
    if(selectionIds.size===1)for(const p of points){ctx.fillStyle='#fff9ee';ctx.fillRect(p.x-4,p.y-4,8,8);ctx.strokeRect(p.x-4,p.y-4,8,8);}ctx.restore();
  }
  behaviorUI.draw(ctx,project);
  if(!textEditing(document.activeElement))updateTransformFields();
  const maskPreview=drag?.type==='mask'?drag:polygonMask;
  if(maskPreview){
    ctx.save();ctx.strokeStyle='#a25835';ctx.fillStyle='#b7784022';ctx.lineWidth=1.5;ctx.setLineDash([5,3]);ctx.beginPath();
    [...maskPreview.points,...(maskPreview.hover?[maskPreview.hover]:[])].forEach((uv,i)=>{const p=imagePoint(maskPreview.image,uv);if(i)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);});ctx.closePath();ctx.fill();ctx.stroke();
    const first=imagePoint(maskPreview.image,maskPreview.points[0]);ctx.setLineDash([]);ctx.fillStyle='#fff9ee';ctx.beginPath();ctx.arc(first.x,first.y,5,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.restore();
  }
  if(drag?.type==='box'){
    const a=drag.start,b=drag.end;ctx.save();ctx.fillStyle='#a47e4320';ctx.strokeStyle='#886a45';ctx.lineWidth=1;ctx.setLineDash([4,3]);
    ctx.fillRect(a.x,a.y,b.x-a.x,b.y-a.y);ctx.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y);ctx.restore();
  }
  if(maskTool&&maskPointer&&(maskAlt||polygonMask?.subtract||drag?.subtract)){ctx.save();ctx.fillStyle='#7f402c';ctx.beginPath();ctx.arc(maskPointer.x+16,maskPointer.y+16,8,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(maskPointer.x+12,maskPointer.y+16);ctx.lineTo(maskPointer.x+20,maskPointer.y+16);ctx.stroke();ctx.restore();}
  updateTemporalPreview();
}
function showInspectorTab(name){
  for(const tab of ['attrib','layers','world']){
    const active=tab===name,button=$('#world-tab-'+tab);
    button.setAttribute('data-selected',String(active));
    $('#world-panel-'+tab).hidden=!active;
  }
}
for(const name of ['attrib','layers','world']){
  const tab=$('#world-tab-'+name);tab.onclick=()=>showInspectorTab(name);
  tab.addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();const names=['attrib','layers','world'],next=event.key==='Home'?'attrib':event.key==='End'?'world':names[(names.indexOf(name)+(event.key==='ArrowRight'?1:2))%3];
    showInspectorTab(next);$('#world-tab-'+next).focus();
  });
}
function updateUI(){
  objectPicker.update();
  $('#layers').replaceChildren();
  for(const image of [...doc.images].reverse()){
    const button=document.createElement('button');button.className='layer';button.setAttribute('data-active',String(selectionIds.has(image.id)));
    const thumbnail=document.createElement('img');thumbnail.src=image.src;thumbnail.alt='';thumbnail.draggable=false;
    const name=document.createElement('span');name.textContent=label(image);button.append(thumbnail,name);button.onclick=e=>{selectItem(image.id,e.shiftKey);updateUI();draw();};button.ondblclick=()=>showInspectorTab('attrib');button.oncontextmenu=e=>{e.preventDefault();selectItem(image.id,false);updateUI();draw();objectActions({x:e.clientX,y:e.clientY});};$('#layers').append(button);
  }
  $('#selection-count').textContent=selectionIds.size>1?selectionIds.size+' selected':'';
  $('#layer-count').textContent=doc.images.length;
  $('#focus-list').replaceChildren();$('#focus-count').textContent=doc.attention.length;
  for(const point of doc.attention){
    const button=document.createElement('button');button.className='focus-row';button.setAttribute('data-active',String(selectionIds.has(point.id)));
    const symbol=document.createElement('span');symbol.className='focus-symbol';symbol.textContent='◇';const name=document.createElement('span');name.className='focus-title';name.textContent=point.name;
    const importance=document.createElement('small');importance.textContent=Math.round(point.importance*100)+'%';button.append(symbol,name,importance);
    button.onclick=e=>{selectItem(point.id,e.shiftKey);updateUI();draw();};button.ondblclick=()=>showInspectorTab('attrib');$('#focus-list').append(button);
  }
  const focus=focusItem();$('#focus-inspector').hidden=!focus;$('#inspector').hidden=!!focus;
  if(focus){$('#focus-name').value=focus.name;for(const field of ['x','z','height','importance'])$('#focus-'+field).value=Number(focus[field].toFixed(3));}
  const current=item();$('#image-properties').hidden=!current;$('#empty-selection').hidden=!!current;$('#empty-selection').textContent=selectionIds.size>1?'Multiple selection':'No selection';$('#selection-label').textContent=current?String(doc.images.indexOf(current)+1).padStart(2,'0'):'—';
  updateTransformFields();
  $('#spawn-x').value=Number(doc.spawn.x.toFixed(3));$('#spawn-z').value=Number(doc.spawn.z.toFixed(3));
  for(const axis of ['horizontal','vertical']){
    const value=current?.parallax?.[axis]??0;
    $('#image-parallax-'+axis).value=value;
    document.querySelector(`output[for="image-parallax-${axis}"]`).value=Math.round(value*100)+'%';
  }
  updateAppearanceUI();
  updateCutoutUI();
  $('#backward').disabled=!current||doc.images.indexOf(current)===0;$('#forward').disabled=!current||doc.images.indexOf(current)===doc.images.length-1;
}
function changed(before){
  if(JSON.stringify(before)===JSON.stringify(doc)){updateUI();draw();if(dirty&&!drag&&!cutoutEdit)saveTimer=setTimeout(save,600);return;}
  undo.push(before);if(undo.length>25)undo.shift();redo=[];markDirty();updateUI();draw();
}
function markDirty(){dirty=true;revision++;status('Unsaved');clearTimeout(saveTimer);saveTimer=setTimeout(save,600);}
async function save(){
  clearTimeout(saveTimer);if(cutoutEdit||drag?.before||behaviorUI.busy)return;if(saving){pendingSave=true;return;}
  if(!dirty)return;
  saving=true;const snapshot=clone(doc),stamp=revision;status('Saving…');
  try{
    const saved=await saveWorld(snapshot);
    // Only rewrite asset URLs from the submitted version. Newer edits win.
    for(const previous of snapshot.images){
      const persisted=saved.images.find(i=>i.id===previous.id);
      if(persisted){for(const image of [...doc.images,...(clipboard?.images||[])])if(image.src===previous.src)image.src=persisted.src;}
      for(const version of [...undo,...redo])for(const historical of version.images)if(historical.src===previous.src)historical.src=persisted?.src||previous.src;
    }
    if(stamp===revision){dirty=false;status('Saved');}else{pendingSave=true;status('Unsaved');}
    if(!cutoutEdit&&!drag&&!textEditing(document.activeElement))updateUI();queueDraw();
  }catch(error){status('Save failed: '+error.message,true);}
  finally{saving=false;reportState();if(pendingSave){pendingSave=false;if(dirty)save();}}
}
function history(direction){
  const from=direction<0?undo:redo,to=direction<0?redo:undo;if(!from.length)return;
  to.push(clone(doc));doc=from.pop();syncSelection();markDirty();updateUI();draw();
}
function setZoom(value,anchor={x:width/2,y:height/2}){
  const before=world(anchor);zoom=Math.max(.2,Math.min(3,value));const after=world(anchor);center.x+=before.x-after.x;center.z+=before.z-after.z;
  draw();
}
function fit(){
  let minX=doc.spawn.x-.4,maxX=doc.spawn.x+.4,minZ=doc.spawn.z-.4,maxZ=doc.spawn.z+.4;
  for(const image of doc.images){const a=image.rotation||0,w=image.width,h=w*ratio(image),rx=(Math.abs(Math.cos(a))*w+Math.abs(Math.sin(a))*h)/2,rz=(Math.abs(Math.sin(a))*w+Math.abs(Math.cos(a))*h)/2;minX=Math.min(minX,image.x-rx);maxX=Math.max(maxX,image.x+rx);minZ=Math.min(minZ,image.z-rz);maxZ=Math.max(maxZ,image.z+rz);}
  for(const point of doc.attention){minX=Math.min(minX,point.x-.25);maxX=Math.max(maxX,point.x+.25);minZ=Math.min(minZ,point.z-.25);maxZ=Math.max(maxZ,point.z+.25);}
  zoom=Math.max(.2,Math.min(2,Math.min(width*.8/(maxX-minX),height*.75/(maxZ-minZ))/(height*.17)));
  center={x:(minX+maxX)/2,z:(minZ+maxZ)/2+height*.2/scale()};draw();
}
function hitTest(point){
  for(const image of [...doc.images].reverse()){
    const [u,v]=imageUV(shownObject(image),point);
    if(imageHit(displayedImage(image),u,v,image.cutout,previewFrame))return image;
  }return null;
}
function startSelectionDrag(id,event,point){
  if(event.shiftKey||!selectionIds.has(id))selectItem(id,event.shiftKey);
  if(selectionIds.has(id)){drag={type:'move-group',point:world(point),ids:new Set(selectionIds),before:clone(doc),duplicate:event.altKey,previous:new Set(selectionIds)};clearTimeout(saveTimer);}
  updateUI();draw();
}
canvas.addEventListener('pointerdown',e=>{
  const point=localPoint(e);canvas.focus();canvas.setPointerCapture(e.pointerId);
  if(e.button===1||space){drag={type:'pan',point,center:{...center}};return;}
  if(e.button!==0)return;
  if(behaviorUI.pointerDown(point,project)){clearTimeout(saveTimer);return;}
  if(behaviorUI.editing&&item()&&!e.shiftKey&&!e.altKey){
    behaviorUI.pause();
    const image=shownObject(item()),points=corners(image),index=points.findIndex(p=>Math.hypot(p.x-point.x,p.y-point.y)<12);
    const [u,v]=imageUV(image,point);
    if(index>=0||(u>=0&&u<=1&&v>=0&&v<=1)){
      const before=clone(doc);
      drag=index>=0?{type:'resize',animation:true,before,image:clone(image),opposite:world(points[(index+2)%4]),index,start:point}:{type:'animation-move',before,image:clone(image),point:world(point),start:point};
      clearTimeout(saveTimer);behaviorUI.update();draw();return;
    }
  }
  if(maskTool&&item()){
    const uv=imageUV(item(),point);if(uv.some(value=>value<0||value>1))return;
    if((item().cutout?.paths?.length||0)>=64){status('A mask can contain up to 64 paths.',true);return;}
    if(polygonMask&&polygonMask.image.id!==item().id)polygonMask=null;
    const first=polygonMask?imagePoint(item(),polygonMask.points[0]):null;
    if(polygonMask?.points.length>=3&&Math.hypot(first.x-point.x,first.y-point.y)<9){const stroke=polygonMask;polygonMask=null;finishMask(stroke);return;}
    if(polygonMask?.points.length>=2048){status('Finish this path before adding more points.',true);return;}
    drag={type:'mask',image:clone(item()),points:polygonMask?[...polygonMask.points,uv]:[uv],last:point,start:point,moved:false,subtract:polygonMask?.subtract??e.altKey,before:polygonMask?.before||clone(doc),polygon:!!polygonMask};clearTimeout(saveTimer);draw();return;
  }
  if(focusTool){
    if(doc.attention.length>=200){status('A world can contain up to 200 attention points.',true);return;}
    const before=clone(doc),at=world(point),focus={id:crypto.randomUUID(),name:'Attention '+(doc.attention.length+1),x:at.x,z:at.z,height:1.45,importance:.8};
    doc.attention.push(focus);selectItem(focus.id);setPlacementTool(null);changed(before);return;
  }
  const focus=doc.attention.findLast(target=>{const p=project(target);return Math.hypot(point.x-p.x,point.y-p.y)<14;});
  if(focus){startSelectionDrag(focus.id,e,point);return;}
  if(item()&&!e.shiftKey&&!e.altKey){
    const points=corners(item()),index=points.findIndex(p=>Math.hypot(p.x-point.x,p.y-point.y)<12);
    if(index>=0){drag={type:'resize',before:clone(doc),image:clone(item()),opposite:world(points[(index+2)%4]),index};return;}
  }
  const spawn=project(doc.spawn);
  if(Math.hypot(point.x-spawn.x,point.y-spawn.y)<13){drag={type:'spawn',before:clone(doc)};return;}
  const target=hitTest(point);
  if(target)startSelectionDrag(target.id,e,point);
  else{drag={type:'box',start:point,end:point,base:e.shiftKey?new Set(selectionIds):new Set(),previous:new Set(selectionIds)};selectionIds=new Set(drag.base);syncSelection();updateUI();draw();}
});
canvas.addEventListener('pointermove',e=>{
  const point=localPoint(e),at=world(point);if(behaviorUI.pointerMove(point,world))return;maskPointer=point;maskAlt=e.altKey;if(maskTool)queueDraw();
  if(!drag){if(polygonMask){polygonMask.hover=imageUV(polygonMask.image,point,true);queueDraw();}return;}
  if((drag.type==='animation-move'||drag.animation)&&!drag.animationReady){
    if(Math.hypot(point.x-drag.start.x,point.y-drag.start.y)<3)return;
    if(!behaviorUI.beginTransform())return;
    drag.animationReady=true;behaviorUI.update();
  }
  if(drag.type==='mask'){
    if(Math.hypot(point.x-drag.start.x,point.y-drag.start.y)>4)drag.moved=true;
    if(drag.moved&&Math.hypot(point.x-drag.last.x,point.y-drag.last.y)>=2&&drag.points.length<2048){drag.points.push(imageUV(drag.image,point,true));drag.last=point;queueDraw();}return;
  }
  if(drag.type==='box'){
    drag.end=point;const found=boxSelection(doc,world(drag.start),at,ratio);
    selectionIds=new Set([...drag.base,...found]);syncSelection();updateUI();draw();return;
  }
  if(drag.type==='pan'){center.x=drag.center.x-(point.x-drag.point.x)/scale();center.z=drag.center.z-(point.y-drag.point.y)/scale();}
  else if(drag.type==='animation-move')behaviorUI.setTransform({x:drag.image.x+at.x-drag.point.x,z:drag.image.z+at.z-drag.point.z});
  else if(drag.type==='spawn')doc.spawn=at;
  else if(drag.type==='focus'){focusItem().x=drag.focus.x+at.x-drag.point.x;focusItem().z=drag.focus.z+at.z-drag.point.z;}
  else if(drag.type==='move-group'){
    const dx=at.x-drag.point.x,dz=at.z-drag.point.z;
    if(drag.duplicate&&!drag.movementOrigin){
      if(Math.hypot(dx,dz)*scale()<3)return;
      try{
        const pasted=pasteSelection(doc,copySelection(doc,drag.ids),0);
        doc=pasted.document;drag.ids=pasted.ids;selectionIds=new Set(pasted.ids);syncSelection();
        drag.movementOrigin=clone(doc);updateUI();
      }catch(error){cancelDrag();status(error.message,true);return;}
    }
    moveSelection(doc,drag.movementOrigin||drag.before,drag.ids,dx,dz);
  }
  else if(drag.type==='resize'){
    const image=drag.animation?{...drag.image}:item(),a=drag.image.rotation||0,c=Math.cos(a),s=Math.sin(a),r=ratio(image),[sx,sz]=[[-1,-1],[1,-1],[1,1],[-1,1]][drag.index];
    const vx=c*sx-s*sz*r,vz=s*sx+c*sz*r,dx=at.x-drag.opposite.x,dz=at.z-drag.opposite.z;
    image.width=Math.max(.1,Math.min(100,(dx*vx+dz*vz)/(vx*vx+vz*vz)));image.x=drag.opposite.x+vx*image.width/2;image.z=drag.opposite.z+vz*image.width/2;
    if(drag.animation)behaviorUI.setTransform({width:image.width,x:image.x,z:image.z});
  }
  draw();
});
function finishMask(stroke){
    const area=Math.abs(stroke.points.reduce((sum,p,i)=>{const q=stroke.points[(i+1)%stroke.points.length];return sum+p[0]*q[1]-q[0]*p[1];},0))*.5;
    const image=doc.images.find(image=>image.id===stroke.image.id);
    if(image&&stroke.points.length>=3&&area>1e-5&&(image.cutout?.paths||[]).reduce((total,path)=>total+path.length,stroke.points.length)>32768){status('Mask is too detailed. Undo a stroke or clear the mask.',true);draw();if(dirty)saveTimer=setTimeout(save,600);return;}
    if(image&&stroke.points.length>=3&&area>1e-5){image.cutout={...clone(DEFAULT_IMAGE_CUTOUT),...image.cutout,enabled:true,pathOperations:[...(image.cutout?.pathOperations||image.cutout?.paths?.map(()=>'add')||[]),stroke.subtract?'subtract':'add'],paths:[...(image.cutout?.paths||[]),stroke.points]};changed(stroke.before);}
    else{updateUI();draw();if(dirty)saveTimer=setTimeout(save,600);}
}
canvas.addEventListener('pointerup',e=>{
  if(behaviorUI.pointerUp(localPoint(e),world))return;
  if(!drag)return;
  if(drag.type==='mask'){
    const stroke=drag;drag=null;
    if(!stroke.moved||stroke.polygon){polygonMask={...stroke,hover:null};draw();return;}
    if(stroke.points.length<2048)stroke.points.push(imageUV(stroke.image,localPoint(e),true));
    finishMask(stroke);return;
  }
  if(drag.type==='box'){
    const end=localPoint(e),found=Math.hypot(end.x-drag.start.x,end.y-drag.start.y)>3?boxSelection(doc,world(drag.start),world(end),ratio):[];
    selectionIds=new Set([...drag.base,...found]);syncSelection();canvas.style.cursor='';
  }
  const before=drag.before;drag=null;if(before)changed(before);else{updateUI();draw();}
});
canvas.addEventListener('pointercancel',()=>{behaviorUI.cancel();cancelDrag();});
canvas.addEventListener('contextmenu',e=>{e.preventDefault();const target=hitTest(localPoint(e));if(target){selectItem(target.id,false);updateUI();draw();objectActions({x:e.clientX,y:e.clientY});}});
canvas.addEventListener('wheel',e=>{e.preventDefault();if(drag?.type==='mask')return;setZoom(zoom*Math.exp(-e.deltaY*.001),localPoint(e));},{passive:false});
function materializeStates(layer){
  if(!layer.states)layer.states=clone(objectStates(layer));
  return layer.states;
}
let baking=false;
function updateAppearanceUI(){
  const layer=item(),states=layer?objectStates(layer):[],state=currentState();
  if(state)stateId=state.id;
  $('#object-state').replaceChildren(...states.map(value=>{const option=document.createElement('option');option.value=value.id;option.textContent=value.name;return option;}));
  $('#object-state').value=stateId;$('#state-name').value=state?.name||'';mediaPicker.update();
  $('#state-source-type').textContent=state?.media.type==='sequence'?'Sequence':state?.media.type==='video'?'Video':'Image';
  $('#state-trigger').textContent=layer?.behavior?.enabled?'Behavior':state?.trigger.type==='proximity'?'Proximity':'Default';
  $('#state-radius-row').hidden=layer?.behavior?.enabled||state?.trigger.type!=='proximity';$('#state-radius').value=state?.trigger.radius??5;
  $('#state-playback').hidden=!state||state.media.type==='image';$('#state-fps').value=state?.media.fps??6;$('#state-loop').checked=state?.media.loop??true;
  const origin=state?.media.type==='video'?state.media:state?.media.bake,key=origin?.key||DEFAULT_CHROMA_KEY;
  $('#chroma-controls').hidden=!origin;
  for(const name of ['enabled','color','tolerance','softness','spill']){
    const input=$('#chroma-'+name);if(name==='enabled')input.checked=key.enabled;else input.value=key[name];
    if($('#chroma-'+name+'-value'))$('#chroma-'+name+'-value').textContent=Math.round(key[name]*100)+'%';
  }
  $('#bake-frames').disabled=baking;$('#bake-frames').textContent=state?.media.bake?'Rebuild frames':'Bake frames';
  $('#bake-resolution').value=origin?.resolution||768;
  behaviorUI.update();
  $('#state-preview').checked=previewState;$('#remove-state').disabled=!state||state.trigger.type==='default';$('#add-state').disabled=states.length>=16;
}
for(const name of ['enabled','color','tolerance','softness','spill'])$('#chroma-'+name).onchange=event=>{
  if(!item())return;const before=clone(doc),state=materializeStates(item()).find(s=>s.id===stateId);
  const origin=state.media.type==='video'?state.media:state.media.bake;if(!origin)return;
  origin.key={...DEFAULT_CHROMA_KEY,...origin.key,[name]:name==='enabled'?event.target.checked:name==='color'?event.target.value:Number(event.target.value)};
  changed(before);
};
$('#bake-frames').onclick=async()=>{
  if(baking||!item())return;
  const objectId=item().id,sourceState=currentState(),id=sourceState.id,snapshot=JSON.stringify(sourceState.media),source=clone(sourceState.media),resolution=Number($('#bake-resolution').value);
  baking=true;$('#bake-frames').disabled=true;$('#bake-status').textContent='Preparing…';
  try{
    const media=await bakeVideo(source,{resolution,progress:(n,total)=>{$('#bake-status').textContent=`${n}/${total}`;}});
    const layer=doc.images.find(i=>i.id===objectId),state=layer?.states?.find(s=>s.id===id);
    if(!state||JSON.stringify(state.media)!==snapshot)throw Error('The source changed during baking. Rebuild to apply your current settings.');
    const before=clone(doc),poster=source.type==='video'?source.poster:source.frames[0];state.media=media;
    if(layer.src===poster)layer.src=media.frames[0];
    for(const sibling of layer.states)if(sibling.media.type==='image'&&sibling.media.src===poster)sibling.media.src=media.frames[0];
    changed(before);$('#bake-status').textContent='Baked';
  }catch(error){$('#bake-status').textContent=error.message;}
  finally{baking=false;updateAppearanceUI();}
};
$('#object-state').onchange=event=>{stateId=event.target.value;previewState=false;mediaPreviews.get(selected)?.runtime.dispose();mediaPreviews.delete(selected);updateAppearanceUI();draw();};
$('#add-state').onclick=()=>{
  if(!item())return;commitCutoutEdit();const before=clone(doc),states=materializeStates(item());if(states.length>=16)return;
  const state={id:crypto.randomUUID(),name:'Media '+(states.length+1),media:clone(states[0].media),trigger:{type:'proximity',radius:5}};
  states.push(state);stateId=state.id;previewState=false;changed(before);
};
$('#remove-state').onclick=()=>{
  if(!item()||currentState()?.trigger.type==='default')return;const before=clone(doc);item().states=materializeStates(item()).filter(state=>state.id!==stateId);
  if(item().behavior?.version===2){for(const state of item().behavior.states)if(state.mediaState===stateId)state.mediaState=item().states[0].id;}
  else if(item().behavior){item().behavior.transitions=item().behavior.transitions.filter(t=>t.from!==stateId&&t.to!==stateId&&t.mediaState!==stateId);if(item().behavior.initial===stateId)item().behavior.initial=item().states[0].id;}
  stateId=item().states[0].id;previewState=false;changed(before);
};
for(const key of ['name','radius','fps','loop'])$('#state-'+key).addEventListener('change',event=>{
  if(!item())return;const before=clone(doc),state=materializeStates(item()).find(s=>s.id===stateId);
  if(key==='name')state.name=event.target.value.trim().slice(0,80)||'State';
  else if(key==='loop')state.media.loop=event.target.checked;
  else {const value=Number(event.target.value);if(!Number.isFinite(value)){updateAppearanceUI();return;}
    if(key==='radius')state.trigger.radius=Math.max(.1,Math.min(1000,value));else state.media.fps=Math.max(.5,Math.min(60,value));}
  changed(before);
});
$('#state-preview').onchange=event=>{previewState=event.target.checked;previewLast=performance.now();mediaPreviews.get(selected)?.runtime.dispose();mediaPreviews.delete(selected);draw();};
function chooseMedia(type,target=null){
  closeAddMenu();mediaImportTarget=target;
  $(type==='video'?'#video-file':type==='sequence'?'#sequence-files':'#state-image-file').click();
}
$('#add-video').onclick=()=>chooseMedia('video');$('#add-sequence').onclick=()=>chooseMedia('sequence');
for(const type of ['image','video','sequence'])$('#state-'+type).onclick=()=>{if(item())chooseMedia(type,{objectId:item().id,stateId:currentState().id});};
async function receiveMedia(type,files,target){
  if(!files.length)return;status('Importing…');
  try{
    const media=type==='video'?await importVideo(files[0]):type==='sequence'?await importSequence(files,(n,total)=>status(`Importing ${n}/${total}…`)):{type:'image',src:await uploadAsset(files[0])};
    const before=clone(doc);
    if(target){
      const layer=doc.images.find(i=>i.id===target.objectId);if(!layer)throw Error('The destination object was removed.');
      const state=materializeStates(layer).find(s=>s.id===target.stateId);if(!state)throw Error('The destination state was removed.');
      state.media=media;if(state.trigger.type==='default')layer.src=mediaPoster(media);
      selectItem(layer.id);stateId=state.id;
    }else{
      if(doc.images.length>=200)throw Error('A world can contain up to 200 images.');
      const position=world({x:width/2,y:height/2}),poster=mediaPoster(media);
      const layer={id:crypto.randomUUID(),name:files[0].name.replace(/\.[^.]+$/,'').slice(0,100),src:poster,...position,width:4,rotation:0,cutout:clone(DEFAULT_IMAGE_CUTOUT),
        states:[{id:'default',name:'Default',media:{type:'image',src:poster},trigger:{type:'default'}},{id:crypto.randomUUID(),name:'Nearby',media,trigger:{type:'proximity',radius:5}}]};
      doc.images.push(layer);selectItem(layer.id);stateId=layer.states[1].id;
    }
    previewState=false;changed(before);showInspectorTab('attrib');
  }catch(error){status(error.message,true);}
}
for(const [type,id] of [['video','video-file'],['sequence','sequence-files'],['image','state-image-file']])$('#'+id).onchange=event=>{
  const files=[...event.target.files],target=mediaImportTarget;event.target.value='';receiveMedia(type,files,target);
};
function reorderItems(direction,extreme=false){
  if(!selectionIds.size)return;commitCutoutEdit();const before=clone(doc);
  doc.images=reorderSelection(doc.images,selectionIds,direction,extreme);changed(before);
}
function remove(){
  if(!selectionIds.size)return;commitCutoutEdit();const before=clone(doc);
  doc.images=doc.images.filter(i=>!selectionIds.has(i.id));doc.attention=doc.attention.filter(i=>!selectionIds.has(i.id));
  selectionIds.clear();syncSelection();changed(before);
}
function copyItems(){
  if(!selectionIds.size)return null;
  commitCutoutEdit();clipboard=copySelection(doc,selectionIds);pasteCount=0;return JSON.stringify(clipboard);
}
function pasteItems(text){
  if(drag)return;
  try{
    const packet=text?parseSelection(text):clipboard;if(!packet)return;
    if(JSON.stringify(packet)!==JSON.stringify(clipboard)){clipboard=packet;pasteCount=0;}
    const pasted=pasteSelection(doc,packet,(pasteCount+1)*.3);if(!pasted)return;
    commitCutoutEdit();const before=clone(doc);doc=pasted.document;selectionIds=pasted.ids;syncSelection();pasteCount++;
    setPlacementTool(null);changed(before);canvas.focus();
  }catch(error){status(error.message,true);}
}
const textEditing=target=>target?.matches?.('input,textarea,select,[contenteditable="true"]');
window.addEventListener('copy',event=>{
  if(!workspaceVisible||textEditing(event.target)||drag)return;
  const text=copyItems();if(!text)return;
  event.preventDefault();event.clipboardData?.setData('text/plain',text);
});
window.addEventListener('paste',event=>{
  if(!workspaceVisible||textEditing(event.target)||drag)return;
  const text=event.clipboardData?.getData('text/plain');
  if(!text?.includes('collage-world-selection'))return;
  event.preventDefault();pasteItems(text);
});
const cutoutRanges=['margin','marginVariation','marginTemporal','detail','detailVariation','detailTemporal','edgeWidth','edgeVariation','edgeTemporal','edgeStraightBias'];
function cutoutValue(){return {...clone(DEFAULT_IMAGE_CUTOUT),enabled:false,...item()?.cutout};}
function cutoutOutput(key,value){return key==='margin'||key==='edgeWidth'?Number(value.toFixed(1))+' px':Math.round(value*100)+'%';}
function updateCutoutUI(){
  const current=item(),value=cutoutValue();
  $('#image-cutout-enabled').checked=value.enabled;$('#image-cutout-mode').value=value.mode;$('#image-cutout-playback').value=value.playback??'static';$('#image-cutout-edgeDirection').value=value.edgeDirection??'outward';$('#image-cutout-resolution').value=value.resolution;
  for(const key of cutoutRanges){$('#image-cutout-'+key).value=value[key];document.querySelector(`output[for="image-cutout-${key}"]`).value=cutoutOutput(key,value[key]);}
  for(const key of ['marginTemporal','detailTemporal','edgeTemporal']){$('#image-cutout-'+key).disabled=value.playback!=='dynamic';$('#image-cutout-'+key).title=value.playback==='dynamic'?'':'Choose Dynamic to animate this variation';}
  $('#clear-mask').disabled=!current?.cutout?.paths?.length;
  if(!current){maskTool=false;$('#draw-mask').setAttribute('data-active','false');if(!focusTool)canvas.style.cursor='';}
}
function beginCutoutEdit(){
  if(!item())return false;
  if(!cutoutEdit){cutoutEdit={before:clone(doc),id:item().id};clearTimeout(saveTimer);reportState();}
  if(!item().cutout)item().cutout=cutoutValue();return true;
}
function commitCutoutEdit(){if(!cutoutEdit)return;const before=cutoutEdit.before;cutoutEdit=null;changed(before);reportState();}
function cancelCutoutEdit(){if(!cutoutEdit)return;doc=cutoutEdit.before;cutoutEdit=null;updateUI();queueDraw();reportState();if(dirty)saveTimer=setTimeout(save,600);}
function cancelDrag(){if(drag?.before)doc=drag.before;if(drag?.previous){selectionIds=drag.previous;syncSelection();}drag=null;updateUI();queueDraw();if(dirty)saveTimer=setTimeout(save,600);}
for(const key of cutoutRanges){
  const input=$('#image-cutout-'+key);
  input.addEventListener('input',()=>{if(!beginCutoutEdit())return;item().cutout[key]=Number(input.value);document.querySelector(`output[for="image-cutout-${key}"]`).value=cutoutOutput(key,Number(input.value));queueDraw();});
  input.addEventListener('change',commitCutoutEdit);input.addEventListener('blur',commitCutoutEdit);
}
// Use the same gesture transaction as paper controls: one undo and disk save
// per completed slider edit, preserving the authored image/mask coordinates.
for(const axis of ['horizontal','vertical']){
  const input=$('#image-parallax-'+axis);
  input.addEventListener('input',()=>{
    if(!item())return;
    if(!cutoutEdit){cutoutEdit={before:clone(doc),id:item().id};clearTimeout(saveTimer);reportState();}
    item().parallax={horizontal:0,vertical:0,...item().parallax,[axis]:Number(input.value)};
    document.querySelector(`output[for="image-parallax-${axis}"]`).value=Math.round(Number(input.value)*100)+'%';
  });
  input.addEventListener('change',commitCutoutEdit);input.addEventListener('blur',commitCutoutEdit);
}
for(const key of ['enabled','mode','playback','edgeDirection','resolution'])$('#image-cutout-'+key).addEventListener('change',e=>{
  if(!beginCutoutEdit())return;item().cutout[key]=key==='enabled'?e.target.checked:key==='resolution'?Number(e.target.value):e.target.value;commitCutoutEdit();
});
$('#draw-mask').onclick=()=>{
  if(!item())return;behaviorUI.cancel();commitCutoutEdit();const active=!maskTool;setPlacementTool(null);maskTool=active;$('#draw-mask').setAttribute('data-active',String(maskTool));canvas.style.cursor=maskTool?'crosshair':'';queueDraw();
};
$('#clear-mask').onclick=()=>{if(!item()?.cutout)return;commitCutoutEdit();const before=clone(doc);item().cutout.paths=[];delete item().cutout.pathOperations;polygonMask=null;changed(before);};
for(const field of ['x','z','width','rotation'])$('#image-'+field).addEventListener('change',e=>{
  if(!item())return;const value=Number(e.target.value);if(!Number.isFinite(value)){updateUI();return;}const before=clone(doc);
  const next=field==='rotation'?value*Math.PI/180:field==='width'?Math.max(.1,Math.min(100,value)):value;
  if(behaviorUI.editTransform({[field]:next}))return;
  item()[field]=next;changed(before);
});
for(const field of ['x','z'])$('#spawn-'+field).addEventListener('change',e=>{const value=Number(e.target.value);if(!Number.isFinite(value)){updateUI();return;}const before=clone(doc);doc.spawn[field]=value;changed(before);});
for(const [id,delta] of [['backward',-1],['forward',1]])$('#'+id).onclick=()=>reorderItems(delta);
for(const field of ['name','x','z','height','importance'])$('#focus-'+field).addEventListener('change',e=>{
  const focus=focusItem();if(!focus)return;const before=clone(doc);
  if(field==='name')focus.name=e.target.value.trim().slice(0,100)||'Attention point';
  else{const value=Number(e.target.value);if(!Number.isFinite(value)){updateUI();return;}const limits=field==='importance'?[0,1]:field==='height'?[0,20]:[-1000,1000];focus[field]=Math.max(limits[0],Math.min(limits[1],value));}
  changed(before);
});
$('#delete-focus').onclick=remove;
$('#delete-image').onclick=remove;$('#save-world').onclick=save;
function setPlacementTool(tool){polygonMask=null;maskTool=false;$('#draw-mask').setAttribute('data-active','false');focusTool=tool==='focus';canvas.style.cursor=tool?'crosshair':'';}
function closeAddMenu(restoreFocus=false){
  const open=!$('#add-menu').hidden;$('#add-menu').hidden=true;$('#add-menu-toggle').setAttribute('data-open','false');
  if(open&&restoreFocus)$('#add-menu-toggle').focus();return open;
}
function openAddMenu(last=false){
  $('#add-menu').hidden=false;$('#add-menu-toggle').setAttribute('data-open','true');
  const options=[...$('#add-menu').querySelectorAll('button')];options[last?options.length-1:0].focus();
}
$('#add-menu-toggle').onclick=()=>{if(!closeAddMenu())openAddMenu();};
$('#add-menu-toggle').addEventListener('keydown',event=>{
  if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();openAddMenu(event.key==='ArrowUp');}
});
$('#add-menu').addEventListener('keydown',event=>{
  if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
    event.preventDefault();const options=[...$('#add-menu').querySelectorAll('button')],index=options.indexOf(document.activeElement);
    options[event.key==='Home'?0:event.key==='End'?options.length-1:(index+(event.key==='ArrowDown'?1:options.length-1))%options.length].focus();
  }
  if(event.key==='Tab'){event.preventDefault();closeAddMenu(event.shiftKey);if(!event.shiftKey)canvas.focus();}
});
document.addEventListener('pointerdown',event=>{if(!event.target.closest('.add-control'))closeAddMenu();});
$('#add-focus').onclick=()=>{closeAddMenu();setPlacementTool(focusTool?null:'focus');canvas.focus();};
window.addEventListener('keydown',e=>{
  if(e.key==='Alt'){maskAlt=true;queueDraw();}
  if(e.key==='Escape'&&closeAddMenu(true)){e.preventDefault();return;}
  if(e.key==='Escape'){behaviorUI.cancel();cancelDrag();cancelCutoutEdit();setPlacementTool(null);queueDraw();return;}
  if(polygonMask&&!textEditing(e.target)){
    if(e.key==='Enter'){e.preventDefault();const stroke=polygonMask;polygonMask=null;finishMask(stroke);return;}
    if(e.key==='Backspace'||e.key==='Delete'){e.preventDefault();polygonMask.points.pop();if(!polygonMask.points.length)polygonMask=null;queueDraw();return;}
    if(e.metaKey||e.ctrlKey)return;
  }
  if(drag?.type==='mask'){if(e.key==='Delete'||e.key==='Backspace'||(e.metaKey||e.ctrlKey))e.preventDefault();return;}
  if(textEditing(e.target))return;
  if(drag)return;
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='a'){e.preventDefault();selectionIds=new Set([...doc.images,...doc.attention].map(i=>i.id));syncSelection();updateUI();draw();return;}
  if((e.metaKey||e.ctrlKey)&&(['BracketLeft','BracketRight'].includes(e.code)||['[',']','{','}'].includes(e.key))){
    e.preventDefault();reorderItems(e.code==='BracketRight'||e.key===']'||e.key==='}'?1:-1,e.shiftKey);return;
  }
  if(!e.metaKey&&!e.ctrlKey&&e.key.toLowerCase()==='f'){e.preventDefault();fit();return;}
  if(e.code==='Space'){space=true;e.preventDefault();}
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();history(e.shiftKey?1:-1);}
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();save();}
  if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();remove();}
  if(e.key==='Escape')setPlacementTool(null);
});
window.addEventListener('keyup',e=>{if(e.key==='Alt'){maskAlt=false;queueDraw();}if(e.code==='Space')space=false;});window.addEventListener('blur',()=>{space=false;});
const readData=blob=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('Could not read image'));reader.readAsDataURL(blob);});
async function prepareImage(file){
  if(!/^image\/(png|jpeg|webp|gif)$/.test(file.type))throw new Error('Use PNG, JPEG, WebP, or GIF images.');
  if(file.size>40*1024*1024)throw new Error('Choose an image smaller than 40 MB.');
  const url=await readData(file),image=new Image();await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('Could not open image'));image.src=url;});
  const factor=Math.min(1,2048/Math.max(image.naturalWidth,image.naturalHeight));const output=document.createElement('canvas');output.width=Math.max(1,Math.round(image.naturalWidth*factor));output.height=Math.max(1,Math.round(image.naturalHeight*factor));output.getContext('2d').drawImage(image,0,0,output.width,output.height);
  return output.toDataURL(file.type==='image/jpeg'?'image/jpeg':'image/png',.9);
}
async function addImages(files,point){
  const accepted=[...files].filter(f=>f.type.startsWith('image/'));if(!accepted.length)return;
  if(doc.images.length+accepted.length>200){status('A world can contain up to 200 images.');return;}
  status('Importing…');
  try{
    const sources=[];for(const file of accepted)sources.push(await uploadAsset(await (await fetch(await prepareImage(file))).blob()));
    const before=clone(doc),position=point?world(point):world({x:width/2,y:height/2});
    selectionIds.clear();
    for(const [index,src] of sources.entries()){const image={id:crypto.randomUUID(),name:accepted[index].name.replace(/\.[^.]+$/,'').slice(0,100),src,x:position.x+index*.3,z:position.z+index*.3,width:4,rotation:0,cutout:clone(DEFAULT_IMAGE_CUTOUT)};doc.images.push(image);selectionIds.add(image.id);imageFor(src);}
    syncSelection();changed(before);
  }catch(error){status(error.message,true);}
}
$('#add-images').onclick=()=>{closeAddMenu(true);$('#image-files').click();};$('#image-files').onchange=e=>{addImages(e.target.files);e.target.value='';};
wrap.addEventListener('dragover',e=>{e.preventDefault();$('#drop-hint').hidden=false;});
wrap.addEventListener('dragleave',e=>{if(!wrap.contains(e.relatedTarget))$('#drop-hint').hidden=true;});
wrap.addEventListener('drop',e=>{e.preventDefault();$('#drop-hint').hidden=true;addImages(e.dataTransfer.files,localPoint(e));});
function download(data,name){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('#export-world').onclick=async()=>{
  status('Preparing export…');try{
    const portable=clone(doc),assets={};
    for(const src of new Set(portable.images.flatMap(mediaSources))){
      if(src.startsWith('data:'))continue;
      const response=await fetch(src);if(!response.ok)throw Error('A source asset is unavailable for export.');assets[src]=await readData(await response.blob());
    }
    download({...portable,assets},'collage-world.json');status(dirty?'Unsaved':'Saved');
  }catch(error){status(error.message,true);}
};
$('#import-world').onclick=()=>$('#world-file').click();$('#world-file').onchange=async event=>{
  const file=event.target.files[0];event.target.value='';if(!file)return;
  try{
    const parsed=JSON.parse(await file.text()),next=validateWorld(parsed),mapping=new Map();
    if(parsed.assets){
      for(const src of new Set(next.images.flatMap(mediaSources))){
        const data=parsed.assets[src];if(data===undefined)continue;
        if(typeof data!=='string'||!/^data:(image\/(png|jpeg|webp|gif)|video\/(mp4|webm));base64,/.test(data))throw Error('Invalid portable media asset.');
        mapping.set(src,await uploadAsset(await (await fetch(data)).blob()));
      }
    }
    for(const src of new Set(next.images.flatMap(mediaSources)))if(src.startsWith('data:'))mapping.set(src,await uploadAsset(await (await fetch(src)).blob()));
    next.images.forEach(layer=>remapMediaSources(layer,src=>mapping.get(src)||src));
    const before=clone(doc);doc=next;selectionIds.clear();syncSelection();changed(before);fit();
  }catch(error){status('Import failed: '+error.message,true);}
};
window.addEventListener('beforeunload',e=>{if(dirty||saving){e.preventDefault();e.returnValue='';}});
function resize(){const box=wrap.getBoundingClientRect();if(!box.width||!box.height)return;width=box.width;height=box.height;dpr=Math.min(devicePixelRatio||1,2);canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);draw();}
new ResizeObserver(resize).observe(wrap);
onWorkspaceVisibility(visible=>{
  workspaceVisible=visible;
  if(visible)requestAnimationFrame(()=>{resize();reportState();});
  else{if(drag)cancelDrag();commitCutoutEdit();clearTimeout(previewTimer);previewTimer=null;if(drawRequest!==null)cancelAnimationFrame(drawRequest);drawRequest=null;}
});
window.addEventListener('pagehide',()=>{workspaceVisible=false;clearTimeout(previewTimer);if(drawRequest!==null)cancelAnimationFrame(drawRequest);});
async function initialize(){
  document.querySelector('main').inert=true;
  try{doc=await loadWorld();status('Saved');}catch(error){status('Load failed: '+error.message,true);}
  document.querySelector('main').inert=false;
  updateUI();requestAnimationFrame(fit);
}
initialize();

onWorkspaceCommand(async command=>{
 if(command?.type!=='prepare-play')return;
 if(drag||polygonMask||behaviorUI.busy)throw Error('Finish or cancel the current mask or drag before playing.');
 behaviorUI.cancel();commitCutoutEdit();clearTimeout(saveTimer);
 while(saving)await new Promise(resolve=>setTimeout(resolve,30));
 await save();
 while(saving)await new Promise(resolve=>setTimeout(resolve,30));
 if(dirty)throw Error('Save the world successfully before playing.');
});
