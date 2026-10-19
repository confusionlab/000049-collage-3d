import test from 'node:test';
import assert from 'node:assert/strict';
import {arrangeAnimatorStates} from '../src/animator-graph.js';
import {normalizeAnimator} from '../src/animator.js';
test('arrangement stays valid and nonoverlapping for the full 128-state limit',()=>{
 for(const shape of ['chain','fan','disconnected']){
  const states=Array.from({length:128},(_,i)=>({id:`state-${i}`}));
  const transitions=shape==='disconnected'?[]:states.slice(1).map((s,i)=>({id:`edge-${i}`,from:shape==='chain'?states[i].id:states[0].id,to:s.id}));
  const model={version:2,initial:states[0].id,states,transitions,clips:[],parameters:[]},positions=arrangeAnimatorStates(model);
  assert.equal(new Set(positions.map(p=>`${p.x},${p.y}`)).size,128);
  assert.doesNotThrow(()=>normalizeAnimator({...model,states:positions},[{id:'default'}]));
 }
});
