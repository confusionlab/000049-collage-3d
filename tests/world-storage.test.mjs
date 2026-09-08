import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {createWorldStorageMiddleware,worldStoragePlugin} from '../scripts/world-storage.mjs';
import {defaultWorld} from '../src/world-document.js';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6a3sAAAAASUVORK5CYII=','base64');
const hash=createHash('sha256').update(png).digest('hex');
const document=()=>({version:1,images:[{id:'test',name:'Original photograph',src:`data:image/png;base64,${png.toString('base64')}`,x:1.2,z:-2,width:5,rotation:.15}],spawn:{x:3,z:4},attention:[{id:'focus-test',name:'Look here',x:3.8,z:4.7,height:1.45,importance:.8}]});

async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'collage-world-storage-'));
 const servers=[];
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
const put=(url,value,headers={})=>fetch(`${url}/api/world`,{method:'PUT',headers:{'Content-Type':'application/json',Origin:url,...headers},body:JSON.stringify(value)});

test('world saves survive a new server instance and preserve uploaded image bytes',async t=>{
 const {root,url,start}=await fixture(t);
 assert.deepEqual(await (await fetch(`${url}/api/world`)).json(),defaultWorld());
 const response=await put(url,document());assert.equal(response.status,200);
 const saved=await response.json();
 assert.equal(saved.images[0].src,`/worlds/images/${hash}.png`);
 assert.deepEqual(saved.spawn,{x:3,z:4});
 assert.deepEqual(saved.attention,document().attention);
 assert.deepEqual(await fs.readFile(path.join(root,'public/worlds/images',`${hash}.png`)),png);
 assert.deepEqual(JSON.parse(await fs.readFile(path.join(root,'public/worlds/default.json'),'utf8')),saved);
 const reloaded=await start();
 assert.deepEqual(await (await fetch(`${reloaded}/api/world`)).json(),saved);
 const image=await fetch(`${reloaded}${saved.images[0].src}`);
 assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/png');
 assert.deepEqual(Buffer.from(await image.arrayBuffer()),png);
 const head=await fetch(`${reloaded}${saved.images[0].src}`,{method:'HEAD'});
 assert.equal(head.status,200);assert.equal(Number(head.headers.get('content-length')),png.length);
 assert.equal(await head.text(),'');
});

test('invalid documents, malformed JSON, and invalid base64 leave the previous world intact',async t=>{
 const {root,url}=await fixture(t);
 await put(url,document());
 const file=path.join(root,'public/worlds/default.json'),previous=await fs.readFile(file,'utf8');
 for(const value of [{version:2,images:[]}, {...document(),spawn:{x:'bad',z:0}}, {...document(),images:[{...document().images[0],src:'data:image/png;base64,abc'}]}]){
  assert.equal((await put(url,value)).status,400);
  assert.equal(await fs.readFile(file,'utf8'),previous);
 }
 const bad=await fetch(`${url}/api/world`,{method:'PUT',headers:{'Content-Type':'application/json',Origin:url},body:'{'});
 assert.equal(bad.status,400);assert.equal(await fs.readFile(file,'utf8'),previous);
 const names=await fs.readdir(path.join(root,'public/worlds'));
 assert.ok(names.every(name=>!name.endsWith('.tmp')));
});

test('client paths cannot traverse outside image storage or load arbitrary files',async t=>{
 const {root,url}=await fixture(t);
 await put(url,document());
 const previous=await fs.readFile(path.join(root,'public/worlds/default.json'),'utf8');
 for(const src of ['/worlds/images/../../outside.png','/images/%2e%2e/outside.png','/images/a/../outside.png','file:///etc/passwd','https://example.com/image.png']){
  const invalid=document();invalid.images[0].src=src;
  assert.equal((await put(url,invalid)).status,400,src);
 }
 await fs.writeFile(path.join(root,'secret.txt'),'private fixture');
 for(const suffix of ['%2e%2e%2f%2e%2e%2fsecret.txt','secret.txt',`${hash}.png/anything`]){
  assert.equal((await fetch(`${url}/worlds/images/${suffix}`)).status,404);
 }
 assert.equal(await fs.readFile(path.join(root,'public/worlds/default.json'),'utf8'),previous);
});

test('cross-site saves are rejected without CORS permission or changing project files',async t=>{
 const {root,url}=await fixture(t);
 await put(url,document());
 const previous=await fs.readFile(path.join(root,'public/worlds/default.json'),'utf8');
 for(const headers of [{Origin:'https://example.com'},{Origin:'null'},{'Sec-Fetch-Site':'cross-site'},{Origin:'http://localhost:9999'}]){
  const response=await put(url,document(),headers);
  assert.equal(response.status,403);assert.equal(response.headers.get('access-control-allow-origin'),null);
 }
 assert.equal((await fetch(`${url}/api/world`,{method:'OPTIONS'})).status,405);
 assert.equal(await fs.readFile(path.join(root,'public/worlds/default.json'),'utf8'),previous);
});

test('concurrent saves publish whole documents only, with complete image assets',async t=>{
 const {root,url}=await fixture(t);
 const responses=await Promise.all(Array.from({length:8},(_,i)=>{const value=document();value.spawn.x=i;value.images[0].name=`Revision ${i}`;return put(url,value);}));
 for(const response of responses)assert.equal(response.status,200);
 const saved=await (await fetch(`${url}/api/world`)).json();
 assert.equal(saved.images[0].name,`Revision ${saved.spawn.x}`);
 assert.deepEqual(await fs.readFile(path.join(root,'public',saved.images[0].src)),png);
 assert.deepEqual(await fs.readdir(path.join(root,'public/worlds/images')),[`${hash}.png`]);
 assert.deepEqual((await fs.readdir(path.join(root,'public/worlds'))).sort(),['default.json','images']);
});

test('oversized announced requests are rejected before allocating their bodies',async t=>{
 const {url}=await fixture(t);
 const status=await new Promise((resolve,reject)=>{
  const request=http.request(`${url}/api/world`,{method:'PUT',headers:{'Content-Type':'application/json','Content-Length':150*1024*1024+1,Origin:url,Connection:'close'}},response=>{response.resume();response.on('end',()=>resolve(response.statusCode));});
  request.on('error',reject);request.end('{}');
 });
 assert.equal(status,413);
});

test('the plugin registers storage before both development and preview serving',()=>{
 for(const hook of ['configureServer','configurePreviewServer']){
  let middleware;
  worldStoragePlugin({root:os.tmpdir()})[hook]({config:{root:'/unused'},middlewares:{use:fn=>{middleware=fn;}}});
  assert.equal(typeof middleware,'function');
 }
});

test('binary media uploads deduplicate, support video byte ranges, and survive world reload',async t=>{
 const {root,url,start}=await fixture(t);
 const mp4=Buffer.concat([Buffer.from('000000186674797069736f6d0000000069736f6d6d703432','hex'),Buffer.alloc(200,42)]);
 const upload=async(body,type)=>{const response=await fetch(`${url}/api/world/assets`,{method:'POST',headers:{Origin:url,'Content-Type':type},body});assert.equal(response.status,200);return response.json();};
 const first=await upload(mp4,'video/mp4'),second=await upload(mp4,'video/mp4'),poster=await upload(png,'image/png');
 assert.equal(first.src,second.src);assert.equal((await fs.readdir(path.join(root,'public/worlds/media'))).length,1);
 const range=await fetch(`${url}${first.src}`,{headers:{Range:'bytes=5-19'}});assert.equal(range.status,206);assert.deepEqual(Buffer.from(await range.arrayBuffer()),mp4.subarray(5,20));
 const suffix=await fetch(`${url}${first.src}`,{headers:{Range:'bytes=-8'}});assert.equal(suffix.status,206);assert.equal((await suffix.arrayBuffer()).byteLength,8);
 assert.equal((await fetch(`${url}${first.src}`,{headers:{Range:'bytes=900-'}})).status,416);
 const doc=document();doc.images[0].states=[{id:'default',name:'Still',media:{type:'image',src:poster.src},trigger:{type:'default'}},{id:'near',name:'Clip',media:{type:'video',src:first.src,poster:poster.src,fps:6,loop:true},trigger:{type:'proximity',radius:4}}];
 const saved=await (await put(url,doc)).json(),restarted=await start();assert.deepEqual(await (await fetch(`${restarted}/api/world`)).json(),saved);
 const rejected=await fetch(`${url}/api/world/assets`,{method:'POST',headers:{Origin:'https://example.com','Content-Type':'video/mp4'},body:mp4});assert.equal(rejected.status,403);
});
