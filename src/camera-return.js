import {Vector3} from 'three';

// Camera movement stays smooth at display rate, independently of photo cadence.
export class CameraReturn {
  constructor({flatWorld,camera,controls,followCenter,duration=.85,defaultZoom=1,easing='smooth'}){
    Object.assign(this,{flatWorld,camera,controls,followCenter,duration,defaultZoom,easing});
    this.active=false;
  }
  cancel(){this.active=false;}
  start(){
    this.elapsed=0;this.active=true;
    const {flatWorld,camera,controls}=this;
    if(flatWorld){
      this.from={zoom:flatWorld.zoom,pan:flatWorld.pan.clone(),center:flatWorld.cameraCenter.clone()};
    }else{
      this.from={position:camera.position.clone(),target:controls.target.clone(),zoom:camera.zoom};
      // Flush orbit momentum, then restore the visible pose before animating.
      const damping=controls.enableDamping;controls.enableDamping=false;controls.update();
      camera.position.copy(this.from.position);controls.target.copy(this.from.target);
      controls.update();controls.enableDamping=damping;
    }
  }
  update(dt,actor){
    if(!this.active)return false;
    this.elapsed+=Math.max(0,Math.min(dt,.25));
    const t=Math.min(1,this.elapsed/this.duration);
    const ease=this.easing==='linear'?t:this.easing==='ease-out'?1-(1-t)**3:t*t*t*(t*(t*6-15)+10);
    const {flatWorld,camera,controls,from}=this;
    if(flatWorld){
      flatWorld.zoom=from.zoom+(this.defaultZoom-from.zoom)*ease;
      flatWorld.pan.copy(from.pan).multiplyScalar(1-ease);
      flatWorld.cameraCenter.set(from.center.x+(actor.x-from.center.x)*ease,from.center.y+(actor.z-from.center.y)*ease);
    }else{
      camera.position.lerpVectors(from.position,new Vector3(actor.x+1.2,actor.y+3.2,actor.z+8),ease);
      controls.target.lerpVectors(from.target,new Vector3(actor.x,.94,actor.z),ease);
      camera.zoom=from.zoom+(this.defaultZoom-from.zoom)*ease;camera.updateProjectionMatrix();
      camera.lookAt(controls.target);camera.updateMatrixWorld(true);
      this.followCenter.copy(actor);
    }
    if(t===1)this.active=false;
    return true;
  }
}
