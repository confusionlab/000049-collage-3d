import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {validateSettings} from '../src/settings-document.js';

const MAX_BYTES=32*1024;
const writes=new Map();
const error=(status,message)=>Object.assign(new Error(message),{status});
function send(res,status,value) {
  if(res.writableEnded)return;
  res.statusCode=status;
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.end(JSON.stringify(value));
}
function checkOrigin(req) {
  let host;
  try{host=new URL(`http://${req.headers.host}`);}catch{throw error(403,'A local project origin is required.');}
  if(!['localhost','127.0.0.1','[::1]'].includes(host.hostname))throw error(403,'A local project origin is required.');
  if(req.headers['sec-fetch-site']==='cross-site')throw error(403,'Cross-site settings access is not allowed.');
  if(req.headers.origin) {
    let origin;
    try{origin=new URL(req.headers.origin);}catch{throw error(403,'Invalid settings origin.');}
    const protocol=req.socket.encrypted?'https:':'http:';
    if(origin.protocol!==protocol||origin.host!==host.host||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash) {
      throw error(403,'Settings must be accessed from this project page.');
    }
  }
}
function checked(value) {
  try{return validateSettings(value);}catch(cause){throw error(400,cause.message||'Invalid settings document.');}
}
async function body(req) {
  if((req.headers['content-type']||'').split(';')[0].trim().toLowerCase()!=='application/json')throw error(415,'Send settings as application/json.');
  if(Number(req.headers['content-length'])>MAX_BYTES){req.resume();throw error(413,'Settings exceed 32 KiB.');}
  const chunks=[];let length=0;
  for await(const chunk of req) {
    const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
    length+=bytes.length;
    if(length>MAX_BYTES)throw error(413,'Settings exceed 32 KiB.');
    chunks.push(bytes);
  }
  try{return JSON.parse(Buffer.concat(chunks,length).toString('utf8'));}
  catch{throw error(400,'Settings must be valid JSON.');}
}
async function atomicWrite(file,document) {
  await fs.mkdir(path.dirname(file),{recursive:true});
  const temporary=path.join(path.dirname(file),`.${path.basename(file)}.${randomUUID()}.tmp`);
  let handle;
  try {
    handle=await fs.open(temporary,'wx',0o600);
    await handle.writeFile(JSON.stringify(document,null,2)+'\n');
    await handle.sync();await handle.close();handle=null;
    await fs.rename(temporary,file);
    const directory=await fs.open(path.dirname(file),'r');
    try{await directory.sync();}finally{await directory.close();}
  } finally {
    if(handle)await handle.close();
    await fs.unlink(temporary).catch(cause=>{if(cause.code!=='ENOENT')throw cause;});
  }
}
function enqueue(file,operation) {
  const pending=(writes.get(file)||Promise.resolve()).catch(()=>{}).then(operation);
  writes.set(file,pending);
  return pending.finally(()=>{if(writes.get(file)===pending)writes.delete(file);});
}

export function createSettingsStorageMiddleware({root=process.cwd(),onSaved=()=>{}}={}) {
  const file=path.join(path.resolve(root),'src/default-settings.json');
  return (req,res,next)=>{
    let pathname;
    try{pathname=new URL(req.url,'http://localhost').pathname;}catch{return next();}
    if(pathname!=='/api/settings')return next();
    const run=async()=>{
      checkOrigin(req);
      if(req.method==='GET') {
        let contents;
        try{contents=await fs.readFile(file,'utf8');}
        catch(cause) {
          if(cause.code!=='ENOENT')throw cause;
          contents=await fs.readFile(new URL('../src/default-settings.json',import.meta.url),'utf8');
        }
        send(res,200,validateSettings(JSON.parse(contents)));return;
      }
      if(req.method==='PUT') {
        const document=checked(await body(req));
        await enqueue(file,async()=>{await atomicWrite(file,document);await onSaved(file,document);});
        send(res,200,document);return;
      }
      res.setHeader('Allow','GET, PUT');
      throw error(405,'Method not allowed.');
    };
    run().catch(cause=>send(res,cause.status||500,{error:cause.status?cause.message:'Could not access project settings.'}));
  };
}

export function settingsStoragePlugin({root}={}) {
  return {name:'project-settings-storage',
    configureServer(server){
      server.middlewares.use(createSettingsStorageMiddleware({root:root||server.config.root,onSaved:file=>{
        // The watched JSON is ignored by Vite to keep unsaved editor state in
        // place. Invalidate its import cache without broadcasting a reload.
        const modules=server.moduleGraph.getModulesByFile(file);
        if(modules)for(const module of modules)server.moduleGraph.invalidateModule(module);
      }}));
    },
    configurePreviewServer(server){server.middlewares.use(createSettingsStorageMiddleware({root:root||server.config.root}));},
  };
}
