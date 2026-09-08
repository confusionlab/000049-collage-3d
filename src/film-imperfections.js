export const DEFAULT_IMPERFECTIONS={enabled:true,intensity:.35,frequency:.2,variation:.8,blend:'screen',dustIntensity:1,smudgeIntensity:.35,hairIntensity:.7};
export const IMPERFECTION_TEXTURES={dust:'/textures/imperfections/dust-atlas.png',smudges:'/textures/imperfections/smudges-atlas.png',hair:'/textures/imperfections/hair-atlas.png'};
const clamp=value=>Number.isFinite(value)?Math.max(0,Math.min(1,value)):0;
const hash=seed=>{let value=Math.imul((seed>>>0)^0x9e3779b9,0x21f0aaad);value=Math.imul(value^(value>>>15),0x735a2d97);return ((value^(value>>>15))>>>0)/4294967296;};
const sequence=[0,3,6,1,5,2,7,4];

// All three scan layers coexist. Every new photograph gets another real scan
// variant; Change rate controls strength modulation, never an on/off lottery.
// Reading the same frame (including pause) is entirely deterministic.
export function imperfectionFrame(input,frame=0){
  const settings={...DEFAULT_IMPERFECTIONS,...input};
  const capture=Math.max(0,Math.floor(Number.isFinite(frame)?frame:0));
  const phase=capture*clamp(settings.frequency),key=Math.floor(phase),fraction=phase-key;
  const ease=fraction*fraction*(3-2*fraction),variation=clamp(settings.variation),layers={};
  for(const [index,name] of ['dust','smudges','hair'].entries()){
    const seed=index*173+29,a=hash(key+seed),b=hash(key+seed+1);
    const level=clamp(settings[name==='smudges'?'smudgeIntensity':name+'Intensity']);
    const modulation=1-variation*.65+variation*.65*(a+(b-a)*ease);
    layers[name]={variant:sequence[(capture+index*3)%8],
      opacity:settings.enabled?clamp(settings.intensity)*level*modulation:0,
      angle:(hash(capture+seed+11)-.5)*.45*variation||0,
      scale:1+(hash(capture+seed+37)-.5)*.12*variation,
      offset:[(hash(capture+seed+59)-.5)*.09*variation,(hash(capture+seed+83)-.5)*.09*variation],
      flip:variation>.5&&hash(capture+seed+107)<.5?-1:1};
  }
  return {layers,blend:Math.max(0,['screen','multiply','overlay','soft-light'].indexOf(settings.blend))};
}

export const IMPERFECTION_GLSL=/* glsl */`
uniform sampler2D tImperfectionDust,tImperfectionSmudges,tImperfectionHair;
uniform vec4 imperfectionDustTransform,imperfectionSmudgesTransform,imperfectionHairTransform;
uniform vec2 imperfectionDustOffset,imperfectionSmudgesOffset,imperfectionHairOffset;
uniform float imperfectionDustOpacity,imperfectionSmudgesOpacity,imperfectionHairOpacity,imperfectionBlend;
uniform vec4 imperfectionBounds;
float scanMark(sampler2D atlas,vec2 uv,vec4 transform,vec2 offset){
  float a=transform.x,s=sin(a),co=cos(a);
  vec2 p=(uv-.5)*transform.y;p.x*=transform.z;
  p=mat2(co,-s,s,co)*p+.5+offset;
  if(p.x<0.||p.y<0.||p.x>1.||p.y>1.)return 0.;
  // Clamp within a tile, keeping linear filtering away from adjacent variants.
  p=clamp(p,vec2(.5/512.),vec2(1.-.5/512.));
  vec2 cell=vec2(mod(transform.w,4.),1.-floor(transform.w/4.));
  return texture2D(atlas,(cell+p)/vec2(4.,2.)).r;
}
vec3 blendScan(vec3 c,float ink,float opacity){
  vec3 result;
  if(imperfectionBlend<.5)result=c+(1.-c)*ink;
  else if(imperfectionBlend<1.5)result=c*(1.-ink);
  else if(imperfectionBlend<2.5){
    vec3 layer=vec3(.5+.5*ink);
    result=mix(2.*c*layer,1.-2.*(1.-c)*(1.-layer),step(vec3(.5),c));
  }else{
    vec3 curve=mix(((16.*c-12.)*c+4.)*c,sqrt(max(c,vec3(0.))),step(vec3(.25),c));
    result=c+ink*(curve-c);
  }
  return mix(c,result,opacity);
}
vec3 applyImperfection(vec3 c,vec2 uv){
  vec2 p=(uv-imperfectionBounds.xy)/max(imperfectionBounds.zw,vec2(.001));
  if(imperfectionDustOpacity>0.)c=blendScan(c,scanMark(tImperfectionDust,p,imperfectionDustTransform,imperfectionDustOffset),imperfectionDustOpacity);
  if(imperfectionSmudgesOpacity>0.)c=blendScan(c,scanMark(tImperfectionSmudges,p,imperfectionSmudgesTransform,imperfectionSmudgesOffset),imperfectionSmudgesOpacity);
  if(imperfectionHairOpacity>0.)c=blendScan(c,scanMark(tImperfectionHair,p,imperfectionHairTransform,imperfectionHairOffset),imperfectionHairOpacity);
  return c;
}
`;
