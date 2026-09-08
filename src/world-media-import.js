export async function uploadAsset(blob){
  const response=await fetch('/api/world/assets',{method:'POST',headers:{'Content-Type':blob.type||'application/octet-stream'},body:blob});
  const data=await response.json();if(!response.ok)throw Error(data.error||'Media upload failed.');return data.src;
}
export async function importVideo(file){
  if(file.size>100*1024*1024)throw Error('Choose a video smaller than 100 MB.');
  const type=file.type||(/\.webm$/i.test(file.name)?'video/webm':'video/mp4');
  if(!['video/mp4','video/webm'].includes(type))throw Error('Use an MP4 or WebM video.');
  const video=document.createElement('video'),url=URL.createObjectURL(file);video.muted=true;video.playsInline=true;video.preload='auto';
  try{
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('The video could not be decoded. Try an H.264 MP4 or VP9 WebM.')),15000);
      video.onloadeddata=()=>{clearTimeout(timer);resolve();};video.onerror=()=>{clearTimeout(timer);reject(Error('This browser cannot decode that video. Try an H.264 MP4 or VP9 WebM.'));};video.src=url;
    });
    if(!Number.isFinite(video.duration)||!video.duration||!video.videoWidth)throw Error('The video needs a finite duration and a picture track.');
    const canvas=document.createElement('canvas'),scale=Math.min(1,2048/Math.max(video.videoWidth,video.videoHeight));
    canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
    const poster=await uploadAsset(await new Promise(resolve=>canvas.toBlob(resolve,'image/png')));
    const src=await uploadAsset(new Blob([file],{type}));
    return {type:'video',src,poster,fps:6,loop:true};
  }finally{video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url);}
}
export async function importSequence(files,progress=()=>{}){
  const sorted=[...files].sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:'base'}));
  if(sorted.length<2||sorted.length>600)throw Error('Choose 2–600 frames for an image sequence.');
  if(sorted.some(file=>!['image/png','image/jpeg','image/webp'].includes(file.type)))throw Error('Sequence frames must be PNG, JPEG or WebP.');
  const frames=[];
  for(const [index,file] of sorted.entries()){frames.push(await uploadAsset(file));progress(index+1,sorted.length);}
  return {type:'sequence',frames,fps:6,loop:true};
}
