import {Plane,Raycaster,Vector2,Vector3} from 'three';

// A collage point lives on the 2D sheet, not the 3D floor underneath the private
// character camera. Aim at a virtual point whose projection matches that mark.
export function flatAttentionPosition(target,actor,head,camera,width,height){
  if(!(width>0&&height>0))return target.clone();
  camera.updateMatrixWorld(true);
  const anchor=actor.clone().project(camera);
  const up=actor.clone().add(new Vector3(0,1,0)).project(camera);
  const pixelsPerMeter=Math.max(1,Math.abs(up.y-anchor.y)*height/2);
  const ndc=new Vector2(anchor.x+(target.x-actor.x)*pixelsPerMeter*2/width,
    anchor.y-(target.z-actor.z)*pixelsPerMeter*2/height);
  const forward=camera.getWorldDirection(new Vector3());
  const maxDepth=Math.min(1.2,camera.position.distanceTo(head)*.3);
  // Retain the sheet's fore/aft relationship. Always placing the virtual point
  // toward the camera would turn rear-sheet targets into frontal glances.
  const sheetDepth=-(target.x-actor.x)*forward.x-(target.z-actor.z)*forward.z;
  const depth=Math.max(-maxDepth,Math.min(maxDepth,sheetDepth));
  const plane=new Plane().setFromNormalAndCoplanarPoint(forward,head.clone().addScaledVector(forward,-depth));
  const ray=new Raycaster();ray.setFromCamera(ndc,camera);
  return ray.ray.intersectPlane(plane,new Vector3())||target.clone();
}
