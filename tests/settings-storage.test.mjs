import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {validateSettings} from '../src/settings-document.js';
import {createSettingsStorageMiddleware,settingsStoragePlugin} from '../scripts/settings-storage.mjs';

const defaults=JSON.parse(await fs.readFile(new URL('../src/default-settings.json',import.meta.url),'utf8'));
const copy=()=>structuredClone(defaults);
async function serverFixture(t,{plugin=false}={}) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'collage-settings-'));
  let middleware;
  const invalidated=[],lookups=[],reloads=[];
  if(plugin) {
    settingsStoragePlugin().configureServer({config:{root},middlewares:{use:value=>{middleware=value;}},
      moduleGraph:{getModulesByFile:file=>{lookups.push(file);return new Set([{id:'defaults-module'}]);},
        invalidateModule:module=>invalidated.push(module)},ws:{send:message=>reloads.push(message)}});
  } else middleware=createSettingsStorageMiddleware({root});
  const server=http.createServer((req,res)=>middleware(req,res,()=>{res.statusCode=404;res.end('Not found');}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{
    await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
    await fs.rm(root,{recursive:true,force:true});
  });
  const base=`http://127.0.0.1:${server.address().port}`;
  return {root,base,file:path.join(root,'src/default-settings.json'),invalidated,lookups,reloads,
    put:(value,headers={})=>fetch(`${base}/api/settings`,{method:'PUT',headers:{'content-type':'application/json',origin:base,...headers},body:JSON.stringify(value)})};
}

test('settings validation preserves a complete independent document and rejects invalid values',()=>{
  const document=validateSettings(defaults);
  assert.deepEqual(document,defaults);
  document.grade.shadows[0]=.5;
  assert.equal(defaults.grade.shadows[0],0,'validated arrays must not alias the code defaults');
  const valid=copy();valid.photo.grain=1.5;valid.photo.softness=1.5;valid.capture.minFps=0;valid.capture.maxFps=24;
  assert.deepEqual(validateSettings(valid),valid,'real slider extremes must remain supported');
  for(const change of [
    doc=>{doc.photo.grain=1.51;},doc=>{doc.photo.shutter=.91;},doc=>{doc.photo.margin=-1;},
    doc=>{doc.grade.midtones=[0,1];},doc=>{doc.grade.highlights=[0,0,Infinity];},
    doc=>{doc.capture.fps=12;},doc=>{doc.capture.minFps=7;doc.capture.maxFps=6;},
    doc=>{doc.motion.tempo='1';},doc=>{doc.motion.automatic=1;},
    doc=>{doc.grade.exposure=NaN;},doc=>{doc.photo.code='unsupported';},doc=>{delete doc.motion;},
  ]) {
    const input=copy();change(input);assert.throws(()=>validateSettings(input));
  }
});

test('GET returns defaults and PUT atomically saves source-code defaults that survive a fresh server',async t=>{
  const {root,base,file,put}=await serverFixture(t);
  const initial=await fetch(`${base}/api/settings`);
  assert.equal(initial.status,200);assert.deepEqual(await initial.json(),defaults);
  const changed=copy();changed.capture.adaptive=true;changed.photo.margin=0;
  changed.grade.shadows=[-.2,.1,.3];changed.motion.gaze=.23;
  const response=await put(changed);
  assert.equal(response.status,200);assert.deepEqual(await response.json(),changed);
  assert.deepEqual(JSON.parse(await fs.readFile(file,'utf8')),changed,'settings must exist in the source JSON rather than only in memory');
  assert.deepEqual(await (await fetch(`${base}/api/settings`)).json(),changed);
  assert.deepEqual(await fs.readdir(path.join(root,'src')),['default-settings.json'],'atomic save must clean its temporary file');
  // A new middleware reads the same durable file without any cached state.
  const middleware=createSettingsStorageMiddleware({root});
  const again=http.createServer((req,res)=>middleware(req,res,()=>res.end()));
  await new Promise(resolve=>again.listen(0,'127.0.0.1',resolve));
  try {
    assert.deepEqual(await (await fetch(`http://127.0.0.1:${again.address().port}/api/settings`)).json(),changed);
  } finally {await new Promise(resolve=>{again.close(resolve);again.closeAllConnections();});}
});

test('invalid settings, malformed uploads, and cross-origin saves leave the saved defaults intact',async t=>{
  const {base,file,put}=await serverFixture(t);
  await put(copy());
  const saved=await fs.readFile(file,'utf8');
  const invalid=copy();invalid.photo.margin=101;
  const rejected=await put(invalid);
  assert.equal(rejected.status,400);assert.match((await rejected.json()).error,/photo.margin/);
  const originRejected=await put(copy(),{origin:'https://unrelated.example'});
  assert.equal(originRejected.status,403);
  assert.equal((await put(copy(),{'sec-fetch-site':'cross-site'})).status,403);
  const remoteHostStatus=await new Promise((resolve,reject)=>{
    const request=http.get(`${base}/api/settings`,{headers:{host:'external.example'}},response=>{
      response.resume();response.on('end',()=>resolve(response.statusCode));
    });
    request.on('error',reject);
  });
  assert.equal(remoteHostStatus,403);
  assert.equal((await put(copy(),{'content-type':'text/plain'})).status,415);
  assert.equal((await fetch(`${base}/api/settings`,{method:'PUT',headers:{'content-type':'application/json'},body:'{not json'})).status,400);
  assert.equal((await put({padding:'x'.repeat(33*1024)})).status,413);
  assert.equal((await fetch(`${base}/api/settings`,{method:'DELETE'})).status,405);
  assert.equal(await fs.readFile(file,'utf8'),saved,'a rejected upload must never damage or replace valid defaults');
});

test('concurrent saves publish complete JSON documents and the plugin attaches to dev and preview',async t=>{
  const {root,file,put,invalidated,lookups,reloads}=await serverFixture(t,{plugin:true});
  const variants=[.1,.3,.6,.9].map(grain=>{const value=copy();value.photo.grain=grain;return value;});
  const results=await Promise.all(variants.map(async value=>{
    const response=await put(value);assert.equal(response.status,200);return response.json();
  }));
  const saved=JSON.parse(await fs.readFile(file,'utf8'));
  assert.ok(results.some(value=>JSON.stringify(value)===JSON.stringify(saved)));
  assert.deepEqual(await fs.readdir(path.join(root,'src')),['default-settings.json']);
  assert.equal(invalidated.length,variants.length,'successful saves must invalidate the imported defaults module');
  assert.ok(lookups.every(lookup=>lookup===file));
  assert.equal(reloads.length,0,'saving defaults must not broadcast a reload that would discard unsaved editor state');
  const installed=[];
  const server={config:{root},middlewares:{use:middleware=>installed.push(middleware)}};
  const plugin=settingsStoragePlugin();plugin.configureServer(server);plugin.configurePreviewServer(server);
  assert.equal(installed.length,2);assert.ok(installed.every(middleware=>typeof middleware==='function'));
});

test('legacy paper defaults migrate into independently saved base, spatial and temporal controls',async t=>{
  const legacy=copy();legacy.version=1;
  for(const key of ['marginTemporal','detailTemporal','edgeTemporal','edgeWidth','edgeResolution','edgeMotion'])delete legacy.photo[key];
  legacy.photo.cutVariation=.43;
  const migrated=validateSettings(legacy);
  assert.equal(migrated.version,2);
  assert.equal(migrated.photo.edgeWidth,2.2);
  for(const key of ['marginTemporal','detailTemporal','edgeTemporal'])assert.equal(migrated.photo[key],.43);
  assert.equal(migrated.photo.margin,legacy.photo.margin);
  assert.equal(migrated.photo.detail,legacy.photo.detail);
  assert.equal(migrated.photo.marginVariation,legacy.photo.marginVariation);
  assert.ok(!('cutVariation' in migrated.photo));
  assert.equal(legacy.photo.cutVariation,.43,'migration must not mutate the original');
  const {put,file}=await serverFixture(t);
  migrated.photo.marginTemporal=0;migrated.photo.detailTemporal=.27;migrated.photo.edgeTemporal=.88;migrated.photo.edgeWidth=6.4;migrated.photo.edgeResolution=768;
  const response=await put(migrated);assert.equal(response.status,200);
  assert.deepEqual(JSON.parse(await fs.readFile(file,'utf8')),migrated);
  for(const [key,value] of [['marginTemporal',-1],['detailTemporal',2],['edgeTemporal',NaN],['edgeWidth',21],['edgeResolution',500]]){
    const invalid=structuredClone(migrated);invalid.photo[key]=value;assert.throws(()=>validateSettings(invalid));
  }
});
