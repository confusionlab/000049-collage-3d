import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {createWorldStorageMiddleware} from '../scripts/world-storage.mjs';
import {validateWorld} from '../src/world-document.js';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6a3sAAAAASUVORK5CYII=','base64');
const hash=createHash('sha256').update(png).digest('hex');
const mask=mode=>({enabled:true,mode,playback:mode==='keep'?'static':'dynamic',
  paths:[[[.05,.1],[.4,.08],[.45,.7],[.08,.8]],[[.65,.2],[.9,.22],[.85,.9],[.7,.7]]],
  margin:6,marginVariation:.33,marginTemporal:.21,detail:.83,detailVariation:.65,detailTemporal:.14,
  edgeWidth:2.2,edgeVariation:.49,edgeTemporal:.18,edgeStraightBias:.75,edgeDirection:mode==='keep'?'outward':'inward',resolution:768});
const document=()=>({version:1,images:['keep','hole'].map((mode,index)=>({
  id:mode,name:`${mode} photograph`,src:`data:image/png;base64,${png.toString('base64')}`,
  x:index*3,z:-2,width:5,rotation:.15,cutout:mask(mode),parallax:{horizontal:.65,vertical:-.3},
})),spawn:{x:3,z:4},attention:[]});

async function fixture(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'collage-cutout-storage-')),servers=[];
  const start=async()=>{
    const middleware=createWorldStorageMiddleware({root});
    const server=http.createServer((req,res)=>middleware(req,res,()=>{res.statusCode=404;res.end();}));
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));servers.push(server);
    return `http://127.0.0.1:${server.address().port}`;
  };
  t.after(async()=>{
    for(const server of servers){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
    await fs.rm(root,{recursive:true,force:true});
  });
  return {root,start,url:await start()};
}
const put=(url,value)=>fetch(`${url}/api/world`,{method:'PUT',headers:{'Content-Type':'application/json',Origin:url},body:JSON.stringify(value)});

test('keep/hole masks, disconnected paths, paper settings and original upload survive server restart',async t=>{
  const {root,url,start}=await fixture(t),original=document();
  const response=await put(url,original);assert.equal(response.status,200);
  const saved=await response.json();
  saved.images.forEach((image,index)=>{
    assert.deepEqual(image.cutout,original.images[index].cutout,'saving must not discard or coarsen a hand-drawn mask');
    assert.equal(image.src,`/worlds/images/${hash}.png`);
    assert.deepEqual(image.parallax,original.images[index].parallax);
  });
  assert.deepEqual(await fs.readFile(path.join(root,'public/worlds/images',`${hash}.png`)),png);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(root,'public/worlds/default.json'),'utf8')),saved);
  const restarted=await start(),reloaded=await (await fetch(`${restarted}/api/world`)).json();
  assert.deepEqual(reloaded,saved);
  assert.deepEqual(Buffer.from(await (await fetch(`${restarted}${reloaded.images[0].src}`)).arrayBuffer()),png);
});

test('invalid cutout masks or paper settings cannot replace a valid saved world',async t=>{
  const {root,url}=await fixture(t);assert.equal((await put(url,document())).status,200);
  const file=path.join(root,'public/worlds/default.json'),previous=await fs.readFile(file,'utf8');
  const invalid=[
    {mode:'erase'}, {enabled:'true'}, {paths:'polygon'}, {paths:[[[0,0],[1,1]]]},
    {paths:[[[0,0],[1,0],[.5,1.01]]]}, {paths:[[[0,0],[1,0],[-.01,1]]]},
    {paths:[[[0,0],[1,0],[null,1]]]}, {paths:[[[0,0],[1,0],[.5]]]},
    {margin:-1}, {edgeWidth:-.1}, {detail:1.01}, {marginVariation:-.01},
    {marginTemporal:1.01}, {detailVariation:1.01}, {detailTemporal:-.01},
    {edgeVariation:1.01}, {edgeTemporal:-.01}, {edgeStraightBias:1.01}, {edgeDirection:'sideways'}, {resolution:1537},
  ];
  for(const changes of invalid){
    const bad=document();Object.assign(bad.images[0].cutout,changes);
    const response=await put(url,bad);
    assert.equal(response.status,400,JSON.stringify(changes));
    assert.equal(await fs.readFile(file,'utf8'),previous,'invalid cutout must not overwrite saved content');
  }
  assert.deepEqual(await fs.readdir(path.join(root,'public/worlds/images')),[`${hash}.png`]);
  assert.ok((await fs.readdir(path.join(root,'public/worlds'))).every(name=>!name.endsWith('.tmp')));
});

test('portable export/import keeps cutouts editable and image bytes reusable in a different project',async t=>{
  const first=await fixture(t),second=await fixture(t);
  const saved=await (await put(first.url,document())).json();
  const portable=structuredClone(saved);
  for(const image of portable.images){
    const response=await fetch(`${first.url}${image.src}`);
    const bytes=Buffer.from(await response.arrayBuffer());
    image.src=`data:${response.headers.get('content-type')};base64,${bytes.toString('base64')}`;
  }
  const imported=validateWorld(JSON.parse(JSON.stringify(portable)));
  imported.images.forEach((image,index)=>assert.deepEqual(image.cutout,document().images[index].cutout));
  const response=await put(second.url,imported);assert.equal(response.status,200);
  assert.deepEqual(await response.json(),saved);
  assert.deepEqual(await fs.readFile(path.join(second.root,'public/worlds/images',`${hash}.png`)),png);
  // Disabling the effect retains the source paths for subsequent editing.
  imported.images[0].cutout.enabled=false;
  const disabled=await (await put(second.url,imported)).json();
  assert.deepEqual(disabled.images[0].cutout,imported.images[0].cutout);
});

test('pasting linked copies preserves attributes across reload without creating extra media files',async t=>{
 const {copySelection,pasteSelection}=await import('../src/world-selection.js');
 const {root,url,start}=await fixture(t);
 const saved=await (await put(url,document())).json();
 const packet=copySelection(saved,new Set(saved.images.map(i=>i.id)));
 const copied=pasteSelection(saved,packet).document;
 const response=await put(url,copied);assert.equal(response.status,200);
 const reloaded=await (await fetch(`${await start()}/api/world`)).json();
 assert.equal(reloaded.images.length,4);assert.equal(new Set(reloaded.images.map(i=>i.src)).size,1);
 assert.deepEqual(reloaded.images[2].cutout,saved.images[0].cutout);
 assert.deepEqual(reloaded.images[2].parallax,saved.images[0].parallax);
 assert.deepEqual(await fs.readdir(path.join(root,'public/worlds/images')),[`${hash}.png`]);
});
