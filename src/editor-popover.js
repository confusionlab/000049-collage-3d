import './editor-popover.css';
let current=null;
export function closeEditorPopover(){if(!current)return;const old=current;current=null;old.node.remove();old.cleanup?.();}
function mount(node,{x,y,width=220,anchor}){
 closeEditorPopover();node.classList.add('editor-popover');node.style.width=`${width}px`;document.body.append(node);
 const rect=anchor?.getBoundingClientRect();x=rect?.left??x;y=rect?.bottom??y;
 node.style.left=`${Math.max(8,Math.min(x,innerWidth-node.offsetWidth-8))}px`;node.style.top=`${Math.max(8,Math.min(y,innerHeight-node.offsetHeight-8))}px`;
 const outside=e=>{if(!node.contains(e.target)&&!anchor?.contains(e.target))closeEditorPopover();};
 const keyboard=e=>{if(e.key==='Escape'){e.stopPropagation();closeEditorPopover();anchor?.focus();}else if(['ArrowDown','ArrowUp'].includes(e.key)&&!e.target.matches('input')){const buttons=[...node.querySelectorAll('button:not(:disabled)')],index=buttons.indexOf(document.activeElement),next=(index+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;buttons[next]?.focus();e.preventDefault();}};
 const resize=()=>closeEditorPopover();document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',keyboard,true);window.addEventListener('resize',resize);
 current={node,cleanup(){document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',keyboard,true);window.removeEventListener('resize',resize);}};
 return node;
}
export function showEditorMenu({x,y,anchor,items}){
 const node=document.createElement('div');node.className='editor-context-menu';
 for(const item of items.filter(Boolean)){if(item.separator){node.append(document.createElement('hr'));continue;}const button=document.createElement('button');button.textContent=item.label;button.disabled=!!item.disabled;if(item.danger)button.classList.add('danger');button.onclick=()=>{closeEditorPopover();item.action();};node.append(button);}
 mount(node,{x,y,anchor});
}
// A single picker contains selection, inline naming, and item actions.
export function createItemPicker({host,id,getItems,getValue,onSelect,onRename,getActions=()=>[],getFooter=()=>[],placeholder='Choose…'}){
 const button=document.createElement('button');button.type='button';button.id=id;button.className='editor-picker';host.append(button);
 function update(){const item=getItems().find(item=>item.id===getValue());button.replaceChildren();const name=document.createElement('span');name.textContent=item?.name||placeholder;const caret=document.createElement('span');caret.className='picker-caret';caret.textContent='⌄';button.append(name,caret);}
 function open(renameId){
  const node=document.createElement('div');node.className='editor-picker-menu';node.dataset.picker=id;
  const items=getItems();
  function rename(row,item){
   row.replaceChildren();const input=document.createElement('input');input.value=item.name;input.maxLength=80;input.className='picker-rename';input.title='Name';let done=false;
   function finish(save){if(done)return;const value=input.value.trim();if(save){if(!value){input.setCustomValidity('Enter a name.');input.reportValidity();return;}try{onRename(item.id,value);}catch(error){input.setCustomValidity(error.message);input.reportValidity();return;}}done=true;open();update();}
   input.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();finish(true);}if(e.key==='Escape'){e.preventDefault();finish(false);}};
   const save=document.createElement('button');save.textContent='✓';save.title='Save name';save.onclick=()=>finish(true);row.append(input,save);requestAnimationFrame(()=>{input.focus();input.select();});
  }
  for(const item of items){const row=document.createElement('div');row.className='picker-row';row.dataset.item=item.id;const choose=document.createElement('button');choose.className='picker-item';choose.dataset.selected=String(item.id===getValue());choose.textContent=item.name;choose.onclick=()=>{closeEditorPopover();onSelect(item.id);update();};row.append(choose);
   if(onRename&&item.renamable!==false){const pencil=document.createElement('button');pencil.className='picker-pencil';pencil.title=`Rename ${item.name}`;pencil.textContent='✎';pencil.onclick=()=>rename(row,item);row.append(pencil);}
   const actions=getActions(item.id);if(actions.length){const more=document.createElement('button');more.className='picker-more';more.title=`Actions for ${item.name}`;more.textContent='⋯';more.onclick=()=>showEditorMenu({anchor:button,items:actions});row.append(more);}node.append(row);if(renameId===item.id)requestAnimationFrame(()=>rename(row,item));
  }
  for(const action of getFooter()){const add=document.createElement('button');add.className='picker-footer';add.textContent=action.label;add.disabled=!!action.disabled;add.onclick=()=>{closeEditorPopover();action.action();};node.append(add);}
  if(!items.length&&!getFooter().length){const empty=document.createElement('span');empty.className='picker-empty';empty.textContent='No items';node.append(empty);}
  mount(node,{anchor:button,width:Math.max(250,button.getBoundingClientRect().width)});
 }
 button.onclick=()=>{if(current?.node.dataset.picker===id)closeEditorPopover();else open();};
 button.oncontextmenu=e=>{e.preventDefault();const value=getValue();showEditorMenu({x:e.clientX,y:e.clientY,items:[...(onRename&&value?[{label:'Rename',action:()=>open(value)}]:[]),...getActions(value),...getFooter()]});};
 return {button,update,open,rename(id=getValue()){open(id);}};
}
