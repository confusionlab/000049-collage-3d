import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {DEFAULT_IMAGE_CUTOUT,imageSelectionMask} from '../src/image-cutout.js';
import {validateWorld} from '../src/world-document.js';
import {transformedObject} from '../src/object-behavior.js';
import {boxSelection,copySelection,parseSelection,pasteSelection,moveSelection} from '../src/world-selection.js';

const source=fs.readFileSync(new URL('../src/world-editor.js',import.meta.url),'utf8');
// Execute the real registered pointer handlers and history functions. Rendering,
// DOM labels and timers are adapters; no gesture or undo logic is copied here.
function section(from,to){
 const start=source.indexOf(from),end=source.indexOf(to,start);
 assert.ok(start>=0&&end>start,`Editor source boundary missing: ${from}`);
 return source.slice(start,end);
}
function harness({rotation=0,imageWidth=4,pixelsPerUnit=100,cutout}={}){
 const image={id:'photo',name:'Photograph',src:'/images/test.png',x:0,z:0,width:imageWidth,rotation};
 if(cutout)image.cutout=structuredClone(cutout);
 const handlers=new Map(),timers=new Map(),elements=new Map();let nextTimer=0;
 const document={version:1,images:[image],attention:[],spawn:{x:0,z:0}},saved=[];
 const context=vm.createContext({
  behaviorUI:{busy:false,pose:()=>null,pointerDown:()=>false,pointerMove:()=>false,pointerUp:()=>false,cancel(){}},transformedObject,DEFAULT_IMAGE_CUTOUT,doc:document,selected:'photo',selectedFocus:null,
  drag:null,polygonMask:null,maskPointer:null,maskAlt:false,maskTool:true,space:false,focusTool:false,spawnTool:false,boxTool:false,
  selectionIds:new Set(['photo']),boxSelection,copySelection,parseSelection,pasteSelection,moveSelection,clipboard:null,pasteCount:0,crypto:globalThis.crypto,previewFrame:0,displayedImage:()=>({naturalWidth:1000,naturalHeight:500}),imageHit:(_,u,v)=>u>=0&&u<=1&&v>=0&&v<=1,
  undo:[],redo:[],dirty:false,revision:0,saveTimer:null,cutoutEdit:null,
  clone:structuredClone,
  canvas:{addEventListener:(type,listener)=>handlers.set(type,listener),focus(){},setPointerCapture(){},style:{}},
  $:selector=>{if(!elements.has(selector))elements.set(selector,{setAttribute(){}});return elements.get(selector);},
  scale:()=>pixelsPerUnit,project:p=>({x:400+p.x*pixelsPerUnit,y:350+p.z*pixelsPerUnit}),world:p=>({x:(p.x-400)/pixelsPerUnit,z:(p.y-350)/pixelsPerUnit}),
  imageFor:()=>({naturalWidth:1000,naturalHeight:500}),
  localPoint:event=>({x:event.clientX-17,y:event.clientY-29}),
  setTimeout:callback=>{const id=++nextTimer;timers.set(id,callback);return id;},
  clearTimeout:id=>timers.delete(id),draw(){},queueDraw(){},updateUI(){},reportState(){},
  status(text){context.lastStatus=text;},
  save(){saved.push(structuredClone(context.doc));},
 });
 context.item=()=>context.doc.images.find(layer=>layer.id===context.selected);
 context.focusItem=()=>context.doc.attention.find(point=>point.id===context.selectedFocus);
 vm.runInContext([
  section('const shownObject=','function updateTransformFields(){'),
  section('function syncSelection(){','const label='),
  section('function hitTest(',"canvas.addEventListener('pointerdown'"),
  section('function commitCutoutEdit(){','function cancelCutoutEdit(){'),
  section('function remove(){','const textEditing='),
  section('function ratio(image){','function queueDraw('),
  section('function changed(before){','async function save(){'),
  section('function history(direction){','function setZoom('),
  section('function cancelCutoutEdit(){','for(const key of cutoutRanges)'),
  section('function setPlacementTool(tool){','function closeAddMenu('),
  section("canvas.addEventListener('pointerdown'","canvas.addEventListener('contextmenu'"),
 ].join('\n'),context,{filename:'world-editor-mask-handlers.js'});
 const event=(x,y)=>({clientX:x+17,clientY:y+29,button:0,pointerId:1});
 const fire=(type,point,extra={})=>handlers.get(type)({...event(...point),...extra});
 return {context,saved,timers,
  document:()=>structuredClone(context.doc),
  stroke(points){fire('pointerdown',points[0]);for(const point of points.slice(1,-1))fire('pointermove',point);fire('pointerup',points.at(-1));},
  fire,
  cancel(){handlers.get('pointercancel')();},
  undo(){context.history(-1);},redo(){context.history(1);},
  flushSave(){const pending=[...timers.values()];timers.clear();pending.forEach(callback=>callback());},
 };
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} differs from ${b}`);
const normalized=[[.1,.2],[.9,.2],[.9,.8],[.1,.8]];

test('freehand pointer gestures save normalized coordinates on translated, rotated and resized images',()=>{
 // Same image-space rectangle, expressed independently as screen coordinates.
 const cases=[
  {options:{},points:[[240,290],[560,290],[560,410],[240,410]]},
  {options:{rotation:Math.PI/2},points:[[460,190],[460,510],[340,510],[340,190]]},
  {options:{rotation:Math.PI/2,imageWidth:2,pixelsPerUnit:150},points:[[445,230],[445,470],[355,470],[355,230]]},
 ];
 for(const {options,points} of cases){
  const editor=harness(options);editor.stroke(points);
  const doc=editor.document(),cutout=doc.images[0].cutout;
  assert.equal(cutout.enabled,true);assert.equal(cutout.mode,'keep');assert.equal(cutout.paths.length,1);
  cutout.paths[0].forEach((point,i)=>point.forEach((value,j)=>near(value,normalized[i][j])));
  assert.equal(editor.context.undo.length,1);assert.equal(editor.context.dirty,true);
  assert.equal(editor.saved.length,0,'a gesture schedules a save rather than saving mid-stroke');
  editor.flushSave();assert.deepEqual(editor.saved,[doc]);assert.deepEqual(validateWorld(doc).images[0].cutout,cutout);
 }
});

test('canceling a partial stroke leaves document, history and saves unchanged',()=>{
 const editor=harness(),before=editor.document();
 editor.fire('pointerdown',[240,290]);editor.fire('pointermove',[560,290]);editor.fire('pointermove',[560,410]);editor.cancel();
 assert.deepEqual(editor.document(),before);assert.equal(editor.context.undo.length,0);assert.equal(editor.context.redo.length,0);
 assert.equal(editor.context.dirty,false);editor.flushSave();assert.equal(editor.saved.length,0);
});

test('undo and redo restore complete mask authoring revisions and schedule durable saves',()=>{
 const editor=harness(),original=editor.document();editor.stroke([[240,290],[560,290],[560,410],[240,410]]);
 const masked=editor.document();editor.undo();assert.deepEqual(editor.document(),original);assert.equal(editor.context.redo.length,1);
 editor.flushSave();assert.deepEqual(editor.saved.at(-1),original);
 editor.redo();assert.deepEqual(editor.document(),masked);assert.equal(editor.context.redo.length,0);
 editor.flushSave();assert.deepEqual(editor.saved.at(-1),masked);
});

test('a click or straight line does not create mask history or a save',()=>{
 for(const points of [[[400,350],[400,350]],[[240,350],[400,350],[560,350]]]){
  const editor=harness(),before=editor.document();editor.stroke(points);
  assert.deepEqual(editor.document(),before);assert.equal(editor.context.undo.length,0);assert.equal(editor.context.dirty,false);
  editor.flushSave();assert.equal(editor.saved.length,0);
 }
});

test('successive strokes retain union metadata and preserve independent hole/edge settings',()=>{
 for(const mode of ['keep','hole']){
  const editor=harness({cutout:{...structuredClone(DEFAULT_IMAGE_CUTOUT),mode,edgeDirection:'inward',edgeWidth:7}});
  editor.stroke([[240,290],[480,290],[480,410],[240,410]]);
  editor.stroke([[320,310],[560,310],[560,430],[320,430]]);
  const cutout=editor.document().images[0].cutout;
  assert.equal(cutout.paths.length,2);assert.equal(cutout.mode,mode);assert.equal(cutout.edgeDirection,'inward');assert.equal(cutout.edgeWidth,7);
  // Feed the authored document to the actual mask renderer: overlap belongs to
  // the same union, and does not toggle back to a hole/retained island.
  const mask=imageSelectionMask(new Uint8Array(100*100).fill(255),100,100,cutout.paths,mode);
  assert.equal(mask[50*100+50],mode==='keep'?1:0);
  assert.equal(mask[5*100+5],mode==='keep'?0:1);
  assert.equal(editor.context.undo.length,2);
 }
});

test('the total point guard rejects an oversized stroke without altering existing paths',()=>{
 const paths=Array.from({length:16},()=>Array.from({length:2048},(_,i)=>[i%2,.25+(i%3)*.1]));
 const editor=harness({cutout:{...structuredClone(DEFAULT_IMAGE_CUTOUT),paths}}),before=editor.document();
 editor.stroke([[240,290],[560,290],[560,410],[240,410]]);
 assert.deepEqual(editor.document(),before);assert.equal(editor.context.undo.length,0);assert.match(editor.context.lastStatus,/too detailed/i);
 editor.flushSave();assert.equal(editor.saved.length,0);
});

test('rejecting an oversized stroke preserves the pending save for earlier valid edits',()=>{
 const paths=Array.from({length:16},()=>Array.from({length:2048},(_,i)=>[i%2,.25+(i%3)*.1]));
 const editor=harness({cutout:{...structuredClone(DEFAULT_IMAGE_CUTOUT),paths}});
 editor.context.dirty=true;
 editor.stroke([[240,290],[560,290],[560,410],[240,410]]);
 editor.flushSave();assert.equal(editor.saved.length,1);
 assert.deepEqual(editor.saved[0],editor.document());
});

function selectionHarness(){
 const editor=harness({imageWidth:2}),c=editor.context;c.maskTool=false;
 c.doc.spawn={x:20,z:20};c.doc.images.push({...structuredClone(c.doc.images[0]),id:'second',x:4});
 c.doc.attention.push({id:'focus',name:'Focus',x:0,z:3,height:1.45,importance:.9});
 return editor;
}
test('Shift toggles selections, group dragging preserves spacing, and undo restores the group',()=>{
 const editor=selectionHarness(),c=editor.context;
 editor.fire('pointerdown',[800,350],{shiftKey:true});editor.fire('pointerup',[800,350]);
 assert.deepEqual([...c.selectionIds].sort(),['photo','second']);
 const before=editor.document();
 editor.fire('pointerdown',[400,350]);editor.fire('pointermove',[450,390]);editor.fire('pointerup',[450,390]);
 assert.equal(c.doc.images[0].x,.5);assert.equal(c.doc.images[1].x,4.5);near(c.doc.images[0].z,.4);
 assert.equal(c.undo.length,1);editor.undo();assert.deepEqual(editor.document(),before);
 editor.fire('pointerdown',[800,350],{shiftKey:true});editor.fire('pointerup',[800,350]);assert.deepEqual([...c.selectionIds],['photo']);
});
test('box selection works in both drag directions, extends with Shift, and cancels without edits',()=>{
 const editor=selectionHarness(),c=editor.context;
 editor.fire('pointerdown',[950,460]);editor.fire('pointermove',[270,270]);editor.fire('pointerup',[270,270]);
 assert.deepEqual([...c.selectionIds].sort(),['photo','second']);assert.equal(c.undo.length,0);
 editor.fire('pointerdown',[370,620],{shiftKey:true});editor.fire('pointermove',[430,680]);editor.fire('pointerup',[430,680]);
 assert.equal(c.selectionIds.size,3);
 editor.fire('pointerdown',[100,100]);editor.fire('pointermove',[150,150]);editor.cancel();assert.equal(c.selectionIds.size,3);
});
test('copy/paste keeps media linked and nested settings independent; delete/undo are atomic',()=>{
 const editor=selectionHarness(),c=editor.context;
 c.doc.images[0].cutout={...structuredClone(DEFAULT_IMAGE_CUTOUT),paths:[[[0,0],[1,0],[1,1]]],mode:'hole',edgeDirection:'inward',playback:'dynamic'};
 c.doc.images[0].parallax={horizontal:.6,vertical:-.4};c.selectionIds=new Set(['photo','focus']);c.syncSelection();
 const original=editor.document(),text=c.copyItems();c.pasteItems(text);
 assert.equal(c.doc.images.length,3);assert.equal(c.doc.attention.length,2);assert.equal(c.selectionIds.size,2);
 const copy=c.doc.images[2];assert.equal(copy.src,c.doc.images[0].src);assert.notEqual(copy.id,'photo');
 assert.deepEqual(copy.cutout,c.doc.images[0].cutout);assert.deepEqual(copy.parallax,c.doc.images[0].parallax);
 assert.notEqual(copy.cutout.paths,c.doc.images[0].cutout.paths);assert.equal(copy.x,.3);assert.equal(c.doc.attention[1].z,3.3);
 c.remove();assert.equal(c.doc.images.length,2);assert.equal(c.doc.attention.length,1);
 editor.undo();assert.equal(c.doc.images.length,3);editor.undo();assert.deepEqual(editor.document(),original);
 editor.redo();assert.equal(c.doc.images.length,3);editor.flushSave();assert.equal(editor.saved.at(-1).images[2].src,copy.src);
});

test('Alt-drag duplicates the selected group once with shared media and a single undo step',()=>{
 const editor=selectionHarness(),c=editor.context;c.selectionIds=new Set(['photo','second','focus']);c.syncSelection();
 const before=editor.document();
 editor.fire('pointerdown',[400,350],{altKey:true});editor.fire('pointermove',[430,390]);editor.fire('pointermove',[460,400]);editor.fire('pointerup',[460,400]);
 assert.equal(c.doc.images.length,4);assert.equal(c.doc.attention.length,2);assert.equal(c.selectionIds.size,3);assert.equal(c.undo.length,1);
 assert.deepEqual(c.doc.images.slice(0,2),before.images);assert.equal(c.doc.images[2].src,c.doc.images[0].src);
 near(c.doc.images[2].x,.6);near(c.doc.images[3].x,4.6);near(c.doc.attention[1].z,3.5);
 editor.undo();assert.deepEqual(editor.document(),before);editor.redo();assert.equal(c.doc.images.length,4);
});
test('Alt-click and canceled Alt-drag leave no duplicate or pending save',()=>{
 const editor=selectionHarness(),c=editor.context,before=editor.document();
 editor.fire('pointerdown',[400,350],{altKey:true});editor.fire('pointerup',[400,350]);assert.deepEqual(editor.document(),before);assert.equal(c.undo.length,0);
 editor.fire('pointerdown',[400,350],{altKey:true});editor.fire('pointermove',[450,390]);assert.equal(c.doc.images.length,3);
 editor.cancel();assert.deepEqual(editor.document(),before);assert.deepEqual([...c.selectionIds],['photo']);editor.flushSave();assert.equal(editor.saved.length,0);
});


test('polygon clicks commit only on the starting point and form a single undo revision',()=>{
 const editor=harness(),points=[[240,290],[560,290],[400,410]];
 for(const p of points){editor.fire('pointerdown',p);editor.fire('pointerup',p);}
 assert.equal(editor.context.undo.length,0);assert.equal(editor.document().images[0].cutout,undefined);
 editor.fire('pointerdown',points[0]);editor.fire('pointerup',points[0]);
 assert.equal(editor.document().images[0].cutout.paths[0].length,3);assert.equal(editor.context.undo.length,1);assert.equal(editor.context.polygonMask,null);
 editor.undo();assert.equal(editor.document().images[0].cutout,undefined);
});
test('Alt polygon locks subtract operation from its first click and saves it',()=>{
 const editor=harness();const points=[[240,290],[560,290],[400,410]];
 points.forEach((p,i)=>{editor.fire('pointerdown',p,{altKey:i===0});editor.fire('pointerup',p);});
 editor.fire('pointerdown',points[0]);editor.fire('pointerup',points[0]);
 assert.deepEqual(editor.document().images[0].cutout.pathOperations,['subtract']);editor.flushSave();assert.equal(editor.saved.length,1);
});
