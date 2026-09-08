const channel='collage-workspace';
export const embedded=window.parent!==window;
document.body.classList.toggle('is-embedded',embedded);
let hostVisible=!window.frameElement?.closest('[hidden]');
const visibilityListeners=new Set(),commandListeners=new Set();
let latestState={dirty:false,saving:false,error:false};
const send=message=>{if(embedded)window.parent.postMessage({channel,...message},location.origin);};
const visible=()=>hostVisible&&document.visibilityState!=='hidden';
function notifyVisibility(){for(const callback of visibilityListeners)callback(visible());}
export function onWorkspaceVisibility(callback){visibilityListeners.add(callback);callback(visible());return()=>visibilityListeners.delete(callback);}
export function onWorkspaceCommand(callback){commandListeners.add(callback);return()=>commandListeners.delete(callback);}
export function reportWorkspaceState(state){
  const next={dirty:!!state.dirty,saving:!!state.saving,error:!!state.error};
  if(JSON.stringify(next)!==JSON.stringify(latestState)){latestState=next;send({type:'state',state:next});}
}
export function navigateWorkspace(workspace,params={}){
  if(!['stage','world','motions'].includes(workspace))return;
  if(embedded){send({type:'navigate',workspace,params});return;}
  const url=new URL('/',location.origin);
  if(workspace!=='stage')url.searchParams.set('workspace',workspace);
  for(const key of ['motion','in','out','world'])if(params[key]!==undefined)url.searchParams.set(key,String(params[key]));
  location.href=url.href;
}
window.addEventListener('message',async event=>{
  if(!embedded||event.source!==window.parent||event.origin!==location.origin||event.data?.channel!==channel)return;
  if(event.data.type==='visibility'){hostVisible=!!event.data.visible;notifyVisibility();}
  if(event.data.type==='command'&&commandListeners.size){
    try{for(const callback of commandListeners)await callback(event.data.command);send({type:'command-accepted',id:event.data.id});}
    catch(error){send({type:'command-failed',id:event.data.id,error:error.message});}
  }
  if(event.data.type==='request-state')send({type:'state',state:latestState});
});
window.addEventListener('pagehide',()=>send({type:'unloading'}));
window.addEventListener('pageshow',event=>{if(event.persisted){send({type:'ready'});notifyVisibility();}});
document.addEventListener('visibilitychange',notifyVisibility);
window.addEventListener('keydown',event=>{
  if(event.altKey&&!event.ctrlKey&&!event.metaKey&&['1','2','3'].includes(event.key)){
    event.preventDefault();navigateWorkspace(['stage','world','motions'][Number(event.key)-1]);
  }
});
queueMicrotask(()=>send({type:'ready'}));
