import {createItemPicker,showEditorMenu,closeEditorPopover} from './editor-popover.js';
import {unifyAnimationNodes,animationNode,renameAnimation,deleteAnimation,uniqueAnimationName} from './animation-authoring.js';
import {IDENTITY_POSE,sampleTransition,normalizeBehavior,pathHandle,makeBezier,insertTransitionKey} from './object-behavior.js';
import {createAnimatorEditor} from './animator-editor.js';
import {createClip,upgradeBehavior,clipProgress} from './animator.js';
import {objectStates} from './world-media-settings.js';
import './behavior-editor.css';
const copy=v=>structuredClone(v);
const option=(value,text)=>Object.assign(document.createElement('option'),{value,textContent:text});
export function createBehaviorEditor({root,panel,getLayer,getState,getDocument,changed,redraw,stopMask}){
 root.innerHTML=`<summary>State machine</summary><button id="behavior-edit" data-open="false">Edit animation <span>↗</span></button><label class="cutout-toggle">Enabled<input id="behavior-enabled" type="checkbox"></label><div id="behavior-fields"></div>`;
 panel.innerHTML=`<header class="animation-header">
 <div class="animation-heading"><span class="animation-icon">◈</span><strong>Animation</strong><span id="animation-context"></span></div>
 <div class="animation-transport"><button id="behavior-start" title="Go to start">|◀</button><button id="behavior-preview" title="Play / pause · Space">▶</button><output id="behavior-time">0.00 / 1.00 s</output><button id="behavior-end" title="Go to end">▶|</button></div>
 <div class="animation-settings"><label>Duration <span><input id="transition-duration" type="number" min="0.01" max="600" step="0.1"> s</span></label><label>Easing <select id="transition-easing"><option value="linear">Linear</option><option value="smooth">Smooth</option><option value="ease-in">Ease in</option><option value="ease-out">Ease out</option></select></label><button id="behavior-close" title="Close timeline">×</button></div>
 </header>
 <div class="animation-library"><button id="animation-clips">Timeline</button><label for="animation-select">Clip</label><select id="animation-select"></select><button id="animation-add">+ Clip</button><button id="animation-duplicate">Duplicate</button><input id="animation-name" title="Clip name" maxlength="80"><select id="animation-loop" title="Clip playback"><option value="once">Once</option><option value="loop">Loop</option><option value="pingpong">Ping-pong</option></select><button id="animation-remove">Delete clip</button><button id="animation-machine">State machine</button><span id="animation-route"></span><button id="animation-dock-close" title="Close animation editor">×</button></div>
 <p class="animation-edit-hint"><span class="animation-auto-key">● Auto key on</span> Move the playhead, then move or resize the object to record a keyframe automatically.</p>
 <div class="animation-tracks">
 <div class="animation-track-labels"><div class="animation-track-heading">PROPERTIES</div>${['position','rotation','scale','opacity'].map(c=>`<label><input type="checkbox" data-channel="${c}"><span>${c[0].toUpperCase()+c.slice(1)}</span><span class="track-symbol">◇</span></label>`).join('')}</div>
 <div class="animation-track-scroll"><div id="behavior-timeline"><div id="animation-ruler"></div><div id="animation-lanes"></div><div id="animation-playhead"><span></span></div><input id="behavior-scrub" type="range" min="0" max="1" step="0.001"></div></div>
 </div>
 <footer class="animation-footer"><div class="animation-key-actions"><label for="behavior-key">Key</label><select id="behavior-key"></select><button id="behavior-key-add" title="Add keyframe at playhead">+ Key</button><button id="behavior-key-remove" title="Remove selected keyframe">−</button></div>
 <div class="property-grid" id="behavior-key-properties"><label>Time · s<input id="key-time" type="number" min="0" step="0.05"></label><label data-property="x">Horizontal<input id="key-x" type="number" min="-1000" max="1000" step="0.1"></label><label data-property="z">Vertical<input id="key-z" type="number" min="-1000" max="1000" step="0.1"></label><label data-property="rotation">Rotation · °<input id="key-rotation" type="number" step="1"></label><label data-property="scale">Scale<input id="key-scale" type="number" min="0.01" max="100" step="0.05"></label><label data-property="opacity">Opacity<input id="key-opacity" type="number" min="0" max="1" step="0.05"></label></div>
 <div class="animation-path"><button id="behavior-path" data-active="false">Edit path</button><select id="transition-path"><option value="bezier">Bézier</option><option value="smooth">Auto curve</option><option value="linear">Straight</option></select><button id="behavior-reset-preview" title="Restore the authored layout">Reset preview</button></div></footer>`;
 const editButton=root.querySelector('#behavior-edit');
 root.parentElement.insertBefore(editButton,root.parentElement.querySelector('#object-appearance'));
 const $=s=>root.querySelector(s)||panel.querySelector(s)||(s==='#behavior-edit'?editButton:null);let preferredMode=false,lastTimelineTime=0,lastKeyTimes='',lastClipId=null,selectedKeyAtPlayhead=true;let layerId=null,transitionId=null,keyIndex=0,pathMode=false,scrub=null,playing=false,clock=0,playheadTime=0,drag=null,open=false;
 const channels=()=>panel.querySelectorAll('input[data-channel]');
 function setOpen(value){closeEditorPopover();if(!value){root.ownerDocument.querySelector('main').classList.remove('machine-editing');panel.classList.remove('machine-mode');}open=value;panel.hidden=!value;root.ownerDocument.querySelector('main').classList.toggle('animation-open',value);$('#behavior-edit').setAttribute('data-open',String(value));}
 function close(){if(!machine.active)lastTimelineTime=scrub??0;clearPreview();setOpen(false);$('#behavior-edit').focus();update();}

 const layer=()=>getLayer(),current=()=>layer()?.behavior?.clips?.find(t=>t.id===transitionId)||layer()?.behavior?.clips?.[0];
 function transaction(change){const before=copy(getDocument());change(layer());try{if(layer()?.behavior)layer().behavior=normalizeBehavior(layer().behavior,objectStates(layer()));}catch(error){Object.assign(layer(),before.images.find(i=>i.id===layer().id));throw error;}changed(before);}
 function uniqueName(base){const used=new Set(layer()?.behavior?.clips?.map(t=>t.name)||[]);if(!used.has(base))return base;let suffix=2;while(used.has(`${base} ${suffix}`))suffix++;return `${base} ${suffix}`;}
 const pickerHost=document.createElement('div');pickerHost.className='animation-picker-host';$('#animation-select').after(pickerHost);
 const animationPicker=createItemPicker({host:pickerHost,id:'animation-picker',getItems:()=>layer()?.behavior?.clips||[],getValue:()=>current()?.id,onSelect:selectAnimation,onRename:(id,name)=>transaction(object=>renameAnimation(object.behavior,id,name)),getActions:id=>[{label:'Duplicate',disabled:(layer()?.behavior?.clips.length||0)>=128,action:()=>{selectAnimation(id);$('#animation-duplicate').click();}},{label:'Delete animation',danger:true,disabled:(layer()?.behavior?.clips.length||0)<=1,action:()=>{selectAnimation(id);$('#animation-remove').click();}}],getFooter:()=>[{label:'+ New animation',disabled:(layer()?.behavior?.states.length||0)>=128,action:()=>$('#animation-add').click()}],placeholder:'Animation'});
 // One bar holds navigation, animation selection and transport.
 const library=panel.querySelector('.animation-library'),header=panel.querySelector('.animation-header');
 header.querySelector('.animation-heading').hidden=true;
 library.append(panel.querySelector('.animation-transport'),panel.querySelector('.animation-settings'));header.hidden=true;
 const more=document.createElement('button');more.id='animation-more';more.textContent='⋯';more.title='Animation actions';library.insertBefore(more,$('#animation-dock-close'));
 more.onclick=e=>showEditorMenu({anchor:e.currentTarget,items:[{label:'Rename animation',action:()=>animationPicker.rename()},{label:'Duplicate animation',action:()=>$('#animation-duplicate').click()},{label:'Delete animation',danger:true,disabled:layer()?.behavior?.clips.length<=1,action:()=>$('#animation-remove').click()},{separator:true},{label:'Easing…',action:()=>showEditorMenu({anchor:more,items:['linear','smooth','ease-in','ease-out'].map(easing=>({label:easing,action:()=>transaction(()=>{current().easing=easing;})}))})},{label:'Reset preview',action:()=>$('#behavior-reset-preview').click()},{label:'Disable animations',action:()=>{$('#behavior-enabled').checked=false;$('#behavior-enabled').dispatchEvent(new Event('change'));}}]});
 const machine=createAnimatorEditor({root:$('#behavior-fields'),panel,getLayer,transaction,redraw,editClip:id=>{selectAnimation(id);showMachine(false);},onRenameAnimation:()=>animationPicker.rename(),onAnimationSelect:id=>{if(machine.active){transitionId=id;animationPicker.update();}}});
 // Persistent window tabs stay separate from the controls of each view.
 const windowHeader=document.createElement('header');windowHeader.className='animation-window-header';
 const windowTabs=document.createElement('div');windowTabs.className='animation-window-tabs';windowTabs.append($('#animation-clips'),$('#animation-machine'));
 windowHeader.append(windowTabs,$('#animation-dock-close'));panel.prepend(windowHeader);
 panel.querySelector('.machine-body').append(root);root.classList.add('machine-properties');root.open=true;
 root.querySelector('summary').textContent='Properties';
 const addAnimation=document.createElement('button');addAnimation.id='animation-new';addAnimation.textContent='+ Animation';addAnimation.title='Create an animation';pickerHost.after(addAnimation);addAnimation.onclick=()=>{$('#animation-add').click();animationPicker.rename();};
 const betweenPose=document.createElement('span');betweenPose.id='animation-between-pose';betweenPose.textContent='At playhead';betweenPose.hidden=true;$('#behavior-key').after(betweenPose);
 const autoKey=document.createElement('span');autoKey.className='animation-recording';autoKey.textContent='● Auto key';autoKey.title='Moving or changing the object records a key at the playhead';windowHeader.insertBefore(autoKey,$('#animation-dock-close'));
 const emptyTimeline=document.createElement('div');emptyTimeline.className='animation-empty';emptyTimeline.innerHTML='<strong>Create your first pose</strong><span>Set the playhead, then move the object on the stage.</span><button id="animation-set-end">Set end pose →</button>';panel.querySelector('.animation-track-scroll').append(emptyTimeline);$('#animation-set-end').onclick=()=>$('#behavior-end').click();
 const clipElements=()=>[panel.querySelector('.animation-edit-hint'),panel.querySelector('.animation-tracks'),panel.querySelector('.animation-footer'),panel.querySelector('.animation-transport'),panel.querySelector('.animation-settings label'),panel.querySelectorAll('.animation-settings label')[1]];
 function showMachine(value){if(!machine.active)lastTimelineTime=scrub??lastTimelineTime;preferredMode=value;panel.classList.toggle('machine-mode',value);root.ownerDocument.querySelector('main').classList.toggle('machine-editing',value);playing=false;pathMode=false;scrub=value?null:lastTimelineTime;if(value&&current())machine.selectAnimation(current().id);machine.show(value);for(const el of clipElements())el.hidden=value;$('#animation-clips').dataset.active=String(!value);$('#animation-machine').dataset.active=String(value);update();redraw();}
 machine.setOpenHandler(()=>{if(!open)$('#behavior-edit').click();showMachine(true);});
 function selectAnimation(id){const inMachine=machine.active;lastTimelineTime=0;transitionId=id;keyIndex=0;clearPreview();if(open)scrub=0;showMachine(inMachine);update();redraw();}
 function updateMachine(states,behavior,clip){
  machine.update();animationPicker.update();$('#animation-select').replaceChildren(...behavior.clips.map(c=>option(c.id,c.name)));$('#animation-select').value=clip?.id||'';
  $('#animation-new').disabled=behavior.clips.length>=128;$('#animation-add').disabled=behavior.clips.length>=128;$('#animation-duplicate').disabled=!clip||behavior.clips.length>=128;$('#animation-remove').disabled=!clip||behavior.clips.length<=1;
  $('#animation-name').disabled=!clip;$('#animation-loop').disabled=!clip;$('#animation-name').value=clip?.name||'';$('#animation-loop').value=clip?.loop||'once';
  $('#animation-route').textContent=clip?`${behavior.states.filter(s=>s.clip===clip.id).length} states use this clip`:'';
 }
 function clearPreview(){panel.classList.remove('machine-mode');root.ownerDocument.querySelector('main').classList.remove('machine-editing');machine.stop();for(const el of clipElements())el.hidden=false;$('#animation-clips').dataset.active='true';$('#animation-machine').dataset.active='false';playing=false;scrub=null;pathMode=false;redraw();}
 function update(){
  const object=layer();root.hidden=!object;if(!object){machine.stop();playing=false;scrub=null;pathMode=false;layerId=null;setOpen(false);return;}
  if(layerId!==object.id){machine.stop();setOpen(false);preferredMode=false;lastTimelineTime=0;layerId=object.id;transitionId=null;keyIndex=0;playing=false;scrub=null;pathMode=false;}
  const states=objectStates(object),b=object.behavior,t=current();$('#behavior-enabled').checked=!!b?.enabled;$('#behavior-fields').hidden=!b?.enabled;
  if(!b?.enabled){machine.stop();setOpen(false);pathMode=false;scrub=null;playing=false;return;}
  if(b.version!==2){$('#behavior-fields').hidden=true;return;}
  updateMachine(states,b,t);
  if(!t){for(const el of clipElements())el.hidden=true;return;}
  const keyTimes=t.keys.map(k=>k.t).join(',');if(lastClipId===t.id&&lastKeyTimes!==keyTimes&&selectedKeyAtPlayhead&&scrub!==null)scrub=t.keys[Math.min(keyIndex,t.keys.length-1)].t;lastClipId=t.id;lastKeyTimes=keyTimes;transitionId=t.id;keyIndex=Math.min(keyIndex,t.keys.length-1);
  for(const key of ['duration','easing','path'])$('#transition-'+key).value=t[key]??'';
  for(const input of channels())input.checked=t.channels.includes(input.dataset.channel);
  $('#behavior-path').disabled=!t.channels.includes('position');$('#transition-path').disabled=!t.channels.includes('position');$('#behavior-path').setAttribute('data-active',String(pathMode));$('#behavior-path').textContent=pathMode?'Done editing path':'Edit path';
  panel.querySelector('.animation-edit-hint').innerHTML=pathMode?'<span class="animation-auto-key">Path editing</span> Drag points or Bézier handles. Drag the curve to move the whole path. Click empty stage to add a point.':'<span class="animation-auto-key">● Auto key on</span> Move the playhead, then move or resize the object to record a keyframe automatically.';
  $('#behavior-key').replaceChildren(...t.keys.map((k,i)=>option(String(i),`${i+1} · ${(k.t*t.duration).toFixed(2)} s`)));$('#behavior-key').value=String(keyIndex);$('#behavior-key-remove').disabled=keyIndex===0||keyIndex===t.keys.length-1;$('#behavior-key-add').disabled=t.keys.length>=64;
  const key=t.keys[keyIndex];$('#key-time').value=+(key.t*t.duration).toFixed(3);$('#key-time').disabled=keyIndex===0||keyIndex===t.keys.length-1||!t.duration;
  for(const prop of ['x','z','rotation','scale','opacity']){$('#key-'+prop).value=prop==='rotation'?+(key[prop]*180/Math.PI).toFixed(2):+key[prop].toFixed(3);panel.querySelector(`[data-property="${prop}"]`).hidden=!t.channels.includes(['x','z'].includes(prop)?'position':prop);}
  $('#animation-context').textContent=`${object.name||'Photograph'} / ${t.name}`;
  $('#animation-ruler').replaceChildren(...Array.from({length:11},(_,i)=>{const tick=document.createElement('span');tick.style.left=`${i*10}%`;tick.textContent=`${+(t.duration*i/10).toFixed(2)}${i===10?' s':''}`;return tick;}));
  $('#animation-lanes').replaceChildren(...['position','rotation','scale','opacity'].map(channel=>{
   const lane=document.createElement('div');lane.className='animation-lane';lane.dataset.channel=channel;lane.classList.toggle('is-disabled',!t.channels.includes(channel));
   if(t.channels.includes(channel))lane.append(...t.keys.map((key,index)=>{const button=document.createElement('button');button.className='timeline-key';button.dataset.key=index;button.style.left=`${key.t*100}%`;button.setAttribute('data-active',String(index===keyIndex));button.title=`Key ${index+1} · ${(key.t*t.duration).toFixed(2)} s`;button.textContent='◆';return button;}));
   else {const hint=document.createElement('span');hint.className='track-hint';hint.textContent='Enable to animate';lane.append(hint);}return lane;
  }));
  for(const input of channels())input.closest('label').classList.toggle('is-enabled',input.checked);

  updateTime();
 }
 function updateTime(){
  const t=current();if(!t)return;const time=scrub??0;$('#behavior-scrub').value=time;$('#behavior-time').textContent=`${(time*t.duration).toFixed(2)} / ${t.duration.toFixed(2)} s`;$('#animation-playhead').style.left=`${time*100}%`;$('#behavior-preview').textContent=playing?'Ⅱ':'▶';$('#behavior-preview').setAttribute('data-active',String(playing));
  const atKey=t.keys.findIndex(key=>Math.abs(key.t-time)<.0005),pose=sampleTransition(t,time);
  selectedKeyAtPlayhead=atKey>=0;if(atKey>=0)keyIndex=atKey;
  const setValue=(id,value)=>{const input=$('#'+id);if(document.activeElement!==input)input.value=value;};
  setValue('key-time',+(time*t.duration).toFixed(3));$('#key-time').disabled=atKey<=0||atKey===t.keys.length-1;
  for(const prop of ['x','z','rotation','scale','opacity'])setValue('key-'+prop,+(prop==='rotation'?pose[prop]*180/Math.PI:pose[prop]).toFixed(3));
  $('#behavior-key').value=atKey>=0?String(atKey):'';$('#behavior-key').hidden=atKey<0;betweenPose.hidden=atKey>=0;$('#behavior-key-properties').dataset.between=String(atKey<0);
  emptyTimeline.hidden=!!t.channels.length;autoKey.textContent=`● Auto key · ${(time*t.duration).toFixed(2)}s`;
 }

 $('#behavior-edit').onclick=()=>{
  if(open){panel.querySelector('.animation-window-tabs button[data-active="true"]')?.focus();return;}
  stopMask();
  if(!layer().behavior?.enabled){$('#behavior-enabled').checked=true;$('#behavior-enabled').dispatchEvent(new Event('change'));}
  if(layer().behavior.version!==2)transaction(object=>{object.behavior=upgradeBehavior(object.behavior,objectStates(object));});
  {const unified=copy(layer().behavior);if(unifyAnimationNodes(unified))transaction(object=>{object.behavior=unified;});}
  if(!current())$('#animation-add').click();
  setOpen(true);scrub=lastTimelineTime;showMachine(preferredMode);update();redraw();$(preferredMode?'#machine-play':'#behavior-preview').focus();
 };
 $('#behavior-close').onclick=close;$('#animation-dock-close').onclick=close;
 for(const [id,time] of [['behavior-start',0],['behavior-end',1]])$('#'+id).onclick=()=>{playing=false;scrub=time;keyIndex=time?current().keys.length-1:0;update();redraw();};
 panel.addEventListener('keydown',e=>{
  if(e.target.matches('input,select,textarea')||e.metaKey||e.ctrlKey||e.altKey)return;
  if(e.code==='Space'){e.preventDefault();e.stopPropagation();$(machine.active?'#machine-play':'#behavior-preview').click();}
  if(!machine.active&&current()&&(e.key==='Delete'||e.key==='Backspace')){e.preventDefault();e.stopPropagation();if(!$('#behavior-key-remove').disabled)$('#behavior-key-remove').click();}
 });
 $('#behavior-enabled').onchange=e=>{clearPreview();transaction(object=>{
  object.states??=copy(objectStates(object));
  if(!object.behavior){const clip=createClip(crypto.randomUUID(),'Animation 1'),node=animationNode(clip);object.behavior={version:2,enabled:true,initial:node.id,clips:[clip],states:[node],parameters:[],transitions:[]};}
  else if(object.behavior.version!==2)object.behavior=upgradeBehavior(object.behavior,objectStates(object));
  unifyAnimationNodes(object.behavior);object.behavior.enabled=e.target.checked;
 });};
 $('#animation-select').onchange=e=>selectAnimation(e.target.value);
 $('#animation-add').onclick=()=>{const inMachine=machine.active;clearPreview();transaction(object=>{const t=createClip(crypto.randomUUID(),uniqueAnimationName(object.behavior));object.behavior.clips.push(t);object.behavior.states.push(animationNode(t,object.behavior.states.length));transitionId=t.id;keyIndex=0;scrub=open?0:null;const initial=object.behavior.states.find(s=>s.id===object.behavior.initial);if(object.behavior.clips.length===1&&!initial.clip){initial.clip=t.id;initial.hold=false;}});showMachine(inMachine);};
 $('#animation-machine').onclick=()=>{root.open=true;showMachine(true);};$('#animation-clips').onclick=()=>showMachine(false);
 $('#animation-duplicate').onclick=()=>{const inMachine=machine.active;clearPreview();transaction(object=>{const duplicate={...copy(current()),id:crypto.randomUUID(),name:uniqueName(`${current().name} copy`)};object.behavior.clips.push(duplicate);object.behavior.states.push(animationNode(duplicate,object.behavior.states.length));transitionId=duplicate.id;keyIndex=0;scrub=open?0:null;});showMachine(inMachine);};
 $('#animation-remove').onclick=()=>{if(layer().behavior.clips.length<=1)return;const inMachine=machine.active;clearPreview();transaction(object=>{deleteAnimation(object.behavior,current().id);transitionId=null;keyIndex=0;});showMachine(inMachine);};
 $('#animation-name').onchange=e=>transaction(object=>renameAnimation(object.behavior,current().id,e.target.value.trim()||'Animation'));$('#animation-loop').onchange=e=>transaction(()=>{current().loop=e.target.value;});
 for(const prop of ['duration','easing','path'])$('#transition-'+prop).onchange=e=>{
  const input=e.target;let value=prop==='duration'?Number(input.value):input.value;
  if(prop==='duration'){if(!Number.isFinite(value)){update();return;}value=Math.max(.01,Math.min(600,value));}
  playing=false;transaction(()=>{if(prop==='path'&&value==='bezier')makeBezier(current());else current()[prop]=value;});
 };
 for(const input of channels())input.onchange=()=>transaction(()=>{const t=current(),c=input.dataset.channel;t.channels=input.checked?[...t.channels,c]:t.channels.filter(v=>v!==c);if(!input.checked&&c==='position')pathMode=false;if(t.channels.length&&!t.duration)t.duration=1;});
 $('#behavior-path').onclick=()=>{pathMode=!pathMode;playing=false;stopMask();if(pathMode&&current().path!=='bezier')transaction(()=>makeBezier(current()));else update();redraw();};
 $('#behavior-key').onchange=e=>{keyIndex=Number(e.target.value);scrub=current().keys[keyIndex].t;playing=false;update();redraw();};
 function addKey(time,position){
  const t=current();if(t.keys.length>=64)return false;time=Math.max(0,Math.min(1,time));
  const occupied=t.keys.findIndex(k=>Math.abs(k.t-time)<.001);
  if(occupied>=0){
   const gaps=t.keys.slice(0,-1).map((key,index)=>({index,start:key.t,end:t.keys[index+1].t})).filter(gap=>gap.end-gap.start>=.002);
   const gap=gaps.find(g=>g.index===occupied)||gaps.find(g=>g.index===occupied-1)||gaps.sort((a,b)=>(b.end-b.start)-(a.end-a.start))[0];
   if(!gap)return false;time=(gap.start+gap.end)/2;
  }
  const key={t:time,...sampleTransition(t,time),...position};insertTransitionKey(t,key);keyIndex=t.keys.indexOf(key);scrub=time;return true;
 }
 const editing=()=>open&&!machine.active&&!pathMode&&!!current();
 function beginTransform(){
  playing=false;const t=current(),time=scrub??0;
  const existing=t.keys.findIndex(k=>Math.abs(k.t-time)<.0005);
  if(existing>=0)keyIndex=existing;
  else if(!addKey(time))return false;
  scrub=t.keys[keyIndex].t;return true;
 }
 function setTransform(values){
  const t=current(),key=t.keys[keyIndex],object=layer();
  for(const [field,value] of Object.entries(values)){
   const channel=['x','z'].includes(field)?'position':field==='width'?'scale':field;
   if(!t.channels.includes(channel))t.channels.push(channel);
   const prop=field==='width'?'scale':field;
   key[prop]=field==='width'?Math.max(.01,Math.min(100,value/object.width)):field==='rotation'?Math.max(-10000,Math.min(10000,value-(object.rotation||0))):Math.max(-1000,Math.min(1000,value-object[field]));
  }
  if(!t.duration)t.duration=1;
 }
 $('#behavior-key-add').onclick=()=>{playing=false;transaction(()=>{const t=current(),time=scrub??(t.keys[keyIndex].t+(t.keys[keyIndex+1]?.t??1))/2;addKey(time);});};
 $('#behavior-key-remove').onclick=()=>transaction(()=>{current().keys.splice(keyIndex,1);keyIndex=Math.max(0,keyIndex-1);scrub=current().keys[keyIndex].t;playing=false;});
 for(const prop of ['time','x','z','rotation','scale','opacity'])$('#key-'+prop).onchange=e=>{let v=Number(e.target.value);if(!Number.isFinite(v)){update();return;}transaction(()=>{const t=current();if(prop!=='time'&&!beginTransform())return;const key=t.keys[keyIndex];if(prop!=='time'){const channel=['x','z'].includes(prop)?'position':prop;if(!t.channels.includes(channel))t.channels.push(channel);}playing=false;scrub=key.t;if(prop==='time'){const low=t.keys[keyIndex-1].t+.001,high=t.keys[keyIndex+1].t-.001;key.t=Math.max(low,Math.min(high,v/t.duration));scrub=key.t;}else key[prop]=prop==='rotation'?Math.max(-10000,Math.min(10000,v*Math.PI/180)):prop==='scale'?Math.max(.01,Math.min(100,v)):prop==='opacity'?Math.max(0,Math.min(1,v)):Math.max(-1000,Math.min(1000,v));});};
 $('#behavior-scrub').oninput=e=>{scrub=Number(e.target.value);playing=false;updateTime();redraw();};
 $('#behavior-preview').onclick=()=>{playing=!playing;if(playing){scrub=scrub===null||scrub>=1?0:scrub;clock=performance.now();playheadTime=scrub*current().duration;}updateTime();redraw();};
 $('#behavior-reset-preview').onclick=()=>{clearPreview();update();};
 let timeDrag=null;
 const timeline=$('#behavior-timeline');timeline.tabIndex=-1;
 timeline.oncontextmenu=e=>{e.preventDefault();const hit=e.target.closest('[data-key]');if(hit){keyIndex=Number(hit.dataset.key);scrub=current().keys[keyIndex].t;playing=false;update();redraw();}showEditorMenu({x:e.clientX,y:e.clientY,items:[{label:'Add keyframe here',disabled:current().keys.length>=64,action:()=>{scrub=timeAt(e);$('#behavior-key-add').click();}},{label:'Delete keyframe',danger:true,disabled:!hit||keyIndex===0||keyIndex===current().keys.length-1,action:()=>$('#behavior-key-remove').click()},{separator:true},{label:'Reset preview',action:()=>$('#behavior-reset-preview').click()},{label:'Disable animations',action:()=>{$('#behavior-enabled').checked=false;$('#behavior-enabled').dispatchEvent(new Event('change'));}}]});};
 const timeAt=e=>{const rect=timeline.getBoundingClientRect();return Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width));};
 timeline.onpointerdown=e=>{
  if(e.button!==0||e.target.id==='behavior-scrub')return;
  const hit=e.target.closest('[data-key]');playing=false;
  if(hit){keyIndex=Number(hit.dataset.key);scrub=current().keys[keyIndex].t;timeDrag={before:copy(getDocument()),key:keyIndex>0&&keyIndex<current().keys.length-1};}
  else {scrub=timeAt(e);timeDrag={key:false};}
  timeline.focus({preventScroll:true});timeline.setPointerCapture(e.pointerId);e.preventDefault();updateTime();redraw();
  for(const button of timeline.querySelectorAll('[data-key]'))button.setAttribute('data-active',String(Number(button.dataset.key)===keyIndex));
 };
 timeline.onpointermove=e=>{
  if(!timeDrag)return;
  if(timeDrag.before&&!timeDrag.key)return;
  if(timeDrag.key){const t=current(),key=t.keys[keyIndex];key.t=Math.max(t.keys[keyIndex-1].t+.001,Math.min(t.keys[keyIndex+1].t-.001,timeAt(e)));scrub=key.t;for(const button of timeline.querySelectorAll(`[data-key="${keyIndex}"]`))button.style.left=`${key.t*100}%`;}
  else scrub=timeAt(e);
  updateTime();redraw();
 };
 timeline.onpointerup=()=>{if(!timeDrag)return;const before=timeDrag.before;timeDrag=null;if(before)changed(before);else update();};
 timeline.onpointercancel=()=>{if(timeDrag){if(timeDrag.before)Object.assign(layer(),timeDrag.before.images.find(i=>i.id===layerId));timeDrag=null;update();redraw();}};
 timeline.addEventListener('click',e=>{if(e.detail!==0)return;const hit=e.target.closest('[data-key]');if(!hit)return;keyIndex=Number(hit.dataset.key);scrub=current().keys[keyIndex].t;playing=false;update();redraw();});
 return {update,beginTransform,setTransform,get editing(){return editing();},
  pause(){machine.pause();playing=false;updateTime();},
  editTransform(values){if(!editing())return false;transaction(()=>{if(beginTransform())setTransform(values);});return true;},
  pose(object){if(object.id===layerId&&machine.active)return machine.pose();return object.id===layerId&&object.behavior?.enabled&&scrub!==null&&current()?sampleTransition(current(),scrub):null;},
  get pathMode(){return pathMode;},get busy(){return !!drag||!!timeDrag||machine.busy;},get playing(){return playing||machine.playing;},
  preview(object){if(object.id===layerId&&machine.active)return machine.preview();if(object.id!==layerId||!object.behavior?.enabled||scrub===null||!current())return null;const t=current();if(playing){const now=performance.now();playheadTime+=(now-clock)/1000;scrub=clipProgress(playheadTime,t);clock=now;if(t.loop==='once'&&playheadTime>=t.duration)playing=false;updateTime();}return {pose:sampleTransition(t,scrub),stateId:object.behavior.states.find(s=>s.clip===t.id)?.mediaState||getState()?.id||objectStates(object)[0].id,time:scrub*t.duration};},
  draw(ctx,project){
   if(!open||machine.active||!current()?.channels.includes('position')||!layer())return;
   const t=current(),object=layer(),at=p=>project({x:object.x+p.x,z:object.z+p.z});
   ctx.save();ctx.strokeStyle='#a25835';ctx.lineWidth=1.7;ctx.setLineDash(pathMode?[]:[5,3]);ctx.beginPath();
   const first=at(t.keys[0]);ctx.moveTo(first.x,first.y);
   for(let i=1;i<t.keys.length;i++){const a=t.keys[i-1],b=t.keys[i],out=pathHandle(t,i-1,'out'),incoming=pathHandle(t,i,'in'),c1=at({x:a.x+out.x,z:a.z+out.z}),c2=at({x:b.x+incoming.x,z:b.z+incoming.z}),end=at(b);ctx.bezierCurveTo(c1.x,c1.y,c2.x,c2.y,end.x,end.y);}
   ctx.stroke();ctx.setLineDash([]);
   if(pathMode&&t.path==='bezier'){
    const key=t.keys[keyIndex],anchor=at(key);
    for(const side of ['in','out']){
     if(side==='in'&&keyIndex===0||side==='out'&&keyIndex===t.keys.length-1)continue;
     const handle=pathHandle(t,keyIndex,side),point=at({x:key.x+handle.x,z:key.z+handle.z});
     ctx.strokeStyle='#b48c6b';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(anchor.x,anchor.y);ctx.lineTo(point.x,point.y);ctx.stroke();
     ctx.beginPath();ctx.arc(point.x,point.y,5,0,Math.PI*2);ctx.fillStyle='#fff9ee';ctx.fill();ctx.strokeStyle='#a25835';ctx.stroke();
    }
   }
   t.keys.forEach((key,index)=>{const point=at(key);ctx.strokeStyle='#a25835';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(point.x,point.y,pathMode?6:3,0,Math.PI*2);ctx.fillStyle=index===keyIndex?'#a25835':'#fff9ee';ctx.fill();ctx.stroke();if(pathMode){ctx.fillStyle='#68492d';ctx.font='11px sans-serif';ctx.fillText(`${index+1} · ${(key.t*t.duration).toFixed(1)}s`,point.x+10,point.y-10);}});
   ctx.restore();
  },
  pointerDown(point,project){
   if(!pathMode||!current()||!layer())return false;stopMask();
   const object=layer(),t=current(),at=p=>project({x:object.x+p.x,z:object.z+p.z}),near=p=>Math.hypot(p.x-point.x,p.y-point.y)<10;
   let kind='new',index=-1,side=null;
   if(t.path==='bezier')for(const candidate of ['in','out']){
    if(candidate==='in'&&keyIndex===0||candidate==='out'&&keyIndex===t.keys.length-1)continue;
    const key=t.keys[keyIndex],handle=pathHandle(t,keyIndex,candidate);
    if(near(at({x:key.x+handle.x,z:key.z+handle.z}))){kind='handle';index=keyIndex;side=candidate;break;}
   }
   if(kind==='new'){
    // Prefer the selected point where multiple keys occupy the same position.
    index=near(at(t.keys[keyIndex]))?keyIndex:t.keys.findIndex(key=>near(at(key)));
    if(index>=0)kind='anchor';
   }
   if(kind==='new'){
    for(let i=0;i<t.keys.length-1&&kind==='new';i++){
     let previous=at(t.keys[i]);
     for(let step=1;step<=32;step++){
      const time=t.keys[i].t+(t.keys[i+1].t-t.keys[i].t)*step/32,next=at(sampleTransition(t,time)),dx=next.x-previous.x,dy=next.y-previous.y;
      const u=Math.max(0,Math.min(1,((point.x-previous.x)*dx+(point.y-previous.y)*dy)/(dx*dx+dy*dy||1)));
      if(Math.hypot(point.x-previous.x-u*dx,point.y-previous.y-u*dy)<7){kind='path';break;}previous=next;
     }
    }
   }
   drag={before:copy(getDocument()),kind,index,side,point};if(index>=0){keyIndex=index;if(kind==='anchor')scrub=t.keys[index].t;}playing=false;update();redraw();return true;
  },
  pointerMove(point,toWorld){
   if(!drag)return false;if(Math.hypot(point.x-drag.point.x,point.y-drag.point.y)<3&&!drag.moved)return true;drag.moved=true;
   const t=current(),p=toWorld(point);
   if(drag.kind==='anchor'){const key=t.keys[drag.index];key.x=Math.max(-1000,Math.min(1000,p.x-layer().x));key.z=Math.max(-1000,Math.min(1000,p.z-layer().z));}
   else if(drag.kind==='handle'){const key=t.keys[drag.index];key[drag.side]={x:Math.max(-2000,Math.min(2000,p.x-layer().x-key.x)),z:Math.max(-2000,Math.min(2000,p.z-layer().z-key.z))};}
   else if(drag.kind==='path'){
    const origin=toWorld(drag.point),keys=drag.before.images.find(i=>i.id===layerId).behavior.clips.find(t=>t.id===transitionId).keys;
    const dx=Math.max(-1000-Math.min(...keys.map(k=>k.x)),Math.min(1000-Math.max(...keys.map(k=>k.x)),p.x-origin.x)),dz=Math.max(-1000-Math.min(...keys.map(k=>k.z)),Math.min(1000-Math.max(...keys.map(k=>k.z)),p.z-origin.z));
    t.keys.forEach((key,index)=>{key.x=keys[index].x+dx;key.z=keys[index].z+dz;});
   }
   redraw();return true;
  },
  pointerUp(point,toWorld){
   if(!drag)return false;const before=drag.before;
   if(drag.kind==='new'&&!drag.moved){const p=toWorld(point),t=current(),time=(t.keys[keyIndex].t+(t.keys[keyIndex+1]?.t??1))/2;addKey(time,{x:p.x-layer().x,z:p.z-layer().z});}
   drag=null;changed(before);return true;
  },
  cancel(){if(timeDrag){if(timeDrag.before)Object.assign(layer(),timeDrag.before.images.find(i=>i.id===layerId));timeDrag=null;}if(drag){Object.assign(layer(),drag.before.images.find(i=>i.id===layerId));drag=null;}clearPreview();update();},
 };
}
