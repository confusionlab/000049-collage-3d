export const DEFAULT_CHROMA_KEY={enabled:false,color:'#00ff00',tolerance:.18,softness:.08,spill:.5};
export function normalizeChromaKey(value){
  if(value===undefined)return undefined;
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid chroma key.');
  const result={...DEFAULT_CHROMA_KEY,...value};
  if(typeof result.enabled!=='boolean'||!/^#[0-9a-f]{6}$/i.test(result.color))throw Error('Invalid key color.');
  for(const key of ['tolerance','softness','spill'])if(typeof result[key]!=='number'||!Number.isFinite(result[key])||result[key]<0||result[key]>1)throw Error('Invalid chroma key strength.');
  return Object.fromEntries(Object.keys(DEFAULT_CHROMA_KEY).map(key=>[key,result[key]]));
}
// Works on an existing alpha channel, so transparent source pixels stay empty.
export function applyChromaKey(rgba,settings){
  if(!settings?.enabled)return rgba;
  const key=[1,3,5].map(i=>parseInt(settings.color.slice(i,i+2),16)),channel=key.indexOf(Math.max(...key));
  const other=[0,1,2].filter(i=>i!==channel),dominant=key[channel]-Math.max(...other.map(i=>key[i]))>40;
  for(let i=0;i<rgba.length;i+=4){
    const distance=Math.hypot(rgba[i]-key[0],rgba[i+1]-key[1],rgba[i+2]-key[2])/(255*Math.sqrt(3));
    let alpha=settings.softness>0?Math.max(0,Math.min(1,(distance-settings.tolerance)/settings.softness)):Number(distance>settings.tolerance);
    alpha=alpha*alpha*(3-2*alpha);rgba[i+3]=Math.round(rgba[i+3]*alpha);
    if(dominant&&settings.spill>0&&alpha<1){const neutral=Math.max(rgba[i+other[0]],rgba[i+other[1]]);rgba[i+channel]-=Math.max(0,rgba[i+channel]-neutral)*settings.spill*(1-alpha);}
  }
  return rgba;
}
export function keyCanvas(canvas,settings){
  if(!settings?.enabled)return canvas;const ctx=canvas.getContext('2d',{willReadFrequently:true}),pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
  applyChromaKey(pixels.data,settings);ctx.putImageData(pixels,0,0);return canvas;
}
