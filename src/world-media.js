import {ObjectBehavior,IDENTITY_POSE} from './object-behavior.js';
import {keyCanvas} from './chroma-key.js';
import {objectStates,ObjectStatePlayback,mediaPoster} from './world-media-settings.js';

// A source owns decoding only. Each object owns its trigger/clock separately.
// Video is muted and sampled by seeking, so authored FPS controls the displayed
// frames without changing video duration or depending on autoplay permission.
class VisualSource{
  constructor(media,poster,onChange=()=>{}){
    this.onChange=onChange;this.media=media;this.source=poster;this.duration=0;this.wanted=-1;this.loaded=-1;this.disposed=false;this.frames=new Map();this.pending=new Map();
    if(media.type==='image'){this.loadImage(media.src,0);return;}
    if(media.type==='sequence'){this.duration=media.frames.length/media.fps;this.loadImage(media.frames[0],0);return;}
    const video=document.createElement('video');this.video=video;video.muted=true;video.playsInline=true;video.preload='auto';
    video.addEventListener('loadeddata',()=>{if(this.disposed)return;this.duration=Number.isFinite(video.duration)?video.duration:0;this.seek(this.wanted<0?0:this.wanted);});
    video.addEventListener('seeked',()=>{
      if(this.disposed)return;
      const canvas=document.createElement('canvas'),scale=Math.min(1,2048/Math.max(video.videoWidth,video.videoHeight));
      canvas.width=Math.max(1,Math.round(video.videoWidth*scale));canvas.height=Math.max(1,Math.round(video.videoHeight*scale));
      canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
      keyCanvas(canvas,this.media.key);this.source=canvas;this.onChange();this.loaded=this.seekingFrame;this.seekingFrame=null;
      if(this.loaded!==this.wanted)this.seek(this.wanted);
    });
    video.addEventListener('error',()=>{this.failed=true;});video.src=media.src;
  }
  loadImage(src,index){
    if(this.frames.has(index)){this.source=this.frames.get(index);this.loaded=index;return;}
    if(this.pending.has(index)||this.pending.size>=3)return;
    const image=new Image();this.pending.set(index,image);
    image.onload=()=>{this.pending.delete(index);if(this.disposed)return;
      this.frames.set(index,image);if(this.frames.size>8)this.frames.delete(this.frames.keys().next().value);
      if(this.wanted===index||this.wanted<0){this.source=image;this.loaded=index;this.onChange();}
    };
    image.onerror=()=>{this.pending.delete(index);this.failed=true;};image.src=src;
  }
  seek(index){
    const video=this.video;if(!video||!this.duration||video.seeking||this.seekingFrame!=null||this.loaded===index)return;
    this.seekingFrame=index;
    video.currentTime=Math.min(index/this.media.fps,Math.max(0,this.duration-.001));
  }
  update(index){
    this.wanted=index;
    if(this.media.type==='sequence')this.loadImage(this.media.frames[index],index);
    else if(this.media.type==='video')this.seek(index);
    return this.source;
  }
  dispose(){this.disposed=true;this.frames.clear();this.pending.clear();if(this.video){this.video.pause();this.video.removeAttribute('src');this.video.load();}}
}
export class WorldObjectMedia{
  constructor(layer,poster,{onChange}={}){this.onChange=onChange;this.layer=layer;this.poster=poster;this.source=poster;this.clock=new ObjectStatePlayback();this.sources=new Map();this.behavior=layer.behavior?.enabled?new ObjectBehavior(layer):null;this.pose=IDENTITY_POSE;}
  update(dt,position,{previewId=null,previewTime=null}={}){
    const states=objectStates(this.layer),distance=position?Math.hypot(position.x-this.layer.x,position.z-this.layer.z):Infinity;
    let state;
    if(this.behavior&&!previewId){
      const previous=states.find(s=>s.id===this.behavior.visualStateId)||states[0],decoded=this.sources.get(previous.id);
      if(dt>0)this.behavior.update(dt,position,{duration:decoded?.duration,loop:previous.media.loop??true,ready:!!decoded&&decoded.loaded>=0});
      state=states.find(s=>s.id===this.behavior.visualStateId)||states[0];this.pose=this.behavior.pose;this.clock.time=this.behavior.mediaTime;
    }else{state=this.clock.update(states,dt,distance,{previewId});if(previewTime!==null)this.clock.time=previewTime;this.pose=IDENTITY_POSE;}
    let source=this.sources.get(state.id);
    if(!source){source=new VisualSource(state.media,mediaPoster(state.media)===this.layer.src?this.poster:null,this.onChange);this.sources.set(state.id,source);}
    this.state=state;this.source=source.update(this.clock.frame(state.media,source.duration))||this.poster;
    if(source.loaded<0&&state.media.type!=='image')this.clock.time=0;
    return this.source;
  }
  dispose(){for(const source of this.sources.values())source.dispose();this.sources.clear();}
}
