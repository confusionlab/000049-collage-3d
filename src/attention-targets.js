import {Vector3} from 'three';

// Scene authors register points or moving Object3Ds here. The attention layer
// receives only current, visible candidates; it owns dwell and selection.
export class AttentionTargets {
  constructor(){this.entries=new Map();}
  set(id,{position,object,importance=.5,enabled=true}={}){
    if(typeof id!=='string'||!id)throw new Error('An attention target needs a name.');
    if(!Number.isFinite(importance)||importance<0||importance>1)throw new Error('Attention importance must be between zero and one.');
    if(!object?.getWorldPosition&&![position?.x,position?.y,position?.z].every(Number.isFinite))throw new Error('An attention target needs a finite world position or scene object.');
    const previous=this.entries.get(id);
    this.entries.set(id,{id,object,position:object?null:new Vector3(position.x,position.y,position.z),importance,enabled:!!enabled,
      previous:previous?.previous||null,motion:previous?.motion||0});
    return id;
  }
  remove(id){return this.entries.delete(id);}
  clear(){this.entries.clear();}
  snapshot(dt,isVisible=()=>true){
    const elapsed=Number.isFinite(dt)?Math.max(0,dt):0,result=[];
    for(const entry of this.entries.values()){
      const position=entry.object?entry.object.getWorldPosition(new Vector3()):entry.position.clone();
      if(!position.toArray().every(Number.isFinite))continue;
      const speed=entry.previous&&elapsed>0?position.distanceTo(entry.previous)/elapsed:0;
      if(elapsed>0){
        const motion=Math.max(0,Math.min(1,(speed-.025)/1.5));
        entry.motion+=(motion-entry.motion)*(1-Math.exp(-elapsed*6));
        entry.previous=position.clone();
      }
      const objectVisible=!entry.object||visibleHierarchy(entry.object);
      result.push({id:entry.id,position,importance:entry.importance,motion:entry.motion,
        visible:entry.enabled&&objectVisible&&!!isVisible(position)});
    }
    return result;
  }
}
function visibleHierarchy(object){
  for(let current=object;current;current=current.parent)if(current.visible===false)return false;
  return true;
}
