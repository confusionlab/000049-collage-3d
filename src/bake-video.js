import {uploadAsset} from './world-media-import.js';
import {keyCanvas,normalizeChromaKey,DEFAULT_CHROMA_KEY} from './chroma-key.js';
export async function bakeVideo(media,{resolution=768,progress=()=>{}}={}){
  const origin=media.type==='video'?media:media.bake;
  if(!origin)throw Error('This state has no source video to bake.');
  const key=normalizeChromaKey(origin.key||DEFAULT_CHROMA_KEY),fps=media.fps,video=document.createElement('video');
  video.muted=true;video.playsInline=true;video.preload='auto';
  const waitFor=(event,action)=>new Promise((resolve,reject)=>{
    const done=()=>{clearTimeout(timer);video.removeEventListener(event,done);video.removeEventListener('error',failed);resolve();};
    const failed=()=>{clearTimeout(timer);video.removeEventListener(event,done);video.removeEventListener('error',failed);reject(Error('Could not decode the source video.'));};
    const timer=setTimeout(failed,15000);video.addEventListener(event,done,{once:true});video.addEventListener('error',failed,{once:true});action();
  });
  try{
    await waitFor('loadeddata',()=>{video.src=origin.src;});
    if(!Number.isFinite(video.duration)||!video.duration)throw Error('The video has no usable duration.');
    const count=Math.max(2,Math.ceil(video.duration*fps));if(count>600)throw Error('Baking is limited to 600 frames. Lower the frame rate or use a shorter clip.');
    const scale=Math.min(1,resolution/Math.max(video.videoWidth,video.videoHeight)),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(video.videoWidth*scale));canvas.height=Math.max(1,Math.round(video.videoHeight*scale));
    const ctx=canvas.getContext('2d',{willReadFrequently:true}),frames=[];
    for(let i=0;i<count;i++){
      if(i>0)await waitFor('seeked',()=>{video.currentTime=Math.min(i/fps,video.duration-.001);});
      ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(video,0,0,canvas.width,canvas.height);keyCanvas(canvas,key);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('Could not encode an animation frame.');
      frames.push(await uploadAsset(blob));progress(i+1,count);
    }
    return {type:'sequence',frames,fps,loop:media.loop,bake:{src:origin.src,poster:origin.poster,key,resolution,fps}};
  }finally{video.pause();video.removeAttribute('src');video.load();}
}
