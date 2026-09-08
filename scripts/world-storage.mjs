import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {defaultWorld,validateWorld} from '../src/world-document.js';

const MAX_BODY_BYTES=150*1024*1024;
const writes=new Map();
const imagePattern=/^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/;
const mimeTypes={png:'image/png',jpg:'image/jpeg',webp:'image/webp',gif:'image/gif',mp4:'video/mp4',webm:'video/webm'};

function error(status,message){return Object.assign(new Error(message),{status});}
function sendJSON(res,status,value){
 if(res.writableEnded)return;
 res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 res.end(JSON.stringify(value));
}

function checkMutationOrigin(req){
 let host;
 try{host=new URL(`http://${req.headers.host}`);}catch{throw error(403,'A local project origin is required.');}
 if(!['localhost','127.0.0.1','[::1]'].includes(host.hostname))throw error(403,'A local project origin is required.');
 if(req.headers['sec-fetch-site']==='cross-site')throw error(403,'Cross-site world saves are not allowed.');
 if(req.headers.origin){
  let origin;
  try{origin=new URL(req.headers.origin);}catch{throw error(403,'Invalid save origin.');}
  const protocol=req.socket.encrypted?'https:':'http:';
  if(origin.protocol!==protocol||origin.host!==host.host||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash){
   throw error(403,'World saves must come from this project page.');
  }
 }
}

async function readJSON(req){
 const contentType=(req.headers['content-type']||'').split(';')[0].trim().toLowerCase();
 if(contentType!=='application/json')throw error(415,'Send the world as application/json.');
 const announced=Number(req.headers['content-length']);
 if(Number.isFinite(announced)&&announced>MAX_BODY_BYTES){req.resume();throw error(413,'World upload exceeds 150 MiB.');}
 const body=await new Promise((resolve,reject)=>{
  const chunks=[];let length=0;
  const clear=()=>{req.off('data',data);req.off('end',end);req.off('error',failed);req.off('aborted',aborted);};
  const failed=cause=>{clear();reject(cause);};
  const aborted=()=>failed(error(400,'World upload was interrupted.'));
  const end=()=>{clear();resolve(Buffer.concat(chunks,length));};
  const data=chunk=>{
   length+=chunk.length;
   if(length>MAX_BODY_BYTES){clear();req.resume();reject(error(413,'World upload exceeds 150 MiB.'));return;}
   chunks.push(chunk);
  };
  req.on('data',data);req.on('end',end);req.on('error',failed);req.on('aborted',aborted);
 });
 try{return JSON.parse(body.toString('utf8'));}
 catch{throw error(400,'The world must be valid JSON.');}
}

async function atomicWrite(file,contents){
 await fs.mkdir(path.dirname(file),{recursive:true});
 const temporary=path.join(path.dirname(file),`.${path.basename(file)}.${randomUUID()}.tmp`);
 let handle;
 try{
  handle=await fs.open(temporary,'wx',0o600);await handle.writeFile(contents);await handle.sync();await handle.close();handle=null;
  await fs.rename(temporary,file);
  // Persist the directory entry as well as the file contents.
  const directory=await fs.open(path.dirname(file),'r');
  try{await directory.sync();}finally{await directory.close();}
 }finally{
  if(handle)await handle.close();
  await fs.unlink(temporary).catch(cause=>{if(cause.code!=='ENOENT')throw cause;});
 }
}

function enqueue(root,operation){
 const pending=(writes.get(root)||Promise.resolve()).catch(()=>{}).then(operation);
 writes.set(root,pending);
 return pending.finally(()=>{if(writes.get(root)===pending)writes.delete(root);});
}

async function uploadAsset(req,root){
 checkMutationOrigin(req);
 const type=(req.headers['content-type']||'').split(';')[0].toLowerCase(),extension=Object.keys(mimeTypes).find(ext=>mimeTypes[ext]===type);
 if(!extension)throw error(415,'Use PNG, JPEG, WebP, GIF, MP4 or WebM media.');
 const limit=100*1024*1024,chunks=[];let length=0;
 if(Number(req.headers['content-length'])>limit){req.resume();throw error(413,'Choose a file smaller than 100 MB.');}
 for await(const chunk of req){length+=chunk.length;if(length>limit)throw error(413,'Choose a file smaller than 100 MB.');chunks.push(chunk);}
 const bytes=Buffer.concat(chunks,length);if(!length)throw error(400,'The media file is empty.');
 if(extension==='mp4'&&bytes.toString('ascii',4,8)!=='ftyp')throw error(400,'Invalid MP4 file.');
 if(extension==='webm'&&bytes.subarray(0,4).toString('hex')!=='1a45dfa3')throw error(400,'Invalid WebM file.');
 const folder=type.startsWith('video/')?'media':'images',name=`${createHash('sha256').update(bytes).digest('hex')}.${extension}`;
 const file=path.join(root,'public/worlds',folder,name);
 await enqueue(root,async()=>{try{await fs.access(file);}catch{await atomicWrite(file,bytes);}});
 return {src:`/worlds/${folder}/${name}`};
}

function checkedWorld(value){
 try{return validateWorld(value);}
 catch(cause){throw error(400,cause.message||'Invalid world document.');}
}

async function saveWorld(root,value){
 const document=checkedWorld(value),assets=new Map();
 for(const image of document.images){
  if(!image.src.startsWith('data:'))continue;
  const match=image.src.match(imagePattern);
  if(!match)throw error(400,'Unsupported inline image.');
  const bytes=Buffer.from(match[2],'base64');
  if(!bytes.length||bytes.toString('base64')!==match[2])throw error(400,'Invalid image base64.');
  const extension=match[1]==='jpeg'?'jpg':match[1];
  const name=`${createHash('sha256').update(bytes).digest('hex')}.${extension}`;
  image.src=`/worlds/images/${name}`;assets.set(name,bytes);
 }
 const normalized=checkedWorld(document);
 // A complete document is published only after every referenced upload exists.
 for(const [name,bytes] of assets)await atomicWrite(path.join(root,'public/worlds/images',name),bytes);
 await atomicWrite(path.join(root,'public/worlds/default.json'),JSON.stringify(normalized,null,2)+'\n');
 return normalized;
}

export function createWorldStorageMiddleware({root=process.cwd()}={}){
 const projectRoot=path.resolve(root);
 return (req,res,next)=>{
  let pathname;
  try{pathname=new URL(req.url,'http://localhost').pathname;}catch{return next();}
  if(pathname!=='/api/world'&&pathname!=='/api/world/assets'&&!pathname.startsWith('/worlds/images/')&&!pathname.startsWith('/worlds/media/'))return next();
  const run=async()=>{
   if(pathname==='/api/world/assets'){if(req.method!=='POST')throw error(405,'Upload media with POST.');sendJSON(res,200,await uploadAsset(req,projectRoot));return;}
   if(pathname.startsWith('/worlds/images/')||pathname.startsWith('/worlds/media/')){
    const match=pathname.match(/^\/worlds\/(images|media)\/([a-f0-9]{64}\.(?:png|jpg|webp|gif|mp4|webm))$/);
    if(!match)throw error(404,'Image not found.');
    if(!['GET','HEAD'].includes(req.method))throw error(405,'Method not allowed.');
    const file=path.join(projectRoot,'public/worlds',match[1],match[2]);
    let stat;
    try{stat=await fs.stat(file);}catch(cause){if(cause.code==='ENOENT')throw error(404,'Image not found.');throw cause;}
    if(!stat.isFile())throw error(404,'Image not found.');
    res.setHeader('Content-Type',mimeTypes[path.extname(file).slice(1)]);res.setHeader('Content-Length',stat.size);
    res.setHeader('Cache-Control','public, max-age=31536000, immutable');res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Accept-Ranges','bytes');
    if(req.method==='HEAD'){res.end();return;}
    let start=0,end=stat.size-1;
    if(req.headers.range){
      const range=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      if(!range||(!range[1]&&!range[2])){res.setHeader('Content-Range',`bytes */${stat.size}`);res.statusCode=416;res.setHeader('Content-Length',0);res.end();return;}
      if(range[1]){start=Number(range[1]);if(range[2])end=Math.min(end,Number(range[2]));}
      else start=Math.max(0,stat.size-Number(range[2]));
      if(start>end||start>=stat.size){res.setHeader('Content-Range',`bytes */${stat.size}`);res.statusCode=416;res.setHeader('Content-Length',0);res.end();return;}
      res.statusCode=206;res.setHeader('Content-Range',`bytes ${start}-${end}/${stat.size}`);res.setHeader('Content-Length',end-start+1);
    }
    createReadStream(file,{start,end}).on('error',()=>res.destroy()).pipe(res);return;
   }
   if(req.method==='GET'){
    let document;
    try{document=validateWorld(JSON.parse(await fs.readFile(path.join(projectRoot,'public/worlds/default.json'),'utf8')));}
    catch(cause){if(cause.code!=='ENOENT')throw cause;document=defaultWorld();}
    sendJSON(res,200,document);return;
   }
   if(req.method==='PUT'){
    checkMutationOrigin(req);
    const value=checkedWorld(await readJSON(req));
    const document=await enqueue(projectRoot,()=>saveWorld(projectRoot,value));
    sendJSON(res,200,document);return;
   }
   throw error(405,'Method not allowed.');
  };
  run().catch(cause=>sendJSON(res,cause.status||500,{error:cause.status?cause.message:'Could not access project world files.'}));
 };
}

export function worldStoragePlugin({root}={}){
 return {name:'project-world-storage',
  configureServer(server){server.middlewares.use(createWorldStorageMiddleware({root:root||server.config.root}));},
  configurePreviewServer(server){server.middlewares.use(createWorldStorageMiddleware({root:root||server.config.root}));},
 };
}
