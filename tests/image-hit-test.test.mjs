import test from 'node:test';
import assert from 'node:assert/strict';
import {createCanvas} from '@napi-rs/canvas';
import {imageHit} from '../src/image-hit-test.js';
globalThis.OffscreenCanvas=class{constructor(w,h){return createCanvas(w,h);}};
const source=()=>{const canvas=createCanvas(100,100),ctx=canvas.getContext('2d');ctx.fillStyle='#cc2222';ctx.fillRect(0,0,100,100);ctx.clearRect(30,30,40,40);return canvas;};
const cutout={enabled:true,paths:[[[.1,.1],[.9,.1],[.9,.9],[.1,.9]]],margin:0,marginVariation:0,detail:1,detailVariation:0,edgeWidth:5,edgeVariation:0,edgeStraightBias:0,resolution:192};
test('PNG alpha selects opaque pixels and passes through holes and exterior pixels',()=>{
 const image=source();assert.equal(imageHit(image,.5,.5),false);assert.equal(imageHit(image,.1,.1),true);
 assert.equal(imageHit(image,-.1,.5),false);assert.equal(imageHit(image,1,.5),false);
});
test('Keep/Hole masks and changes in edge direction use the current finished alpha',()=>{
 const image=source();
 assert.equal(imageHit(image,.01,.01,cutout),false);assert.equal(imageHit(image,.2,.2,cutout),true);
 assert.equal(imageHit(image,.5,.5,cutout),false);
 assert.equal(imageHit(image,.05,.05,{...cutout,mode:'hole',edgeWidth:0}),true);
 assert.equal(imageHit(image,.2,.2,{...cutout,mode:'hole',edgeWidth:0}),false);
 const opaque=createCanvas(100,100);opaque.getContext('2d').fillRect(0,0,100,100);
 const edge={...cutout,paths:[],edgeDirection:'outward'};
 assert.equal(imageHit(opaque,-.025,.5,edge),true,'visible outward paper rim is selectable');
 assert.equal(imageHit(opaque,-.025,.5,{...edge,edgeDirection:'inward'}),false);
});
