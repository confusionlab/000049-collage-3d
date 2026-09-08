// Trace the actual silhouette, including concavities between limbs. Detail controls
// polygon simplification; margin expands the mask before tracing the paper edge.
export function cutContour(pixels,width,height,margin,seed=0,detail=.7,marginVariation=0,detailVariation=0,marginTemporal=0,detailTemporal=marginTemporal) {
  const distance=new Float32Array(width*height);
  distance.fill(width+height);
  let occupied=false;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
    if(pixels[((height-1-y)*width+x)*4]>100){distance[y*width+x]=0;occupied=true;}
  }
  if(!occupied)return [];
  // Two-pass chamfer distance keeps dilation inexpensive at capture resolution.
  const diagonal=Math.SQRT2;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
    const i=y*width+x;
    if(x)distance[i]=Math.min(distance[i],distance[i-1]+1);
    if(y)distance[i]=Math.min(distance[i],distance[i-width]+1);
    if(x&&y)distance[i]=Math.min(distance[i],distance[i-width-1]+diagonal);
    if(x+1<width&&y)distance[i]=Math.min(distance[i],distance[i-width+1]+diagonal);
  }
  for(let y=height-1;y>=0;y--)for(let x=width-1;x>=0;x--) {
    const i=y*width+x;
    if(x+1<width)distance[i]=Math.min(distance[i],distance[i+1]+1);
    if(y+1<height)distance[i]=Math.min(distance[i],distance[i+width]+1);
    if(x&&y+1<height)distance[i]=Math.min(distance[i],distance[i+width-1]+diagonal);
    if(x+1<width&&y+1<height)distance[i]=Math.min(distance[i],distance[i+width+1]+diagonal);
  }
  const radius=Math.max(0,margin);
  const marginAmount=Math.max(0,Math.min(1,marginVariation));
  // A legacy single temporal argument still drives both fields. Supplying the
  // final detail argument makes width jitter and simplification independent.
  const temporal=Math.max(0,Math.min(1,marginTemporal));
  const detailTime=Math.max(0,Math.min(1,detailTemporal));
  const offsetX=Math.sin(seed*127.1+19)*1700,offsetY=Math.sin(seed*311.7+43)*1700;
  const framePatch=(x,y)=>patch(x+offsetX,y+offsetY);
  const mask=new Uint8Array(width*height),scale=384/height;
  const spread=marginAmount*.95+temporal*.5;
  const minRadius=radius*Math.max(0,1-spread),maxRadius=radius*(1+spread);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
    const i=y*width+x,d=distance[i];
    if(d<=minRadius){mask[i]=1;continue;}
    if(d>maxRadius)continue;
    // Broad, fixed patches alternate close cuts and generous background pieces.
    // Multiplication preserves an exact zero margin at every variation setting.
    const jitter=temporal?temporal*(framePatch(x*scale,y*scale)-.5):0;
    const localRadius=radius*Math.max(0,1+marginAmount*.95*(patch(x*scale,y*scale)-.5)*2+jitter);
    mask[i]=d<=localRadius?1:0;
  }
  const filled=(x,y)=>x>=0&&y>=0&&x<width&&y<height&&mask[y*width+x];
  const edges=new Map(),stride=width+1;
  const add=(x,y,nx,ny)=>{
    const key=y*stride+x;
    if(!edges.has(key))edges.set(key,[]);
    edges.get(key).push(ny*stride+nx);
  };
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(filled(x,y)) {
    if(!filled(x,y-1))add(x,y,x+1,y);
    if(!filled(x+1,y))add(x+1,y,x+1,y+1);
    if(!filled(x,y+1))add(x+1,y+1,x,y+1);
    if(!filled(x-1,y))add(x,y+1,x,y);
  }
  // Keep the largest outer loop: the photograph stays one connected paper piece.
  let contour=[],largestArea=0;
  while(edges.size) {
    const start=edges.keys().next().value,loop=[];
    let key=start;
    do {
      loop.push([key%stride,Math.floor(key/stride)]);
      const outgoing=edges.get(key);
      if(!outgoing)break;
      const next=outgoing.pop();
      if(!outgoing.length)edges.delete(key);
      key=next;
    } while(key!==start);
    let area=0;
    for(let i=0;i<loop.length;i++) {
      const a=loop[i],b=loop[(i+1)%loop.length];area+=a[0]*b[1]-b[0]*a[1];
    }
    if(area>largestArea){largestArea=area;contour=loop;}
  }
  if(contour.length<3)return [];
  // Split the closed loop into two open arcs before Douglas–Peucker reduction.
  let opposite=1,farthest=0;
  for(let i=1;i<contour.length;i++) {
    const d=(contour[i][0]-contour[0][0])**2+(contour[i][1]-contour[0][1])**2;
    if(d>farthest){farthest=d;opposite=i;}
  }
  const amount=Math.max(0,Math.min(1,detail));
  const detailAmount=Math.max(0,Math.min(1,detailVariation));
  const tolerance=p=>{
    const jitter=detailTime?detailTime*.6*(framePatch(p[0]*scale+317,p[1]*scale+211)-.5):0;
    const local=Math.max(0,Math.min(1,amount+detailAmount*(patch(p[0]*scale+173,p[1]*scale+89)-.5)+jitter));
    return (.35+9*(1-local)**2)*height/384;
  };
  const cutsSubject=(points,first,last)=>{
    const a=points[first],b=points[last],dx=b[0]-a[0],dy=b[1]-a[1];
    let minX=width,minY=height,maxX=0,maxY=0,outside=0;
    for(let i=first;i<=last;i++){
      const p=points[i];minX=Math.min(minX,p[0]);maxX=Math.max(maxX,p[0]);minY=Math.min(minY,p[1]);maxY=Math.max(maxY,p[1]);
      outside=Math.max(outside,-(dx*(p[1]-a[1])-dy*(p[0]-a[0])));
    }
    if(outside<1e-8)return false;
    // Only an inward shortcut can remove the figure. Keep its bend whenever
    // occupied pixel centers lie in the strip that this chord would discard.
    for(let y=Math.max(0,Math.floor(minY));y<Math.min(height,Math.ceil(maxY));y++)for(let x=Math.max(0,Math.floor(minX));x<Math.min(width,Math.ceil(maxX));x++){
      if(distance[y*width+x]!==0)continue;
      const side=dx*(y+.5-a[1])-dy*(x+.5-a[0]);
      if(side<=1e-8&&side>=-outside-1e-8)return true;
    }
    return false;
  };
  return [...simplify(contour.slice(0,opposite+1),tolerance,cutsSubject).slice(0,-1),
    ...simplify([...contour.slice(opposite),contour[0]],tolerance,cutsSubject).slice(0,-1)];
}

function simplify(points,tolerance,cutsSubject) {
  if(points.length<=2)return points;
  const keep=new Uint8Array(points.length);keep[0]=keep[points.length-1]=1;
  const limits=points.map(p=>tolerance(p)**2);
  const stack=[[0,points.length-1]];
  while(stack.length) {
    const [first,last]=stack.pop(),a=points[first],b=points[last];
    const dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy;
    let farthest=0,index=-1;
    for(let i=first+1;i<last;i++) {
      const p=points[i],t=length?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length)):0;
      const d=((p[0]-a[0]-t*dx)**2+(p[1]-a[1]-t*dy)**2)/limits[i];
      if(d>farthest){farthest=d;index=i;}
    }
    if(index>=0&&(farthest>1||cutsSubject(points,first,last))){keep[index]=1;stack.push([first,index],[index,last]);}
  }
  return points.filter((_,i)=>keep[i]);
}

function patch(x,y) {
  x=x*.027+11.7;y=y*.027+4.3;
  const hash=(a,b)=>{const n=Math.sin(a*127.1+b*311.7)*43758.5453;return n-Math.floor(n);};
  const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
  const u=fx*fx*(3-2*fx),v=fy*fy*(3-2*fy);
  const n=(hash(ix,iy)*(1-u)+hash(ix+1,iy)*u)*(1-v)+(hash(ix,iy+1)*(1-u)+hash(ix+1,iy+1)*u)*v;
  const p=Math.max(0,Math.min(1,(n-.2)/.6));
  return p*p*(3-2*p);
}

export class CaptureCadence {
  constructor(fps=6) {this.fps=fps;this.accumulator=0;this.frame=0;this.initial=true;this.elapsed=0;}
  tick(dt) {
    const delta=Math.min(Math.max(dt,0),.25);
    this.accumulator+=delta;this.elapsed+=delta;
    if(this.fps<=0&&!this.initial)return null;
    if(this.initial||this.accumulator>=1/this.fps) {
      const elapsed=this.elapsed;
      this.elapsed=0;this.accumulator=this.fps>0?this.accumulator%(1/this.fps):0;this.initial=false;this.frame++;
      return elapsed;
    }
    return null;
  }
}
