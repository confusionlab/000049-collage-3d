// Correlated dye/silver clusters with warped, rotated domains. The seed changes
// the material of each photograph instead of translating one repeating pattern.
export const FILM_GRAIN_GLSL=/* glsl */`
float silverHash(vec2 p,float frame){
  vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)+frame*vec3(.071,.113,.137));
  p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
float silverNoise(vec2 p,float frame){
  vec2 cell=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(silverHash(cell,frame),silverHash(cell+vec2(1.,0.),frame),f.x),
    mix(silverHash(cell+vec2(0.,1.),frame),silverHash(cell+vec2(1.,1.),frame),f.x),f.y)-.5;
}
vec3 organicFilmGrain(vec2 pixel,float frame,float luminance){
  vec2 p=mat2(.8,.6,-.6,.8)*pixel;
  vec2 warp=vec2(silverNoise(p*.12,frame+7.),silverNoise(p*.12+19.3,frame+31.));
  p+=warp*2.8;
  float fine=silverNoise(p*1.61,frame);
  float clusters=silverNoise(mat2(.36,.93,-.93,.36)*p*.73,frame+43.);
  float broad=silverNoise(p*.27,frame+97.);
  float density=.8+.7*silverNoise(p*.065,frame+139.);
  float silver=(fine*.16+clusters*.115+broad*.035)*density;
  // A little asymmetry in particle density, with restrained highlight grain.
  silver-=.12*(silver*silver-.0015);
  float response=.38+.72*sqrt(max(luminance,0.))*(1.-.48*clamp(luminance,0.,1.));
  float dye=silverNoise(p*.91+8.7,frame+211.)*.008;
  return silver*response*vec3(1.,.97,.94)+dye*vec3(.6,-.2,-.4);
}
`;
