function object(value,name,keys) {
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error(`${name} must be an object.`);
  for(const key of Object.keys(value))if(!keys.includes(key))throw new Error(`${name}.${key} is not a supported setting.`);
  return value;
}
function number(value,name,min,max) {
  if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max) {
    throw new Error(`${name} must be a finite number between ${min} and ${max}.`);
  }
  return value===0?0:value;
}
function boolean(value,name) {
  if(typeof value!=='boolean')throw new Error(`${name} must be true or false.`);
  return value;
}
function triplet(value,name) {
  if(!Array.isArray(value)||value.length!==3)throw new Error(`${name} must contain three color values.`);
  return Array.from(value,(component,index)=>number(component,`${name}[${index}]`,-1,1));
}

// Shared by the stage and local storage API; never coerces strings or silently
// clips values. Return a fresh document so caller edits cannot mutate defaults.
export function validateSettings(input) {
  const data=object(input,'settings',['version','capture','photo','grade','motion','camera','imperfections']);
  if(![1,2].includes(data.version))throw new Error('Unsupported settings version.');
  const capture=object(data.capture,'capture',['fps','adaptive','minFps','maxFps','threshold']);
  if(![5,6,8].includes(capture.fps))throw new Error('capture.fps must be 5, 6, or 8.');
  const checkedCapture={fps:capture.fps,adaptive:boolean(capture.adaptive,'capture.adaptive'),
    minFps:number(capture.minFps,'capture.minFps',0,12),maxFps:number(capture.maxFps,'capture.maxFps',1,24),
    threshold:number(capture.threshold,'capture.threshold',0,.9)};
  if(checkedCapture.minFps>checkedCapture.maxFps)throw new Error('Minimum frame rate cannot exceed maximum frame rate.');
  const commonPhoto=['grain','softness','shutter','fade','margin','marginVariation','detail','detailVariation','edgeVariation','cutout','monochrome'];
  const originalPhoto=object(data.photo,'photo',[...commonPhoto,...(data.version===1?['cutVariation']:['marginTemporal','detailTemporal','edgeWidth','edgeTemporal','edgeResolution','edgeMotion'])]);
  // Version one used a single temporal amount for all three paper properties.
  const photo={...originalPhoto};
  if(data.version===1){
    const temporal=number(photo.cutVariation,'photo.cutVariation',0,1);
    delete photo.cutVariation;
    Object.assign(photo,{marginTemporal:temporal,detailTemporal:temporal,edgeTemporal:temporal,edgeWidth:2.2});
  }
  const checkedPhoto={};
  for(const [key,max] of Object.entries({grain:1.5,softness:1.5,shutter:.9,fade:1,margin:100,marginVariation:1,detail:1,detailVariation:1,edgeVariation:1,marginTemporal:1,detailTemporal:1,edgeWidth:20,edgeTemporal:1})) {
    checkedPhoto[key]=number(photo[key],`photo.${key}`,0,max);
  }
  const edgeResolution=photo.edgeResolution??384;
  if(![192,384,768,1024].includes(edgeResolution))throw new Error('photo.edgeResolution must be 192, 384, 768, or 1024.');
  checkedPhoto.edgeResolution=edgeResolution;
  checkedPhoto.edgeMotion=number(photo.edgeMotion??0,'photo.edgeMotion',0,1);
  for(const key of ['cutout','monochrome'])checkedPhoto[key]=boolean(photo[key],`photo.${key}`);
  const grade=object(data.grade,'grade',['temperature','tint','exposure','saturation','contrast','shadows','midtones','highlights']);
  const checkedGrade={};
  for(const [key,min,max] of [['temperature',-1,1],['tint',-1,1],['exposure',-2,2],['saturation',0,2],['contrast',0,2]]) {
    checkedGrade[key]=number(grade[key],`grade.${key}`,min,max);
  }
  for(const key of ['shadows','midtones','highlights'])checkedGrade[key]=triplet(grade[key],`grade.${key}`);
  const motion=object(data.motion,'motion',['tempo','breath','gaze','posture','automatic','torsoFollow','lookFrequency','faceThreshold']);
  const checkedMotion={tempo:number(motion.tempo,'motion.tempo',.5,1.5)};
  for(const key of ['breath','gaze','posture'])checkedMotion[key]=number(motion[key],`motion.${key}`,0,1);
  checkedMotion.torsoFollow=number(motion.torsoFollow??.3,'motion.torsoFollow',0,1);
  checkedMotion.lookFrequency=number(motion.lookFrequency??.5,'motion.lookFrequency',0,1);
  checkedMotion.faceThreshold=number(motion.faceThreshold===undefined?.8:motion.faceThreshold,'motion.faceThreshold',0,1);
  checkedMotion.automatic=boolean(motion.automatic,'motion.automatic');
  const camera=data.camera===undefined?{zoom:1}:object(data.camera,'camera',['zoom','returnDuration','returnEasing']);
  const returnEasing=camera.returnEasing??'smooth';
  if(!['smooth','ease-out','linear'].includes(returnEasing))throw new Error('Unsupported camera return easing.');
  const imperfections=data.imperfections===undefined?
    {enabled:true,intensity:.35,frequency:.2,variation:.8,blend:'screen'}:
    object(data.imperfections,'imperfections',['enabled','intensity','frequency','variation','blend','texture','dustIntensity','smudgeIntensity','hairIntensity']);
  if(!['screen','multiply','overlay','soft-light'].includes(imperfections.blend))throw new Error('Unsupported imperfections blend mode.');
  // Earlier documents selected one texture. Validate that legacy field, but
  // normalize to independent layers so future saves contain no selector.
  if(imperfections.texture!==undefined&&!['dust','smudges','mixed'].includes(imperfections.texture))throw new Error('Unsupported imperfections texture.');
  const checkedImperfections={enabled:boolean(imperfections.enabled,'imperfections.enabled'),
    intensity:number(imperfections.intensity,'imperfections.intensity',0,1),
    frequency:number(imperfections.frequency,'imperfections.frequency',0,1),
    variation:number(imperfections.variation,'imperfections.variation',0,1),
    blend:imperfections.blend,
    dustIntensity:number(imperfections.dustIntensity===undefined?1:imperfections.dustIntensity,'imperfections.dustIntensity',0,1),
    smudgeIntensity:number(imperfections.smudgeIntensity===undefined?.35:imperfections.smudgeIntensity,'imperfections.smudgeIntensity',0,1),
    hairIntensity:number(imperfections.hairIntensity===undefined?.7:imperfections.hairIntensity,'imperfections.hairIntensity',0,1)};
  return {version:2,capture:checkedCapture,photo:checkedPhoto,grade:checkedGrade,motion:checkedMotion,
    camera:{zoom:number(camera.zoom,'camera.zoom',.3,3),
      returnDuration:number(camera.returnDuration??.85,'camera.returnDuration',.1,3),returnEasing},imperfections:checkedImperfections};
}
