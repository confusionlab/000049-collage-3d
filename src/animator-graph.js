import {transitionText} from './animation-rules.js';
// Graph gestures operate in graph coordinates. Only completed edits enter document history.
const W=176,H=70;
const svgNode=(tag,attributes={})=>{const node=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [key,value] of Object.entries(attributes))node.setAttribute(key,value);return node;};
const element=(tag,className,text)=>{const node=document.createElement(tag);node.className=className;if(text!==undefined)node.textContent=text;return node;};
export function arrangeAnimatorStates(model){
 const levels=new Map([[model.initial,0]]),queue=[model.initial];
 while(queue.length){const id=queue.shift();for(const t of model.transitions)if(t.from===id&&t.to!=='$exit'&&!levels.has(t.to)){levels.set(t.to,levels.get(id)+1);queue.push(t.to);}}
 let orphan=0;const rows=new Map();
 return model.states.map(state=>{const column=(levels.get(state.id)??orphan++)%6,row=rows.get(column)||0;rows.set(column,row+1);return {id:state.id,x:(column+6*Math.floor(row/32))*310,y:row%32*150};});
}
export function createAnimatorGraph({viewport,getModel,getSelection,onSelect,onMove,onConnect,onAdd,onDelete,onEditClip,onContext}){
 viewport.className='machine-viewport';viewport.tabIndex=-1;
 const surface=element('div','machine-surface');surface.id='machine-graph';viewport.append(surface);
 let camera={x:30,y:30,zoom:1},gesture=null,connection=null,draft=null,lastStatus=null,objectId=null,onCamera=()=>{},lastNodeClick=null,lastNodeDouble=0;
 const nodes=()=>[{id:'$entry',name:'Entry',x:-230,y:0,kind:'entry'},...(getModel().transitions.some(t=>t.from==='*')?[{id:'*',name:'Any animation',x:-230,y:112,kind:'any'}]:[]),...(getModel().transitions.some(t=>t.to==='$exit')?[{id:'$exit',name:'Exit',x:-230,y:224,kind:'exit'}]:[]),...getModel().states.map(s=>({...s,...(draft?.id===s.id?draft:{}),kind:'state'}))];
 const nodeById=id=>nodes().find(n=>n.id===id);
 function point(event){const rect=viewport.getBoundingClientRect();return {x:(event.clientX-rect.left-camera.x)/camera.zoom,y:(event.clientY-rect.top-camera.y)/camera.zoom};}
 function applyCamera(){surface.style.transform=`translate(${camera.x}px,${camera.y}px) scale(${camera.zoom})`;viewport.style.backgroundSize=`${20*camera.zoom}px ${20*camera.zoom}px`;viewport.style.backgroundPosition=`${camera.x}px ${camera.y}px`;viewport.dataset.zoom=camera.zoom;onCamera(camera.zoom);}
 function zoom(value,anchor={x:viewport.clientWidth/2,y:viewport.clientHeight/2}){const next=Math.max(.2,Math.min(2,value)),ratio=next/camera.zoom;camera.x=anchor.x-(anchor.x-camera.x)*ratio;camera.y=anchor.y-(anchor.y-camera.y)*ratio;camera.zoom=next;applyCamera();}
 function fit(){if(!viewport.clientWidth||!viewport.clientHeight)return;const all=nodes(),left=Math.min(...all.map(n=>n.x))-38,top=Math.min(...all.map(n=>n.y))-40,right=Math.max(...all.map(n=>n.x+W))+38,bottom=Math.max(...all.map(n=>n.y+H))+40;camera.zoom=Math.max(.2,Math.min(1,(viewport.clientWidth-20)/(right-left),(viewport.clientHeight-20)/(bottom-top)));camera.x=(viewport.clientWidth-(right-left)*camera.zoom)/2-left*camera.zoom;camera.y=(viewport.clientHeight-(bottom-top)*camera.zoom)/2-top*camera.zoom;applyCamera();}
 function route(a,b,offset=0){
  const x1=a.x+W,y1=a.y+H/2,x2=b.x,y2=b.y+H/2;
  if(a.id===b.id){const y=a.y-40-offset;return {d:`M ${x1} ${y1} C ${x1+75} ${y1} ${x1+75} ${y} ${a.x+W/2} ${y} S ${a.x-55} ${y1} ${a.x} ${y1}`,x:a.x+W/2,y:y-8};}
  if(x2>x1+35){const bend=Math.max(50,(x2-x1)*.48);return {d:`M ${x1} ${y1} C ${x1+bend} ${y1+offset} ${x2-bend} ${y2+offset} ${x2} ${y2}`,x:(x1+x2)/2,y:(y1+y2)/2+offset*.75-12};}
  const lower=Math.max(a.y,b.y)+H+38+offset;return {d:`M ${x1} ${y1} C ${x1+52} ${y1} ${x1+52} ${lower} ${x1} ${lower} L ${x2-12} ${lower} Q ${x2-26} ${lower} ${x2-26} ${lower-14} L ${x2-26} ${y2+14} Q ${x2-26} ${y2} ${x2} ${y2}`,x:(x1+x2)/2,y:lower-10};
 }
 function description(t){return t.id==='$entry'?'Start':transitionText(t,getModel().parameters);}
 function render(){
  const b=getModel();if(b?.version!==2)return;surface.replaceChildren();const selection=getSelection(),all=nodes(),svg=svgNode('svg',{class:'machine-edges',width:1,height:1});
  const defs=svgNode('defs');for(const [id,color] of [['normal','#9b8a75'],['selected','#a25935'],['active','#607e63']]){const marker=svgNode('marker',{id:`graph-arrow-${id}`,viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:6,markerHeight:6,orient:'auto'});marker.append(svgNode('path',{d:'M 0 0 L 10 5 L 0 10 z',fill:color}));defs.append(marker);}svg.append(defs);surface.append(svg);
  const pairs=new Map();
  for(const [index,t] of [{id:'$entry',from:'$entry',to:b.initial},...b.transitions].entries()){
   const a=all.find(n=>n.id===t.from),target=all.find(n=>n.id===t.to);if(!a||!target)continue;
   const pair=`${t.from}:${t.to}`,order=pairs.get(pair)||0;pairs.set(pair,order+1);const path=route(a,target,order*32),group=svgNode('g',{'data-transition':t.id,'data-selected':String(selection.kind==='transition'&&selection.id===t.id),class:t.enabled===false?'machine-edge disabled':'machine-edge'});
   group.append(svgNode('path',{d:path.d,class:'machine-edge-line','marker-end':'url(#graph-arrow-normal)'}),svgNode('path',{d:path.d,class:'machine-edge-hit'}));
   const title=svgNode('title');title.textContent=t.id==='$entry'?'Entry':`${t.name}: ${description(t)}`;group.append(title);svg.append(group);
   if(t.id!=='$entry'){const label=element('button','machine-edge-label');label.dataset.transition=t.id;label.dataset.selected=String(selection.kind==='transition'&&selection.id===t.id);label.style.left=`${path.x}px`;label.style.top=`${path.y}px`;label.title=title.textContent;label.append(element('span','edge-description',description(t)));surface.append(label);}
  }
  if(connection){const a=nodeById(connection.from);if(a){const end=connection.point||{x:a.x+W+90,y:a.y+H/2},start={x:a.x+W,y:a.y+H/2};svg.append(svgNode('path',{class:'machine-connection-preview',d:`M ${start.x} ${start.y} C ${start.x+75} ${start.y} ${end.x-75} ${end.y} ${end.x} ${end.y}`}));}}
  for(const n of all){const node=element('div',`machine-node machine-node-${n.kind}`);node.dataset.state=n.id;node.dataset.selected=String(selection.kind==='state'&&selection.id===n.id);node.style.left=`${n.x}px`;node.style.top=`${n.y}px`;
   const heading=element('div','machine-node-heading');heading.append(element('span','machine-node-symbol',n.kind==='entry'?'↗':n.kind==='any'?'✳':n.kind==='exit'?'■':'◇'),element('strong','',n.name));if(n.id===b.initial)heading.append(element('span','machine-entry-badge','START'));node.append(heading);
   const clip=b.clips.find(c=>c.id===n.clip);if(clip)node.append(element('small','',`${clip.duration}s`));
   if(n.kind==='state')node.append(element('div','machine-node-progress'));
   if(n.kind!=='entry'&&n.kind!=='any'){const input=element('button','machine-port machine-port-in');input.dataset.port='in';input.title='Connect to this animation';node.append(input);}
   if(n.kind!=='exit'){const output=element('button','machine-port machine-port-out');output.dataset.port='out';output.title=n.kind==='entry'?'Set starting animation':'Drag to create a transition';node.append(output);}surface.append(node);
  }
  applyCamera();status(lastStatus);
 }
 function status(value){lastStatus=value;for(const n of surface.querySelectorAll('.machine-node')){n.dataset.running=String(n.dataset.state===value?.state&&!value?.stopped);const bar=n.querySelector('.machine-node-progress');if(bar)bar.style.width=`${Math.min(1,value?.normalizedTime||0)*100}%`;}
  for(const edge of surface.querySelectorAll('[data-transition]')){const active=edge.dataset.transition===value?.transition;edge.dataset.running=String(active);edge.querySelector('.machine-edge-line')?.setAttribute('marker-end',`url(#graph-arrow-${active?'active':edge.dataset.selected==='true'?'selected':'normal'})`);}
 }
 function commitConnection(target){const from=connection?.from;connection=null;viewport.dataset.connecting='false';if(from&&target&&target!=='$entry'&&target!=='*')onConnect(from,target);render();}
 viewport.oncontextmenu=e=>{e.preventDefault();const node=e.target.closest('.machine-node'),edge=e.target.closest('[data-transition]');const kind=node&&nodeById(node.dataset.state)?.kind==='state'?'state':edge&&edge.dataset.transition!=='$entry'?'transition':'background';onContext?.(kind,kind==='state'?node.dataset.state:kind==='transition'?edge.dataset.transition:null,e,point(e));};
 viewport.onpointerdown=e=>{
  if(e.button!==0&&e.button!==1)return;viewport.focus({preventScroll:true});const node=e.target.closest('.machine-node'),edge=e.target.closest('[data-transition]'),port=e.target.closest('[data-port]');
  if(e.button===0&&node&&!port&&lastNodeClick?.id===node.dataset.state&&performance.now()-lastNodeClick.time<350){const n=nodeById(node.dataset.state);lastNodeClick=null;lastNodeDouble=performance.now();if(n.clip)onEditClip(n.clip);e.preventDefault();return;}
  if(e.button===0&&connection&&!port){commitConnection(node?.dataset.state);e.preventDefault();return;}
  if(e.button===0&&port?.dataset.port==='out'){connection={from:node.dataset.state,point:point(e)};gesture={kind:'connect',startX:e.clientX,startY:e.clientY};viewport.dataset.connecting='true';}
  else if(e.button===0&&node&&!port&&nodeById(node.dataset.state).kind==='state'){const n=nodeById(node.dataset.state);gesture={kind:'node',id:n.id,start:point(e),origin:{x:n.x,y:n.y},moved:false};onSelect('state',n.id);}
  else if(e.button===0&&edge){onSelect(edge.dataset.transition==='$entry'?'controller':'transition',edge.dataset.transition);render();e.preventDefault();return;}
  else if(e.button===0&&node){onSelect('controller',node.dataset.state);render();e.preventDefault();return;}
  else gesture={kind:'pan',x:e.clientX,y:e.clientY,origin:{x:camera.x,y:camera.y}};
  viewport.setPointerCapture(e.pointerId);e.preventDefault();
 };
 viewport.onpointermove=e=>{
  if(connection){connection.point=point(e);render();}
  if(!gesture)return;
  if(gesture.kind==='pan'){camera.x=gesture.origin.x+e.clientX-gesture.x;camera.y=gesture.origin.y+e.clientY-gesture.y;applyCamera();}
  if(gesture.kind==='node'){const p=point(e),dx=p.x-gesture.start.x,dy=p.y-gesture.start.y;if(!gesture.moved&&Math.hypot(dx,dy)*camera.zoom<3)return;gesture.moved=true;draft={id:gesture.id,x:Math.max(-9000,Math.min(9000,gesture.origin.x+dx)),y:Math.max(-9000,Math.min(9000,gesture.origin.y+dy))};render();}
 };
 viewport.onpointerup=e=>{const g=gesture;gesture=null;if(!g)return;if(g.kind==='node'&&!g.moved)lastNodeClick={id:g.id,time:performance.now()};else lastNodeClick=null;if(g.kind==='node'&&g.moved){const value=draft;draft=null;onMove(value.id,value.x,value.y);render();}if(g.kind==='connect'&&Math.hypot(e.clientX-g.startX,e.clientY-g.startY)>3){const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.machine-node')?.dataset.state;commitConnection(target);}if(viewport.hasPointerCapture(e.pointerId))viewport.releasePointerCapture(e.pointerId);};
 function cancel(){gesture=null;connection=null;draft=null;viewport.dataset.connecting='false';render();}
 viewport.onpointercancel=cancel;
 viewport.ondblclick=e=>{if(performance.now()-lastNodeDouble<400)return;const node=e.target.closest('.machine-node');if(node){const n=nodeById(node.dataset.state);if(n.clip)onEditClip(n.clip);}else if(!lastNodeClick&&!e.target.closest('[data-transition]')){const p=point(e);onAdd(p.x-W/2,p.y-H/2);}};
 viewport.onwheel=e=>{e.preventDefault();if(e.ctrlKey||e.metaKey){const r=viewport.getBoundingClientRect();zoom(camera.zoom*Math.exp(-e.deltaY*.008),{x:e.clientX-r.left,y:e.clientY-r.top});}else{camera.x-=e.deltaX;camera.y-=e.deltaY;applyCamera();}};
 viewport.onkeydown=e=>{if(e.target.matches('input,select,textarea'))return;if(e.key==='Escape'){cancel();e.stopPropagation();}else if(e.key.toLowerCase()==='f'){fit();e.preventDefault();}else if(e.key==='Delete'||e.key==='Backspace'){onDelete();e.preventDefault();e.stopPropagation();}};
 return {render,status,fit,reveal(id){const n=nodeById(id);if(!n)return;const left=n.x*camera.zoom+camera.x,top=n.y*camera.zoom+camera.y,right=left+W*camera.zoom,bottom=top+H*camera.zoom;if(left<24)camera.x+=24-left;else if(right>viewport.clientWidth-24)camera.x+=viewport.clientWidth-24-right;if(top<24)camera.y+=24-top;else if(bottom>viewport.clientHeight-24)camera.y+=viewport.clientHeight-24-bottom;applyCamera();},zoomIn(){zoom(camera.zoom*1.2);},zoomOut(){zoom(camera.zoom/1.2);},center(){return {x:(viewport.clientWidth/2-camera.x)/camera.zoom-W/2,y:(viewport.clientHeight/2-camera.y)/camera.zoom-H/2};},get busy(){return !!gesture||!!connection;},cancel,setCameraListener(fn){onCamera=fn;},reset(id){if(id!==objectId){objectId=id;camera={x:30,y:30,zoom:1};cancel();return true;}return false;}};
}
