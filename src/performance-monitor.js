const FRAME_BUDGET=1000/60;
const LONG_FRAME_MS=FRAME_BUDGET*1.5;
const percentile=(values,p)=>values.length?[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]:null;
const valid=value=>Number.isFinite(value)&&value>=0;

export class PerformanceMonitor {
  constructor({windowSeconds=5}={}){
    this.windowSeconds=Number.isFinite(windowSeconds)&&windowSeconds>0?windowSeconds:5;
    this.enabled=false;this.active=true;this.reason='Paused';this.reset();
  }
  reset(){this.frames=[];this.time=0;this.skipInterval=true;}
  setEnabled(enabled){if(this.enabled!==!!enabled){this.enabled=!!enabled;this.reset();}}
  setActive(active,reason='Paused'){
    this.reason=reason;
    if(this.active!==!!active){this.active=!!active;this.reset();}
  }
  record({dt,frameMs,captureMs,samples}={}){
    if(!this.enabled||!this.active||!Number.isFinite(dt)||dt<=0||!valid(frameMs))return;
    // The interval preceding enable/resume may include hidden or paused time.
    if(this.skipInterval){this.skipInterval=false;return;}
    this.time+=dt;
    this.frames.push({end:this.time,dt,frameMs,captureMs:valid(captureMs)?captureMs:null,samples:Number.isInteger(samples)&&samples>=0?samples:null});
    const cutoff=this.time-this.windowSeconds;
    let remove=0;while(remove<this.frames.length&&this.frames[remove].end<=cutoff)remove++;
    if(remove)this.frames.splice(0,remove);
  }
  snapshot(){
    const frames=this.frames,span=frames.reduce((sum,frame)=>sum+frame.dt,0);
    const captures=frames.filter(frame=>frame.captureMs!==null);
    const longFrames=frames.filter(frame=>frame.dt*1000>LONG_FRAME_MS).length;
    const metrics={enabled:this.enabled,active:this.active,frameCount:frames.length,captureCount:captures.length,windowSeconds:span,
      displayFps:span?frames.length/span:null,frameP95:percentile(frames.map(frame=>frame.frameMs),.95),
      captureP95:percentile(captures.map(frame=>frame.captureMs),.95),longFrames,longFramePercent:frames.length?longFrames/frames.length*100:0,
      shutterSamples:captures.at(-1)?.samples??null,frameBudgetMs:FRAME_BUDGET,longFrameThresholdMs:LONG_FRAME_MS};
    let assessment='Good',detail='Within the 60 Hz frame budget.',state='good';
    if(!this.enabled){assessment='Monitoring off';detail='Enable to measure the next five seconds of display frames.';state='off';}
    else if(!this.active){assessment=this.reason;detail='Paused or hidden time is excluded from measurements.';state='paused';}
    else if(span<1||frames.length<2){assessment='Measuring…';detail='Collecting a rolling five-second sample.';state='warming';}
    else if(metrics.frameP95>FRAME_BUDGET*2||metrics.displayFps<45||metrics.longFramePercent>20){
      assessment='Slow';state='poor';detail=metrics.frameP95>FRAME_BUDGET?'Frame work exceeds the 16.7 ms budget.':'Display frames are arriving below the 60 Hz target.';
    }else if(metrics.frameP95>FRAME_BUDGET||(metrics.captureP95??0)>FRAME_BUDGET||metrics.displayFps<55||metrics.longFramePercent>5){
      assessment='Needs attention';state='warning';detail=(metrics.captureP95??0)>FRAME_BUDGET?'Capture work exceeds the 16.7 ms frame budget.':'Frame delivery or CPU-side work misses the 60 Hz target.';
    }
    return {...metrics,assessment,detail,state};
  }
}

export function createPerformanceMonitor({element=globalThis.document?.getElementById('performance-monitor'),windowSeconds=5}={}){
  const monitor=new PerformanceMonitor({windowSeconds});
  const toggle=element?.querySelector('#performance-enabled');
  let sincePaint=0;
  const paint=()=>{
    if(!element)return;
    const values=monitor.snapshot();element.dataset.state=values.state;element.dataset.enabled=String(values.enabled);
    const set=(name,text)=>{const output=element.querySelector(`[data-perf="${name}"]`);if(output)output.textContent=text;};
    set('assessment',values.assessment);set('detail',values.detail);
    set('fps',values.displayFps===null?'—':`${values.displayFps.toFixed(1)} fps`);
    set('frame',values.frameP95===null?'—':`${values.frameP95.toFixed(1)} ms`);
    set('capture',values.captureP95===null?'—':`${values.captureP95.toFixed(1)} ms`);
    set('long',values.frameCount?`${values.longFrames} / ${values.frameCount} (${values.longFramePercent.toFixed(1)}%)`:'—');
    set('samples',values.shutterSamples===null?'—':String(values.shutterSamples));
    set('window',`${values.frameCount} display frames · ${values.captureCount} captures · ${Math.min(5,values.windowSeconds).toFixed(1)} s`);
  };
  const changed=()=>{monitor.setEnabled(!!toggle?.checked);sincePaint=0;paint();};
  toggle?.addEventListener('change',changed);if(toggle)toggle.checked=false;paint();
  return {
    get enabled(){return monitor.enabled;},
    record(sample){monitor.record(sample);if(!monitor.enabled||!monitor.active)return;sincePaint+=sample?.dt||0;if(sincePaint>=.25){sincePaint=0;paint();}},
    setEnabled(enabled){monitor.setEnabled(enabled);if(toggle)toggle.checked=!!enabled;sincePaint=0;paint();},
    setActive(active,reason){
      const changed=monitor.active!==!!active||monitor.reason!==(reason??'Paused');
      monitor.setActive(active,reason);if(changed)paint();
    },
    reset(){monitor.reset();sincePaint=0;paint();},snapshot:()=>monitor.snapshot(),
    dispose(){toggle?.removeEventListener('change',changed);monitor.setEnabled(false);},
  };
}
