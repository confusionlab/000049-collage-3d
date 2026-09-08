import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {cutContour} from './cut-contour.js';
import {drawTornPrint} from './torn-paper.js';
import {createColorGrade, gradeUniformValues, COLOR_GRADING_GLSL} from './color-grading.js';
import {shutterSamples} from './shutter-sampling.js';
import {FILM_GRAIN_GLSL} from './film-grain.js';
import {DEFAULT_IMPERFECTIONS,IMPERFECTION_TEXTURES,imperfectionFrame,IMPERFECTION_GLSL} from './film-imperfections.js';
import {EdgeMotion} from './edge-motion.js';

const fragmentShader = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tExposure,tDepth;
uniform vec2 resolution;
uniform float nearClip,farClip,focus,softness,grain,fade,seed,monochrome;
${COLOR_GRADING_GLSL}
${FILM_GRAIN_GLSL}
${IMPERFECTION_GLSL}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec3 exposure(vec2 uv){return texture2D(tExposure,uv).rgb;}
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){
  vec2 uv=vUv;
  float d=texture2D(tDepth,uv).x;
  float distance=nearClip*farClip/(farClip-d*(farClip-nearClip));
  float radius=(.45+min(abs(distance-focus)/max(distance,.1)*15.,5.))*softness;
  vec2 px=1./resolution;
  vec3 c=exposure(uv)*4.;
  c+=exposure(uv+vec2(1.,0.)*px*radius);
  c+=exposure(uv+vec2(-1.,0.)*px*radius);
  c+=exposure(uv+vec2(0.,1.)*px*radius);
  c+=exposure(uv+vec2(0.,-1.)*px*radius);
  c+=exposure(uv+vec2(.7,.7)*px*radius);
  c+=exposure(uv+vec2(-.7,.7)*px*radius);
  c+=exposure(uv+vec2(.7,-.7)*px*radius);
  c+=exposure(uv+vec2(-.7,-.7)*px*radius);
  c/=12.;
  // A little red halation and lens fringing on bright edges.
  vec3 glow=(exposure(uv+px*vec2(4.,1.))+exposure(uv-px*vec2(4.,1.))+exposure(uv+px*vec2(0.,4.))+exposure(uv-px*vec2(0.,4.)))*.25;
  c+=max(glow-.7,0.)*vec3(.085,.031,.01)*fade;
  vec2 fringe=(uv-.5)*px*1.7;
  c.r=mix(c.r,exposure(uv+fringe).r,.23);
  c.b=mix(c.b,exposure(uv-fringe).b,.23);
  c=pow(aces(c*.87*gradeGain),vec3(1./2.2));
  float lum=dot(c,vec3(.299,.587,.114));
  c=mix(c,vec3(lum),.1+fade*.2);
  c=mix(c,c*.82+vec3(.092,.074,.05),fade);
  c+=vec3(-.007,.004,.012)*(1.-lum)*fade;
  c*=1.-dot(uv-.5,uv-.5)*(.28+fade*.2);
  // Dye fading / a quiet warm leak, not a digital bloom wash.
  float leak=exp(-pow((uv.x-.06)*8.,2.))*pow(.45+.55*uv.y,2.);
  c+=vec3(.09,.032,.007)*leak*fade;
  c=gradePrintColor(c);
  c+=organicFilmGrain(uv*resolution,seed,lum)*grain;
  vec2 dustCell=floor(uv*resolution*.65);
  float dust=step(.99958,hash(dustCell+floor(seed*.3)));
  c-=dust*.25*grain;
  float scratch=step(.997,hash(vec2(floor(uv.x*290.),floor(seed*.13))))*step(.3,hash(vec2(floor(uv.y*18.),11.)));
  c+=scratch*.09*grain;
  c=applyImperfection(c,uv);
  c=mix(c,vec3(dot(c,vec3(.299,.587,.114))),monochrome);
  gl_FragColor=vec4(clamp(c,0.,1.),1.);
}`;

export class AnalogCamera {
  constructor(renderer,scene,camera) {
    this.renderer=renderer;this.scene=scene;this.camera=camera;
    this.canvas=document.createElement('canvas');
    this.canvas.setAttribute('aria-label','Animated analog photographic cutout');
    this.ctx=this.canvas.getContext('2d');
    this.settings={grain:.7,softness:.65,shutter:.48,fade:.7,margin:6,marginVariation:.33,detail:.83,detailVariation:.65,edgeVariation:.49,edgeWidth:2.2,edgeResolution:384,marginTemporal:.35,detailTemporal:.35,edgeTemporal:.35,cutout:true,monochrome:false};
    this.colorGrade=createColorGrade();
    this.edgeMotion=new EdgeMotion();
    this.imperfections={...DEFAULT_IMPERFECTIONS};this.imperfectionTextures={};
    this.imperfectionsReady=Promise.all(Object.entries(IMPERFECTION_TEXTURES).map(async([name,url])=>{
      try{
        const texture=await new THREE.TextureLoader().loadAsync(url);
        texture.wrapS=texture.wrapT=THREE.ClampToEdgeWrapping;
        texture.minFilter=texture.magFilter=THREE.LinearFilter;
        texture.generateMipmaps=false;
        texture.colorSpace=THREE.NoColorSpace;
        this.imperfectionTextures[name]=texture;
      }catch(error){console.warn('Could not load imperfection texture',name,error);}
    }));
    this.frame=0;this.subjects=[];this.lastContour=[];
    // One scene sample and two ping-pong accumulation buffers, regardless of
    // shutter sample count. Integrate before film grading, grain, or clipping.
    this.targets=Array.from({length:3},(_,i)=>new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,depthBuffer:i===0}));
    this.targets[0].depthTexture=new THREE.DepthTexture(1,1,THREE.UnsignedIntType);
    this.accumulationMaterial=new THREE.ShaderMaterial({
      toneMapped:false,depthTest:false,depthWrite:false,
      uniforms:{current:{value:this.targets[0].texture},previous:{value:null},blend:{value:1}},
      vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:'varying vec2 vUv;uniform sampler2D current,previous;uniform float blend;void main(){vec3 c=texture2D(current,vUv).rgb;if(blend<1.)c=mix(texture2D(previous,vUv).rgb,c,blend);gl_FragColor=vec4(c,1.);}',
    });
    this.accumulationQuad=new FullScreenQuad(this.accumulationMaterial);
    this.mask=new THREE.WebGLRenderTarget(1,1,{depthBuffer:true});
    this.maskMaterial=new THREE.MeshBasicMaterial({color:0xffffff,fog:false,toneMapped:false,side:THREE.DoubleSide});
    this.material=new THREE.ShaderMaterial({
      toneMapped:false,depthTest:false,depthWrite:false,
      uniforms:{gradeGain:{value:new THREE.Vector3(1,1,1)},gradeShadows:{value:new THREE.Vector3()},gradeMidtones:{value:new THREE.Vector3()},gradeHighlights:{value:new THREE.Vector3()},gradeSaturation:{value:1},gradeContrast:{value:1},tExposure:{value:this.targets[0].texture},tDepth:{value:this.targets[0].depthTexture},resolution:{value:new THREE.Vector2()},nearClip:{value:camera.near},farClip:{value:camera.far},focus:{value:4},softness:{value:.65},grain:{value:.7},fade:{value:.7},seed:{value:1},monochrome:{value:0}},
      vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader,
    });
    this.quad=new FullScreenQuad(this.material);
    Object.assign(this.material.uniforms,{imperfectionBounds:{value:new THREE.Vector4(0,0,1,1)},imperfectionBlend:{value:0}});
    for(const layer of ['Dust','Smudges','Hair'])Object.assign(this.material.uniforms,{
      ['tImperfection'+layer]:{value:null},['imperfection'+layer+'Transform']:{value:new THREE.Vector4()},
      ['imperfection'+layer+'Offset']:{value:new THREE.Vector2()},['imperfection'+layer+'Opacity']:{value:0}});
  }

  resize(width,height) {
    const scale=Math.min(1,800/height,1000/width);
    this.width=Math.max(1,Math.round(width*scale));this.height=Math.max(1,Math.round(height*scale));
    this.canvas.width=this.width;this.canvas.height=this.height;
    this.renderer.setPixelRatio(1);this.renderer.setSize(this.width,this.height,false);
    for(const target of this.targets)target.setSize(this.width,this.height);
    this.resizeMask();
    this.material.uniforms.resolution.value.set(this.width,this.height);
    this.camera.aspect=width/height;this.camera.updateProjectionMatrix();
  }

  capture(dt,advance,animate=true,history=null) {
    if(!this.width)return;
    const step=(duration)=>{let remaining=duration;while(remaining>1e-7){const delta=Math.min(remaining,1/60);advance(delta);remaining-=delta;}};
    const shutter=animate?dt*this.settings.shutter:0;
    const samples=shutterSamples(shutter,this.frame);
    this.lastShutterSamples=samples.length;
    if(!history)step(animate?dt-shutter:0);
    let previousTime=0,totalWeight=0,accumulated=this.targets[0];
    try {
      for(let i=0;i<samples.length;i++) {
        const sample=samples[i];
        if(history)history.apply((sample.time-1)*shutter);
        else if(animate)step((sample.time-previousTime)*shutter);else advance(0);
        previousTime=sample.time;
        this.renderer.setRenderTarget(this.targets[0]);
        this.renderer.render(this.scene,this.camera);
        if(samples.length>1){
          totalWeight+=sample.weight;
          const target=this.targets[1+i%2],u=this.accumulationMaterial.uniforms;
          u.previous.value=i?accumulated.texture:this.targets[2].texture;
          u.blend.value=sample.weight/totalWeight;
          this.renderer.setRenderTarget(target);this.accumulationQuad.render(this.renderer);
          accumulated=target;
        }
      }
    } finally {history?.restore();}
    this.material.uniforms.tExposure.value=accumulated.texture;
    if(animate)this.frame++;
    this.renderMask();
    const u=this.material.uniforms;
    for(const key of ['softness','grain','fade'])u[key].value=this.settings[key];
    const grade=gradeUniformValues(this.colorGrade);
    u.gradeGain.value.fromArray(grade.gain);
    u.gradeSaturation.value=grade.saturation;
    u.gradeContrast.value=grade.contrast;
    for(const tone of ['shadows','midtones','highlights'])u['grade'+tone[0].toUpperCase()+tone.slice(1)].value.fromArray(grade[tone]);
    u.monochrome.value=this.settings.monochrome?1:0;
    u.seed.value=this.frame;
    this.updateImperfections();
    u.focus.value=this.camera.position.distanceTo(this.focusTarget || new THREE.Vector3(0,1,0));
    this.renderer.setRenderTarget(null);this.quad.render(this.renderer);
    this.compose();
  }

  updateImperfections(){
    const sample=imperfectionFrame(this.imperfections,this.frame),u=this.material.uniforms;
    u.imperfectionBlend.value=sample.blend;
    for(const [name,layer] of Object.entries(sample.layers)){
      const suffix=name[0].toUpperCase()+name.slice(1),texture=this.imperfectionTextures[name];
      u['tImperfection'+suffix].value=texture??null;
      u['imperfection'+suffix+'Opacity'].value=texture?layer.opacity:0;
      u['imperfection'+suffix+'Transform'].value.set(layer.angle,layer.scale,layer.flip,layer.variant);
      u['imperfection'+suffix+'Offset'].value.fromArray(layer.offset);
    }
    // Keep a few genuine marks on the photograph even when the person occupies
    // a narrow part of the render. This reuses the already-rendered mask.
    let minX=this.maskWidth,minY=this.maskHeight,maxX=-1,maxY=-1;
    if(this.settings.cutout&&this.pixels)for(let y=0;y<this.maskHeight;y++)for(let x=0;x<this.maskWidth;x++){
      if(this.pixels[(y*this.maskWidth+x)*4]<128)continue;
      minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
    }
    if(maxX>=minX&&maxY>=minY)u.imperfectionBounds.value.set(minX/this.maskWidth,minY/this.maskHeight,
      (maxX-minX+1)/this.maskWidth,(maxY-minY+1)/this.maskHeight);
    else u.imperfectionBounds.value.set(0,0,1,1);
  }

  resizeMask() {
    const requested=this.settings.edgeResolution??384;
    const height=[192,384,768,1024].includes(requested)?requested:384;
    const width=Math.max(32,Math.round(height*this.width/this.height));
    if(this.maskHeight===height&&this.maskWidth===width)return;
    this.maskHeight=height;this.maskWidth=width;
    this.mask.setSize(width,height);
    this.pixels=new Uint8Array(width*height*4);
  }

  renderMask() {
    this.resizeMask();
    const {scene,renderer}=this;
    const saved={background:scene.background,fog:scene.fog,material:scene.overrideMaterial};
    const visibility=scene.children.map(child=>[child,child.visible]);
    try {
      for(const child of scene.children)if(!this.subjects.includes(child))child.visible=false;
      scene.background=new THREE.Color(0);scene.fog=null;scene.overrideMaterial=this.maskMaterial;
      renderer.setRenderTarget(this.mask);renderer.render(scene,this.camera);
      renderer.readRenderTargetPixels(this.mask,0,0,this.maskWidth,this.maskHeight,this.pixels);
    } finally {
      scene.background=saved.background;scene.fog=saved.fog;scene.overrideMaterial=saved.material;
      for(const [child,visible] of visibility)child.visible=visible;
    }
  }

  compose() {
    const {ctx,width:w,height:h}=this;
    ctx.clearRect(0,0,w,h);
    const margin=this.settings.margin/700*this.maskHeight;
    let points=cutContour(this.pixels,this.maskWidth,this.maskHeight,margin,this.frame,this.settings.detail,this.settings.marginVariation,this.settings.detailVariation,this.settings.marginTemporal,this.settings.detailTemporal);
    points=points.map(([x,y])=>[x/this.maskWidth*w,y/this.maskHeight*h]);
    if(!this.settings.cutout)points=[[w*.08,h*.07],[w*.94,h*.08],[w*.92,h*.94],[w*.06,h*.92]];
    this.lastContour=points;
    if(points.length<3)return;
    ctx.save();
    ctx.translate(w/2,h/2);
    const weave=this.worldSpace?0:Math.sin(this.frame*4.7)*.0022;
    ctx.rotate(this.worldSpace?0:-.025+weave);
    ctx.translate(-w/2+(this.worldSpace?0:Math.sin(this.frame*2.3)*.7),-h/2+(this.worldSpace?0:Math.cos(this.frame*1.7)*.5));
    drawTornPrint(ctx,this.renderer.domElement,points,w,h,this.settings.edgeVariation,.75,this.frame,this.settings.edgeTemporal,
      this.edgeMotion.width(this.settings.edgeWidth,this.settings.edgeMotion),this.settings.edgeResolution);
    ctx.restore();
  }

  download() {
    const a=document.createElement('a');a.download=`courtyard-cutout-${String(this.frame).padStart(4,'0')}.png`;
    a.href=this.canvas.toDataURL('image/png');a.click();
  }
}
