import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

const shellSource=(await fs.readFile(new URL('../src/editor-shell.js',import.meta.url),'utf8')).replace(/^import '\.\/editor-shell\.css';\s*/, '');
const bridgeSource=(await fs.readFile(new URL('../src/workspace-bridge.js',import.meta.url),'utf8')).replace(/\bexport\s+/g,'');
const channel='collage-workspace',origin='http://127.0.0.1:5186';
const plain=value=>JSON.parse(JSON.stringify(value));

function events(object={}){
 const listeners=new Map();
 object.addEventListener=(type,callback)=>{if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(callback);};
 object.removeEventListener=(type,callback)=>listeners.get(type)?.delete(callback);
 object.emit=(type,event={})=>{
  event.preventDefault??=()=>{event.defaultPrevented=true;};
  object['on'+type]?.(event);for(const callback of listeners.get(type)||[])callback(event);
  return event;
 };
 return object;
}
function element(){
 const classes=new Set();
 return events({dataset:{},children:[],hidden:false,attributes:{},textContent:'',title:'',tabIndex:0,
  classList:{toggle(name,on){if(on)classes.add(name);else classes.delete(name);},contains:name=>classes.has(name)},
  setAttribute(name,value){this.attributes[name]=value;},append(child){this.children.push(child);},focus(){this.focused=true;},
 });
}
function shell(href=origin+'/'){
 const buttons=Object.fromEntries(['stage','world','motions'].map(key=>[key,Object.assign(element(),{dataset:{workspace:key}})]));
 buttons.editor=element();buttons.play=element();const panels=Object.fromEntries(['stage','world','motions'].map(key=>[key,element()])),status=element();
 const created=[],location={href,origin},window=events();
 window.history={pushState(_state,_title,url){location.href=String(url);}};
 const document={title:'',
  querySelector(selector){
   if(selector==='#workspace-status')return status;
   if(selector==='#editor-play')return buttons.play;
   if(selector.startsWith('#tab-'))return buttons[selector.slice(5)];
   if(selector.startsWith('#panel-'))return panels[selector.slice(7)];
   return buttons[selector.match(/data-workspace="([^"]+)"/)?.[1]];
  },
  querySelectorAll(){return Object.values(buttons);},
  createElement(tag){
   assert.equal(tag,'iframe');
   const frame=element();frame.loads=[];
   frame.contentWindow={messages:[],postMessage(message,targetOrigin){this.messages.push({message:plain(message),targetOrigin});}};
   Object.defineProperty(frame,'src',{get(){return this.loads.at(-1);},set(value){this.loads.push(value);}});
   created.push(frame);return frame;
  },
 };
 vm.runInNewContext(shellSource,{document,window,location,URL,console});
 const frame=key=>panels[key].children[0];
 const message=(key,data,options={})=>window.emit('message',{origin:options.origin??origin,source:options.source??frame(key)?.contentWindow,data:{channel,...data}});
 return {buttons,panels,status,created,location,window,document,frame,message};
}
function bridge({embedded=true,hidden=false}={}){
 const sent=[],tasks=[],location={href:origin+'/stage.html?embed=1',origin};
 const parent={postMessage(message,targetOrigin){sent.push({message:plain(message),targetOrigin});}};
 const window=events({frameElement:{closest(){return hidden?{}:null;}}});window.parent=embedded?parent:window;
 const document=events({body:element(),visibilityState:'visible'});
 const context={document,window,location,URL,console,queueMicrotask:callback=>tasks.push(callback)};
 vm.runInNewContext(bridgeSource+'\nglobalThis.api={embedded,onWorkspaceVisibility,onWorkspaceCommand,reportWorkspaceState,navigateWorkspace};',context);
 const message=(data,options={})=>window.emit('message',{origin:options.origin??origin,source:options.source??parent,data:{channel,...data}});
 return {api:context.api,window,document,location,parent,sent,message,flush(){while(tasks.length)tasks.shift()();}};
}

test('editor starts stopped, saves before play, and retains both views across stop/restart',()=>{
 const ui=shell();assert.ok(ui.frame('world'));assert.equal(ui.frame('stage'),undefined);
 ui.message('world',{type:'ready'});ui.buttons.play.emit('click');
 const prepare=ui.frame('world').contentWindow.messages.at(-1).message;assert.equal(prepare.command.type,'prepare-play');assert.equal(ui.frame('stage'),undefined);
 ui.message('world',{type:'command-accepted',id:prepare.id});const stage=ui.frame('stage');assert.ok(stage);
 ui.message('stage',{type:'ready'});assert.equal(stage.contentWindow.messages.at(-1).message.command.type,'restart-play');
 ui.buttons.play.emit('click');assert.equal(ui.panels.world.hidden,false);assert.equal(stage.contentWindow.messages.filter(x=>x.message.type==='command').at(-1).message.command.type,'stop-play');
 ui.buttons.play.emit('click');ui.message('world',{type:'command-accepted',id:ui.frame('world').contentWindow.messages.at(-1).message.id});assert.equal(ui.frame('stage'),stage);assert.equal(stage.loads.length,1);
});
test('failed preparation stays in authoring and dirty documents protect unload',()=>{
 const ui=shell();ui.message('world',{type:'ready'});ui.message('world',{type:'state',state:{dirty:true}});assert.equal(ui.window.emit('beforeunload').defaultPrevented,true);
 ui.buttons.play.emit('click');ui.message('world',{type:'command-failed',error:'Save failed'});assert.equal(ui.frame('stage'),undefined);assert.equal(ui.buttons.play.disabled,false);assert.equal(ui.status.textContent,'Save failed');
});
test('shell ignores other origins and unknown windows',()=>{
 const ui=shell();for(const options of [{origin:'https://example.com'},{source:{}}])ui.message('world',{type:'navigate',workspace:'stage'},options);assert.equal(ui.created.length,1);
});
test('motion library targets the same retained play view with latest pending motion',()=>{
 const ui=shell();ui.buttons.motions.emit('click');ui.message('motions',{type:'navigate',workspace:'stage',params:{motion:'older'}});ui.message('motions',{type:'navigate',workspace:'stage',params:{motion:'latest'}});ui.message('stage',{type:'ready'});
 const stage=ui.frame('stage'),msg=stage.contentWindow.messages.at(-1).message;assert.equal(msg.command.params.motion,'latest');ui.message('stage',{type:'command-accepted',id:msg.id});ui.message('stage',{type:'ready'});assert.equal(stage.contentWindow.messages.filter(x=>x.message.type==='command').length,1);
});

test('bridge combines host and document visibility, and unsubscribes listeners',()=>{
 const child=bridge({hidden:true}),observed=[];
 const unsubscribe=child.api.onWorkspaceVisibility(visible=>observed.push(visible));
 assert.deepEqual(observed,[false]);child.flush();
 assert.deepEqual(child.sent,[{targetOrigin:origin,message:{channel,type:'ready'}}]);
 child.message({type:'visibility',visible:true});
 child.document.visibilityState='hidden';child.document.emit('visibilitychange');
 child.message({type:'visibility',visible:false});child.document.visibilityState='visible';child.document.emit('visibilitychange');
 child.message({type:'visibility',visible:true});
 assert.deepEqual(observed,[false,true,false,false,false,true]);
 unsubscribe();child.message({type:'visibility',visible:false});assert.equal(observed.length,6);
 assert.equal(child.document.body.classList.contains('is-embedded'),true);
});

test('bridge validates parent source, origin and channel before delivering commands or state',()=>{
 const child=bridge(),commands=[],visibility=[];child.api.onWorkspaceCommand(command=>commands.push(plain(command)));child.api.onWorkspaceVisibility(value=>visibility.push(value));child.flush();
 for(const options of [{origin:'https://example.com'},{source:{}}])for(const type of ['command','visibility','request-state'])child.message({type,command:{type:'motion'},visible:false},options);
 child.message({channel:'unrelated',type:'command',command:{type:'motion'}});
 assert.equal(commands.length,0);assert.deepEqual(visibility,[true]);assert.equal(child.sent.length,1);
 child.message({type:'command',command:{type:'motion',params:{motion:'sample'}}});
 assert.deepEqual(commands,[{type:'motion',params:{motion:'sample'}}]);
 child.api.reportWorkspaceState({dirty:true,saving:true});child.api.reportWorkspaceState({dirty:true,saving:true});
 assert.equal(child.sent.filter(x=>x.message.type==='state').length,1,'unchanged state should not produce repeated messages');
 child.message({type:'request-state'});
 assert.deepEqual(child.sent.at(-1).message,{channel,type:'state',state:{dirty:true,saving:true,error:false}});
});

test('bridge navigation stays in the host when embedded and uses the shell when standalone',()=>{
 const child=bridge();child.api.navigateWorkspace('stage',{motion:'sample',in:2,out:8});
 assert.deepEqual(child.sent.at(-1),{targetOrigin:origin,message:{channel,type:'navigate',workspace:'stage',params:{motion:'sample',in:2,out:8}}});
 child.api.navigateWorkspace('unknown');assert.equal(child.sent.length,1);
 const standalone=bridge({embedded:false});standalone.api.navigateWorkspace('motions');
 assert.equal(standalone.location.href,origin+'/?workspace=motions');
 standalone.api.navigateWorkspace('stage',{motion:'sample',in:1,out:4});
 assert.equal(standalone.location.href,origin+'/?motion=sample&in=1&out=4');
 standalone.flush();assert.equal(standalone.sent.length,0);
});

test('bridge acknowledges a command only after delivery, and announces page unload',async()=>{
 const child=bridge();child.flush();
 child.message({type:'command',id:3,command:{type:'motion',params:{motion:'sample'}}});
 assert.equal(child.sent.filter(x=>x.message.type==='command-accepted').length,0,'an unhandled command must remain pending at the host');
 let delivered=0;
 const unsubscribe=child.api.onWorkspaceCommand(()=>{
  delivered++;assert.equal(child.sent.filter(x=>x.message.type==='command-accepted').length,0,'acknowledgement must follow delivery');
 });
 child.message({type:'command',id:3,command:{type:'motion',params:{motion:'sample'}}});
 await Promise.resolve();assert.equal(delivered,1);assert.deepEqual(child.sent.at(-1),{targetOrigin:origin,message:{channel,type:'command-accepted',id:3}});
 unsubscribe();child.message({type:'command',id:4,command:{type:'clear-motion'}});
 assert.equal(child.sent.filter(x=>x.message.type==='command-accepted').length,1);
 child.window.emit('pagehide');assert.deepEqual(child.sent.at(-1).message,{channel,type:'unloading'});
});

test('bridge waits for an asynchronous save and reports failure without acceptance',async()=>{
 const child=bridge();let complete;child.api.onWorkspaceCommand(()=>new Promise(resolve=>{complete=resolve;}));child.message({type:'command',id:7,command:{type:'prepare-play'}});assert.equal(child.sent.length,0);complete();await new Promise(resolve=>setImmediate(resolve));assert.equal(child.sent.at(-1).message.type,'command-accepted');
 const failed=bridge();failed.api.onWorkspaceCommand(async()=>{throw Error('Save failed');});failed.message({type:'command',id:8,command:{type:'prepare-play'}});await new Promise(resolve=>setImmediate(resolve));assert.equal(failed.sent.at(-1).message.type,'command-failed');
});
