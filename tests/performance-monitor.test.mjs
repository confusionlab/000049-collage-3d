import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PerformanceMonitor,createPerformanceMonitor} from '../src/performance-monitor.js';

function enabled(){const monitor=new PerformanceMonitor();monitor.setEnabled(true);monitor.record({dt:1/60,frameMs:1});return monitor;}

test('display cadence stays separate from a six-fps photographic capture rate',()=>{
 const monitor=enabled();
 for(let i=0;i<300;i++)monitor.record({dt:1/60,frameMs:3,captureMs:i%10===0?5:undefined,samples:4});
 const metrics=monitor.snapshot();
 assert.ok(Math.abs(metrics.displayFps-60)<1e-8);assert.equal(metrics.frameCount,300);assert.equal(metrics.captureCount,30);
 assert.equal(metrics.frameP95,3);assert.equal(metrics.captureP95,5);assert.equal(metrics.shutterSamples,4);
 assert.equal(metrics.longFrames,0);assert.equal(metrics.state,'good');
});

test('CPU submission percentiles and delayed display frames produce distinct assessments',()=>{
 const cpu=enabled();
 for(let i=0;i<100;i++)cpu.record({dt:1/60,frameMs:i<80?4:30,captureMs:i%5===0?45:undefined,samples:8});
 const sample=cpu.snapshot();assert.equal(sample.frameP95,30);assert.equal(sample.captureP95,45);
 assert.equal(sample.state,'warning');assert.match(sample.detail,/Capture work/);
 const delayed=enabled();for(let i=0;i<90;i++)delayed.record({dt:1/30,frameMs:2});
 const slow=delayed.snapshot();assert.ok(Math.abs(slow.displayFps-30)<1e-8);assert.equal(slow.longFrames,90);assert.equal(slow.longFramePercent,100);
 assert.equal(slow.state,'poor');assert.match(slow.detail,/Display frames/);
 assert.equal(slow.captureP95,null,'frames without a capture do not add zeroes to capture timing');
});

test('the rolling five-second window expires old stalls and capture measurements',()=>{
 const monitor=enabled();
 for(let i=0;i<60;i++)monitor.record({dt:1/60,frameMs:100,captureMs:80,samples:12});
 assert.equal(monitor.snapshot().state,'poor');
 for(let i=0;i<301;i++)monitor.record({dt:1/60,frameMs:2,samples:12});
 const recent=monitor.snapshot();
 assert.equal(recent.frameP95,2);assert.equal(recent.captureCount,0);assert.equal(recent.captureP95,null);assert.equal(recent.shutterSamples,null);
 assert.ok(recent.windowSeconds<=5+1/60+1e-8);assert.equal(recent.state,'good');
});

test('disabled, paused and hidden intervals never become fake performance stalls',()=>{
 const monitor=new PerformanceMonitor();
 monitor.record({dt:10,frameMs:100});assert.equal(monitor.snapshot().frameCount,0);assert.equal(monitor.snapshot().state,'off');
 monitor.setEnabled(true);monitor.record({dt:10,frameMs:100});assert.equal(monitor.snapshot().frameCount,0,'enable discards the preceding interval');
 for(let i=0;i<61;i++)monitor.record({dt:1/60,frameMs:1});
 monitor.setActive(false,'Workspace hidden');monitor.record({dt:60,frameMs:600});
 assert.equal(monitor.snapshot().assessment,'Workspace hidden');assert.equal(monitor.snapshot().frameCount,0);
 monitor.setActive(true);monitor.record({dt:60,frameMs:600});
 for(let i=0;i<61;i++)monitor.record({dt:1/60,frameMs:1});
 assert.equal(monitor.snapshot().state,'good');assert.equal(monitor.snapshot().longFrames,0);
 monitor.setEnabled(false);monitor.setEnabled(true);assert.equal(monitor.snapshot().frameCount,0);assert.equal(monitor.snapshot().state,'warming');
});

test('invalid data is ignored and genuine zero-cost captures remain separate samples',()=>{
 const monitor=enabled();
 for(const data of [{dt:0,frameMs:1},{dt:-1,frameMs:1},{dt:Infinity,frameMs:1},{dt:1/60,frameMs:NaN}])monitor.record(data);
 assert.equal(monitor.snapshot().frameCount,0);
 monitor.record({dt:.02,frameMs:0,captureMs:0,samples:0});
 monitor.record({dt:.02,frameMs:1,captureMs:undefined,samples:9});
 const result=monitor.snapshot();assert.equal(result.frameCount,2);assert.equal(result.captureCount,1);assert.equal(result.captureP95,0);assert.equal(result.shutterSamples,0);
});

test('the inspector monitor starts off and exposes live readable values only when enabled',()=>{
 const outputs=new Map(),listeners=new Map(),toggle={checked:true,addEventListener:(event,callback)=>listeners.set(event,callback),removeEventListener:event=>listeners.delete(event)};
 const element={dataset:{},querySelector(selector){if(selector==='#performance-enabled')return toggle;const key=selector.match(/data-perf="([^"]+)"/)[1];if(!outputs.has(key))outputs.set(key,{textContent:''});return outputs.get(key);}};
 const monitor=createPerformanceMonitor({element});
 assert.equal(toggle.checked,false);assert.equal(monitor.enabled,false);assert.equal(outputs.get('assessment').textContent,'Monitoring off');
 toggle.checked=true;listeners.get('change')();
 for(let i=0;i<121;i++)monitor.record({dt:1/60,frameMs:4,captureMs:i%10===0?9:undefined,samples:6});
 assert.equal(element.dataset.enabled,'true');assert.equal(outputs.get('fps').textContent,'60.0 fps');assert.equal(outputs.get('capture').textContent,'9.0 ms');assert.equal(outputs.get('samples').textContent,'6');
 monitor.setActive(false,'Paused');assert.equal(outputs.get('assessment').textContent,'Paused');
 monitor.dispose();assert.equal(listeners.size,0);assert.equal(monitor.enabled,false);
});

test('repeated active-state reports do not repaint the inspector when monitoring is off or paused',()=>{
 let writes=0;
 const output={set textContent(_value){writes++;}};
 const element={dataset:{},querySelector(selector){return selector==='#performance-enabled'?null:output;}};
 const monitor=createPerformanceMonitor({element});
 const initial=writes;
 for(let i=0;i<120;i++){monitor.setActive(true);monitor.record({dt:1/60,frameMs:2});}
 assert.equal(writes,initial,'disabled monitoring must not rewrite the DOM per frame');
 monitor.setActive(false);const paused=writes;
 for(let i=0;i<120;i++)monitor.setActive(false);
 assert.equal(writes,paused,'an unchanged pause state should not repaint');
});
