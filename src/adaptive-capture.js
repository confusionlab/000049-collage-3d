// Measure the captured body's actual movement, including motion-library clips.
// Coordinates are in normalized world meters; no animation-name heuristics.
export class MotionActivity {
  constructor(){this.reset();}
  reset(){this.previous=null;this.energy=0;}
  observe(points,dt){
    if(dt<=0)return this.energy;
    if(this.previous&&this.previous.length===points.length){
      let sum=0,peak=0;
      for(let i=0;i<points.length;i+=3){
        const speed=Math.hypot(points[i]-this.previous[i],points[i+1]-this.previous[i+1],points[i+2]-this.previous[i+2])/dt;
        sum+=speed*speed;peak=Math.max(peak,speed);
      }
      // Keep a hand gesture or a head turn visible without letting breathing
      // alone hold the capture rate high. Rise quickly and settle gently.
      const speed=Math.max(Math.sqrt(sum/(points.length/3)),peak*.45);
      const normalized=Math.max(0,Math.min(1,(speed-.025)/.65));
      const target=normalized*normalized*(3-2*normalized);
      const smoothing=1-Math.exp(-dt/(target > this.energy ? .08 : .7));
      this.energy+=(target-this.energy)*smoothing;
    }
    this.previous=points.slice();return this.energy;
  }
}

export function adaptiveCaptureRate(baseFps,activity,strength=1,{minFps=.5,maxFps=12,threshold=0}={}){
  const amount=Math.max(0,Math.min(1,strength));
  const minimum=Math.max(0,minFps),maximum=Math.max(minimum,maxFps);
  const gate=Math.max(0,Math.min(.95,threshold));
  const movement=Math.max(0,Math.min(1,(activity-gate)/(1-gate)));
  const responsive=minimum+(maximum-minimum)*movement;
  return baseFps+(responsive-baseFps)*amount;
}
