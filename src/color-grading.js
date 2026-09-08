// Grading is applied to the photographic render, before the paper is composed.
export const COLOR_TONES = ['shadows', 'midtones', 'highlights'];
export function createColorGrade() {
  return {temperature:0, tint:0, exposure:0, saturation:1, contrast:1,
    shadows:[0,0,0], midtones:[0,0,0], highlights:[0,0,0]};
}
const luminance = c => c[0]*.299+c[1]*.587+c[2]*.114;
const smooth = (a,b,x) => {const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
export function gradeUniformValues(grade) {
  const gains=[2**(grade.temperature*.3+grade.tint*.15),2**(-grade.tint*.3),2**(-grade.temperature*.3+grade.tint*.15)];
  const normalization=luminance(gains);
  return {gain:gains.map(v=>v/normalization*2**grade.exposure), saturation:grade.saturation, contrast:grade.contrast,
    ...Object.fromEntries(COLOR_TONES.map(tone=>{
      const shift=grade[tone].map(v=>v*.24), lum=luminance(shift);
      return [tone,shift.map(v=>v-lum)];
    }))};
}
// CPU reference for the shader's display-color stage, also used by tests.
export function gradePrintColor(color, uniforms, monochrome=false) {
  const lum=luminance(color), shadows=1-smooth(0,.55,lum), highlights=smooth(.45,1,lum), midtones=1-shadows-highlights;
  const balanced=color.map((v,i)=>v+uniforms.shadows[i]*shadows+uniforms.midtones[i]*midtones+uniforms.highlights[i]*highlights);
  const balancedLum=luminance(balanced);
  const result=balanced.map(v=>(balancedLum+(v-balancedLum)*uniforms.saturation-.5)*uniforms.contrast+.5);
  const gray=luminance(result);
  return (monochrome?[gray,gray,gray]:result).map(v=>Math.max(0,Math.min(1,v)));
}
export const COLOR_GRADING_GLSL = /* glsl */`
uniform vec3 gradeGain, gradeShadows, gradeMidtones, gradeHighlights;
uniform float gradeSaturation, gradeContrast;
vec3 gradePrintColor(vec3 color){
  float lum=dot(color,vec3(.299,.587,.114));
  float shadows=1.-smoothstep(0.,.55,lum);
  float highlights=smoothstep(.45,1.,lum);
  color+=gradeShadows*shadows+gradeMidtones*(1.-shadows-highlights)+gradeHighlights*highlights;
  color=mix(vec3(dot(color,vec3(.299,.587,.114))),color,gradeSaturation);
  return (color-.5)*gradeContrast+.5;
}
`;
