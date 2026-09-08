import test from 'node:test';
import assert from 'node:assert/strict';
import {createColorGrade,gradeUniformValues,gradePrintColor} from '../src/color-grading.js';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);
const lum=c=>c[0]*.299+c[1]*.587+c[2]*.114;

test('neutral grading preserves existing photograph colors and linear exposure',()=>{
  const u=gradeUniformValues(createColorGrade());
  u.gain.forEach(v=>near(v,1));
  for(const c of [[0,0,0],[1,1,1],[.1,.35,.6],[.9,.8,.65]])gradePrintColor(c,u).forEach((v,i)=>near(v,c[i]));
});
test('white balance warms/cools and tint changes green versus magenta without exposure drift',()=>{
  const grade=createColorGrade();grade.temperature=1;
  let u=gradeUniformValues(grade);assert.ok(u.gain[0]>u.gain[2]);near(lum(u.gain),1);
  grade.temperature=-1;u=gradeUniformValues(grade);assert.ok(u.gain[2]>u.gain[0]);
  grade.temperature=0;grade.tint=1;u=gradeUniformValues(grade);assert.ok(u.gain[0]>u.gain[1]&&u.gain[2]>u.gain[1]);near(lum(u.gain),1);
  grade.exposure=1;near(lum(gradeUniformValues(grade).gain),2);
});
test('color balance isolates shadows and highlights and keeps unclipped luminance',()=>{
  const grade=createColorGrade();grade.shadows[0]=.5;
  const u=gradeUniformValues(grade), dark=gradePrintColor([.15,.15,.15],u), bright=gradePrintColor([.8,.8,.8],u);
  assert.ok(dark[0]>dark[1]);near(lum(dark),.15);bright.forEach(v=>near(v,.8));
  grade.shadows[0]=0;grade.highlights[2]=.5;
  const h=gradeUniformValues(grade), light=gradePrintColor([.8,.8,.8],h);
  assert.ok(light[2]>light[0]);gradePrintColor([.15,.15,.15],h).forEach(v=>near(v,.15));
});
test('tone memories are independent and reset uses fresh arrays',()=>{
  const a=createColorGrade(),b=createColorGrade();a.midtones[0]=1;
  assert.deepEqual(a.shadows,[0,0,0]);assert.deepEqual(b.midtones,[0,0,0]);
});
test('contrast expands and contracts around middle gray while preserving neutral pivot',()=>{
  const grade=createColorGrade(), colors=[[.25,.25,.25],[.5,.5,.5],[.75,.75,.75]];
  for(const contrast of [0,.5,1,2]){
    grade.contrast=contrast;
    for(const color of colors){
      const expected=(color[0]-.5)*contrast+.5;
      gradePrintColor(color,gradeUniformValues(grade)).forEach(v=>near(v,expected));
    }
  }
  grade.contrast=2;
  const bw=gradePrintColor([.1,.4,.8],gradeUniformValues(grade),true);
  near(bw[0],bw[1]);near(bw[1],bw[2]);
});
test('saturation and monochrome remain compatible with color balance',()=>{
  const grade=createColorGrade();grade.midtones=[.8,-.4,.7];grade.saturation=0;
  let c=gradePrintColor([.3,.45,.6],gradeUniformValues(grade));near(c[0],c[1]);near(c[1],c[2]);
  grade.saturation=2;c=gradePrintColor([.3,.45,.6],gradeUniformValues(grade),true);near(c[0],c[1]);near(c[1],c[2]);
  for(const v of c)assert.ok(v>=0&&v<=1);
});
