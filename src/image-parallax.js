// A reversible, image-local displacement: no travelled-distance accumulator or
// visibility-entry reset. Zoom widens the response region, not the travel limit.
export function imageParallaxOffset(layer,position,{height=layer.width,viewWidth=0,viewHeight=0}={}){
  if(!position||!layer.parallax)return {x:0,z:0};
  const offset=(delta,size,span,strength)=>{
    if(!strength)return 0;
    const extent=Math.max(.02,size),reach=Math.max(4,extent,span*.5);
    const normalized=delta/reach;
    const limit=Math.min(8,extent*.5);
    return strength*limit*normalized/Math.hypot(1,normalized);
  };
  return {
    x:offset(position.x-layer.x,layer.width,viewWidth,layer.parallax.horizontal),
    z:offset(position.z-layer.z,height,viewHeight,layer.parallax.vertical),
  };
}
