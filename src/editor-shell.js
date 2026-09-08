import './editor-shell.css';
const channel='collage-workspace',paths={stage:'/stage.html',world:'/editor.html',motions:'/lab.html'};
const frames=new Map(),states=new Map(),ready=new Set(),pending=new Map();
let active='world',playing=false,starting=false,commandSequence=0;
const status=document.querySelector('#workspace-status'),play=document.querySelector('#editor-play');
const send=(key,message)=>frames.get(key)?.contentWindow?.postMessage({channel,...message},location.origin);
function command(key,value){const delivery={id:++commandSequence,command:value};pending.set(key,delivery);if(ready.has(key))send(key,{type:'command',...delivery});}
function updateStatus(){
 const state=states.get(active);status.textContent=state?.error?'Save failed':state?.saving?'Saving…':state?.dirty?'Unsaved changes':'';
 status.dataset.state=state?.error?'error':state?.dirty?'dirty':'';
 play.textContent=starting?'Starting…':playing?'■ Stop':'▶ Play';play.disabled=starting;play.setAttribute('aria-pressed',String(playing));
 document.querySelector('#tab-editor').setAttribute('aria-selected',String(active!=='motions'));
 document.querySelector('#tab-motions').setAttribute('aria-selected',String(active==='motions'));
}
function select(key,{history=true}={}){
 if(!paths[key])key='world';active=key;
 for(const name of Object.keys(paths)){const visible=name===key;document.querySelector('#panel-'+name).hidden=!visible;send(name,{type:'visibility',visible});}
 if(!frames.has(key)){
  const iframe=document.createElement('iframe');iframe.title=key==='stage'?'Play view':key==='world'?'World editor':'Motion library';iframe.name='workspace-'+key;
  const url=new URL(paths[key],location.origin);url.searchParams.set('embed','1');
  if(key==='stage')for(const param of ['motion','in','out','world']){const value=new URL(location.href).searchParams.get(param);if(value!==null)url.searchParams.set(param,value);}
  iframe.src=url.href;frames.set(key,iframe);document.querySelector('#panel-'+key).append(iframe);
 }
 if(history){const url=new URL(location.href);if(key==='motions')url.searchParams.set('workspace','motions');else url.searchParams.delete('workspace');if(url.href!==location.href)window.history.pushState(null,'',url);}
 document.title=(key==='motions'?'Motions':playing?'Play':'Editor')+' · Collage';updateStatus();
}
function stop(){starting=false;playing=false;send('stage',{type:'command',id:++commandSequence,command:{type:'stop-play'}});select('world');}
function start(){if(starting)return;if(playing){stop();return;}starting=true;updateStatus();if(frames.has('world'))command('world',{type:'prepare-play'});else beginPlay();}
function beginPlay(){playing=true;starting=false;select('stage');command('stage',{type:'restart-play'});updateStatus();}
play.onclick=start;
document.querySelector('#tab-editor').onclick=()=>select(playing?'stage':'world');
document.querySelector('#tab-motions').onclick=()=>{if(playing)stop();select('motions');};
window.addEventListener('message',event=>{
 if(event.origin!==location.origin||event.data?.channel!==channel)return;
 const key=[...frames].find(([,frame])=>frame.contentWindow===event.source)?.[0];if(!key)return;
 const message=event.data;
 if(message.type==='ready'){ready.add(key);send(key,{type:'visibility',visible:key===active});send(key,{type:'request-state'});if(pending.has(key))send(key,{type:'command',...pending.get(key)});}
 if(message.type==='unloading')ready.delete(key);
 if(message.type==='command-accepted'&&pending.get(key)?.id===message.id){const delivered=pending.get(key);pending.delete(key);if(delivered.command.type==='prepare-play'&&starting)beginPlay();}
 if(message.type==='command-failed'){starting=false;updateStatus();status.textContent=message.error||'Could not start playback';}
 if(message.type==='state'){states.set(key,message.state);updateStatus();}
 if(message.type==='navigate'){
  if(message.workspace==='world'){stop();return;}
  if(message.workspace==='motions'){if(playing)stop();select('motions');return;}
  if(message.workspace==='stage'){
   playing=true;select('stage');
   if(typeof message.params?.motion==='string')command('stage',{type:'motion',params:message.params});else command('stage',{type:'restart-play'});
  }
 }
});
window.addEventListener('popstate',()=>{stop();if(new URL(location.href).searchParams.get('workspace')==='motions')select('motions',{history:false});});
window.addEventListener('beforeunload',event=>{if([...states.values()].some(state=>state?.dirty||state?.saving)){event.preventDefault();event.returnValue='';}});
select(new URL(location.href).searchParams.get('workspace')==='motions'?'motions':'world',{history:false});
