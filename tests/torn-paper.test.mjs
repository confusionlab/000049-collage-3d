import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tornPaperEdge,drawTornPrint} from '../src/torn-paper.js';

const rectangle=[[20,30],[320,30],[320,230],[20,230]];
const width=p=>Math.hypot(p.outer[0]-p.inner[0],p.outer[1]-p.inner[1]);
const average=values=>values.reduce((a,b)=>a+b,0)/values.length;

test('straight runs have broader pulp than corners without becoming uniformly thick',()=>{
  const straight=[],corners=[];
  // Several placements prevent a lucky noise patch from deciding the result.
  for(const shift of [0,37,91,143]){
    const edge=tornPaperEdge(rectangle.map(([x,y])=>[x+shift,y+shift*.5]),1,1,1);
    edge.forEach((point,i)=>{
      const cornerDistance=Math.min(...[0,300,500,800,1000].map(c=>Math.abs(i-c)));
      if(cornerDistance<=5)corners.push(width(point));
      if(cornerDistance>=35)straight.push(width(point));
    });
  }
  assert.ok(average(straight)>average(corners)*3,'straight runs should be much more likely to expose broad pulp');
  assert.ok(straight.some(w=>w<.5),'some straight sections should remain clean');
  assert.ok(straight.some(w=>w>5),'some straight sections should peel broadly');
});

test('dense vertices and repeated vertices do not alter the tear',()=>{
  const dense=[];
  rectangle.forEach((a,i)=>{
    const b=rectangle[(i+1)%rectangle.length];
    for(let j=0;j<20;j++)dense.push([a[0]+(b[0]-a[0])*j/20,a[1]+(b[1]-a[1])*j/20]);
    dense.push(dense.at(-1));
  });
  const sparse=tornPaperEdge(rectangle,1,.85),sampled=tornPaperEdge(dense,1,.85);
  assert.equal(sampled.length,sparse.length);
  sampled.forEach((p,i)=>{
    for(const key of ['outer','inner','normal'])p[key].forEach((v,j)=>{
      assert.ok(Number.isFinite(v));
      assert.ok(Math.abs(v-sparse[i][key][j])<2e-6,`${key} should depend on the contour shape, not vertex density`);
    });
  });
});

test('corner bias and spatial texture scale with the print',()=>{
  const small=tornPaperEdge(rectangle,1,.85);
  const large=tornPaperEdge(rectangle.map(([x,y])=>[x*2,y*2]),2,.85);
  assert.equal(large.length,small.length);
  large.forEach((p,i)=>{
    for(const key of ['outer','inner'])p[key].forEach((v,j)=>assert.ok(Math.abs(v/2-small[i][key][j])<1e-8));
    assert.ok(Math.abs(p.roughness-small[i].roughness)<1e-10);
  });
});

test('zero spatial and temporal variation produces a constant nominal pulp width',()=>{
  const edge=tornPaperEdge(rectangle,1,0);
  edge.forEach(p=>{
    assert.equal(p.roughness,0);
    assert.ok(Math.abs(width(p)-2.2)<1e-8,'turning off both variation controls must leave an exactly constant base width');
  });
  assert.deepEqual(edge,tornPaperEdge(rectangle,1,0),'a paused tear is deterministic');
});

test('empty and collapsed contours do not generate invalid fiber coordinates',()=>{
  assert.deepEqual(tornPaperEdge([],1,1),[]);
  assert.deepEqual(tornPaperEdge([[1,1],[1,1],[1,1]],1,1),[]);
});

test('straight bias independently cleans corners while retaining straight patches',()=>{
  const unbiased=tornPaperEdge(rectangle,1,1,0),biased=tornPaperEdge(rectangle,1,1,1);
  const cornerIndices=[0,300,500,800];
  assert.ok(average(cornerIndices.map(i=>width(biased[i])))<average(cornerIndices.map(i=>width(unbiased[i])))*.2);
  for(const i of [100,400,650,900])assert.ok(Math.abs(width(biased[i])-width(unbiased[i]))<1e-8);
});

test('temporal variation is deterministic per exposure and optional',()=>{
  const fixed=tornPaperEdge(rectangle,1,.85,.75,1,0);
  assert.deepEqual(fixed,tornPaperEdge(rectangle,1,.85,.75,37,0),'zero temporal variation stays fixed across exposures');
  const animated=tornPaperEdge(rectangle,1,.85,.75,1,.8);
  assert.deepEqual(animated,tornPaperEdge(rectangle,1,.85,.75,1,.8),'the same exposure produces the same tear');
  const next=tornPaperEdge(rectangle,1,.85,.75,2,.8);
  assert.ok(average(animated.map((p,i)=>Math.abs(width(p)-width(next[i]))))>.2,'successive exposures vary exposed pulp');
  for(const p of next)assert.ok([...p.outer,...p.inner,...p.normal,p.roughness,p.random].every(Number.isFinite));
});

test('temporal edge variation works independently when spatial variation is zero',()=>{
  const first=tornPaperEdge(rectangle,1,0,1,1,1);
  const second=tornPaperEdge(rectangle,1,0,1,2,1);
  assert.ok(average(first.map((point,index)=>Math.abs(width(point)-width(second[index]))))>.2,
    'edge widths must change between exposures even with no fixed spatial variation');
  assert.deepEqual(first,tornPaperEdge(rectangle,1,0,1,1,1),'a paused exposure must stay identical');
  assert.deepEqual(tornPaperEdge(rectangle,1,0,1,1,0),tornPaperEdge(rectangle,1,0,1,2,0),
    'disabling temporal variation must remove frame dependence');
});

test('edge width scales the exposed paper and can remove it completely',()=>{
  const narrow=tornPaperEdge(rectangle,1,.8,.75,4,.6,1.1);
  const standard=tornPaperEdge(rectangle,1,.8,.75,4,.6,2.2);
  const wide=tornPaperEdge(rectangle,1,.8,.75,4,.6,4.4);
  assert.ok(Math.abs(average(narrow.map(width))*2-average(standard.map(width)))<1e-8);
  assert.ok(Math.abs(average(standard.map(width))*2-average(wide.map(width)))<1e-8,
    'doubling base edge width must double mean exposed pulp without changing its pattern');
  const zero=tornPaperEdge(rectangle,1,1,1,4,1,0);
  zero.forEach(point=>assert.deepEqual(point.inner,point.outer,'zero edge width cannot retain a hidden paper rim'));
});

test('drawing with zero edge width skips backing fill and all white fibers',t=>{
  const previous=globalThis.Path2D;
  globalThis.Path2D=class {moveTo(){}lineTo(){}closePath(){}};
  t.after(()=>{if(previous===undefined)delete globalThis.Path2D;else globalThis.Path2D=previous;});
  const calls=[];
  const ctx={save:()=>calls.push('save'),clip:()=>calls.push('clip'),drawImage:()=>calls.push('image'),restore:()=>calls.push('restore'),
    fill:()=>assert.fail('zero width cannot paint a white backing'),fillRect:()=>assert.fail('zero width cannot paint fiber flecks'),stroke:()=>assert.fail('zero width cannot draw stray white fibers')};
  drawTornPrint(ctx,{},rectangle,400,800,1,1,3,1,0);
  assert.deepEqual(calls,['save','clip','image','restore']);
});

test('edge resolution changes sampling density while preserving the nominal paper width',()=>{
  const base=tornPaperEdge(rectangle,1,0,.75,0,0,3.6,384);
  for(const resolution of [192,384,768,1024]) {
    const edge=tornPaperEdge(rectangle,1,0,.75,0,0,3.6,resolution);
    assert.equal(edge.length,Math.ceil(base.length*resolution/384),'sample count must follow the selected resolution');
    edge.forEach(point=>assert.ok(Math.abs(width(point)-3.6)<1e-8,'resolution must not inflate or shrink the paper rim'));
  }
});

test('matching physical points retain their tear pattern and corner bias at higher resolution',()=>{
  const base=tornPaperEdge(rectangle,1,.85,.9,3,.6,2.2,384);
  const detailed=tornPaperEdge(rectangle,1,.85,.9,3,.6,2.2,768);
  assert.equal(detailed.length,base.length*2);
  base.forEach((point,index)=>{
    const corresponding=detailed[index*2];
    for(const key of ['outer','inner','normal'])point[key].forEach((value,axis)=>{
      assert.ok(Math.abs(value-corresponding[key][axis])<1e-7,
        'higher sample density must preserve noise scale and physical normal/curvature spans');
    });
    assert.ok(Math.abs(point.roughness-corresponding.roughness)<1e-8);
  });
});
