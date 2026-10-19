// A small public boundary: callers never receive mutable controller or document objects.
export function createAnimationAPI(getControllers){
 const find=id=>{const item=getControllers().find(c=>c.id===id);if(!item)throw Error(`Animation object not found: ${id}`);return item.behavior;};
 return Object.freeze({
  list:()=>getControllers().map(c=>({id:c.id,name:c.name,version:c.behavior.config.version||1,...c.behavior.status})),
  status:id=>find(id).status,
  parameters:id=>structuredClone(find(id).config.parameters||[]),
  set:(id,name,value)=>{const r=find(id);if(!r.set)throw Error('Open this object in the animation editor to upgrade its controller.');r.set(name,value);},
  get:(id,name)=>find(id).get(name),
  fire:(id,name)=>find(id).fire(name),
  resetTrigger:(id,name)=>find(id).resetTrigger(name),
  send:(id,event,signal='')=>find(id).send(event,signal),
  reset:id=>{find(id).reset();},
 });
}
