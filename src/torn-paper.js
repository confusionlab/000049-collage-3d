// The print and backing have separate torn boundaries: exposed pulp varies in
// width instead of reading as a uniform sticker stroke. Spatial noise stays fixed
// unless exposure-to-exposure variation is explicitly enabled.
export function tornPaperEdge(points,scale=1,variation=.75,straightBias=.75,seed=0,temporalVariation=0,edgeWidth=2.2,resolution=384) {
  const amount=Math.max(0,Math.min(1,variation));
  const curvatureBias=Math.max(0,Math.min(1,straightBias));
  const temporal=Math.max(0,Math.min(1,temporalVariation));
  const variability=Math.max(amount,temporal);
  const widthScale=Math.max(0,Number.isFinite(edgeWidth)?edgeWidth:2.2)/2.2;
  const shiftX=hash(seed+71,103)*521,shiftY=hash(seed+193,47)*521;
  const field=(x,y)=>temporal?noise(x,y)*(1-temporal)+noise(x+shiftX,y+shiftY)*temporal:noise(x,y);
  const fiber=(x,y)=>temporal?hash(x,y)*(1-temporal)+hash(x+shiftX,y+shiftY)*temporal:hash(x,y);
  const lengths=points.map((p,i)=>Math.hypot(p[0]-points[(i+1)%points.length][0],p[1]-points[(i+1)%points.length][1]));
  const perimeter=lengths.reduce((a,b)=>a+b,0);
  if(perimeter<1e-8)return [];
  const density=Math.max(192,Math.min(1024,Number.isFinite(resolution)?resolution:384))/384;
  const baseCount=Math.max(3,Math.ceil(perimeter/Math.max(.75,scale)));
  const count=Math.max(3,Math.ceil(baseCount*density));
  const normalSpan=2*perimeter/baseCount;
  const samples=[];
  let segment=0,start=0;
  for(let i=0;i<count;i++) {
    const distance=i/count*perimeter;
    while(segment<points.length-1&&distance>start+lengths[segment])start+=lengths[segment++];
    const a=points[segment],b=points[(segment+1)%points.length],t=(distance-start)/(lengths[segment]||1);
    samples.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);
  }
  // Measure bends over physical arc lengths, not input vertices: a densely
  // sampled contour should tear just like the same shape with fewer points.
  const arcStep=perimeter/count;
  const along=(index,distance)=>{
    const position=((index+distance/arcStep)%count+count)%count;
    const first=Math.floor(position),t=position-first;
    const a=samples[first],b=samples[(first+1)%count];
    return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
  };
  const straightnessAt=(p,index)=>{
    let bend=0;
    for(const [radius,weight] of [[6,.5],[14,.3],[26,.2]]){
      const distance=Math.min(radius*scale,perimeter/8);
      const before=along(index,-distance),after=along(index,distance);
      const ax=p[0]-before[0],ay=p[1]-before[1],bx=after[0]-p[0],by=after[1]-p[1];
      const length=Math.hypot(ax,ay)*Math.hypot(bx,by);
      const cosine=length?Math.max(-1,Math.min(1,(ax*bx+ay*by)/length)):1;
      bend+=weight*(1-cosine);
    }
    return Math.exp(-6*bend);
  };
  let area=0;
  for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length];area+=a[0]*b[1]-b[0]*a[1];}
  const direction=area>=0?1:-1;
  return samples.map((p,i)=>{
    // Resolution changes sample density, never the physical smoothing distance
    // used for normals or the broader bend/straightness measurements below.
    const prev=along(i,-normalSpan),next=along(i,normalSpan);
    const length=Math.hypot(next[0]-prev[0],next[1]-prev[1])||1;
    const nx=(next[1]-prev[1])/length*direction,ny=-(next[0]-prev[0])/length*direction;
    const x=p[0]/scale,y=p[1]/scale;
    const broad=field(x*.075,y*.075),medium=field(x*.32+31,y*.32+17),fine=fiber(x*2.1,y*2.1);
    // Broad patches make clean stretches alternate with peeled, fibrous sections.
    const patchInput=Math.max(0,Math.min(1,(field(x*.023+7,y*.023+41)-.3)/.4));
    const patch=patchInput*patchInput*(3-2*patchInput);
    // Corners tend to break cleanly; straight runs can peel a broader strip of
    // pulp. The existing patches still leave some straight stretches clean.
    const straightness=variability&&curvatureBias?1-curvatureBias+curvatureBias*straightnessAt(p,i):1;
    const roughness=variability*(.12+patch*(.12+.88*straightness));
    const offset=((broad-.5)*3.5+(medium-.5)*1.7)*roughness;
    const pulp=(1-variability)*2.2+variability*(.18+12*patch*patch*(.8+.4*medium)*(.06+.94*straightness));
    const outerOffset=(offset+pulp*.8+(fine-.5)*roughness)*scale*widthScale;
    const innerOffset=(offset-pulp*.2)*scale*widthScale;
    return {outer:[p[0]+nx*outerOffset,p[1]+ny*outerOffset],inner:[p[0]+nx*innerOffset,p[1]+ny*innerOffset],normal:[nx,ny],roughness,random:fiber(x+103,y+37)};
  });
}

function hash(x,y){const n=Math.sin(x*127.1+y*311.7)*43758.5453;return n-Math.floor(n);}
function noise(x,y){
  const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
  const u=fx*fx*(3-2*fx),v=fy*fy*(3-2*fy);
  return (hash(ix,iy)*(1-u)+hash(ix+1,iy)*u)*(1-v)+(hash(ix,iy+1)*(1-u)+hash(ix+1,iy+1)*u)*v;
}

export function drawTornPrint(ctx,image,points,width,height,variation=.75,straightBias=.75,seed=0,temporalVariation=0,edgeWidth=2.2,resolution=384) {
  const widthScale=Math.max(0,Number.isFinite(edgeWidth)?edgeWidth:2.2)/2.2;
  const scale=height/800,edge=tornPaperEdge(points,scale,variation,straightBias,seed,temporalVariation,edgeWidth,resolution);
  if(edge.length<3)return;
  const pathFor=key=>{
    const path=new Path2D();path.moveTo(...edge[0][key]);
    for(const point of edge.slice(1))path.lineTo(...point[key]);path.closePath();return path;
  };
  const outer=pathFor('outer'),inner=pathFor('inner');
  if(widthScale===0) {
    // No backing fill or fibers: even antialiasing must not reveal a white rim.
    ctx.save();ctx.clip(inner);ctx.drawImage(image,0,0,width,height);ctx.restore();return;
  }
  ctx.shadowColor='rgba(48,35,23,.25)';ctx.shadowBlur=height*.014;ctx.shadowOffsetX=2;ctx.shadowOffsetY=5;
  ctx.fillStyle='#eeeade';ctx.fill(outer);ctx.shadowColor='transparent';
  ctx.save();ctx.clip(inner);ctx.drawImage(image,0,0,width,height);ctx.restore();
  // Mottled exposed fibers sit only in the narrow strip between backing and ink.
  ctx.save();ctx.clip(outer);
  for(const p of edge) {
    const t=p.random,x=p.outer[0]*(1-t)+p.inner[0]*t,y=p.outer[1]*(1-t)+p.inner[1]*t;
    ctx.fillStyle=t>.48?'rgba(255,253,241,.48)':'rgba(104,95,77,.17)';
    ctx.fillRect(x,y,scale*(.4+t),scale*(.35+t*.55));
  }
  ctx.restore();
  // Sparse hairline fibers protrude beyond the tear, with occasional longer wisps.
  ctx.lineCap='round';
  for(const p of edge)if(p.random>1-.24*p.roughness) {
    const [x,y]=p.outer,[nx,ny]=p.normal,r=p.random;
    const length=(.6+Math.pow(Math.max(0,(r-.79)/.21),3)*3.5)*scale*p.roughness*widthScale;
    const bend=(r-.89)*8*scale*widthScale;
    ctx.strokeStyle=r>.94?'rgba(255,253,243,.7)':'rgba(233,229,213,.5)';ctx.lineWidth=(.25+r*.25)*scale*Math.min(1,widthScale);
    ctx.beginPath();ctx.moveTo(x-nx*scale*widthScale,y-ny*scale*widthScale);
    ctx.quadraticCurveTo(x+nx*length*.45-ny*bend,y+ny*length*.45+nx*bend,x+nx*length-ny*bend*.5,y+ny*length+nx*bend*.5);ctx.stroke();
  }
}
