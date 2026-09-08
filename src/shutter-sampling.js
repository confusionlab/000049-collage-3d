// Exposure samples run from the oldest pose to the current pose. Keeping the
// final sample at 1 also leaves the latest pose available for depth/masking.
export function shutterSamples(shutterSeconds,frame=0) {
  if(!Number.isFinite(shutterSeconds)||shutterSeconds<0)throw new RangeError('Shutter duration must be finite and nonnegative');
  if(!Number.isFinite(frame))throw new TypeError('Shutter frame must be finite');
  if(shutterSeconds===0)return [{time:1,weight:1}];
  const count=shutterSeconds<=.04?8:shutterSeconds<=.09?12:16;
  const samples=[];
  let total=0;
  for(let i=0;i<count;i++) {
    // One jittered sample in each interior stratum; fixed endpoints ensure the
    // entire shutter interval is represented without duplicate endpoint poses.
    const time=i===0?0:i===count-1?1:(i+random(frame,i)-.5)/(count-1);
    const weight=.2+.8*Math.sin(Math.PI*time)**2;
    samples.push({time,weight});total+=weight;
  }
  for(const sample of samples)sample.weight/=total;
  return samples;
}

function random(frame,index) {
  let value=(Math.trunc(frame)>>>0)^Math.imul(index+1,0x9e3779b9);
  value=Math.imul(value^(value>>>16),0x21f0aaad);
  value=Math.imul(value^(value>>>15),0x735a2d97);
  return ((value^(value>>>15))>>>0)/4294967296;
}
