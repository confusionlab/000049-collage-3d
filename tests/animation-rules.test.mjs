import test from 'node:test';
import assert from 'node:assert/strict';
import {transitionMode, configureTransition, transitionText, newParameter} from '../src/animation-rules.js';
import {Animator, createClip, normalizeAnimator} from '../src/animator.js';
const transition=()=>({id:'next',from:'idle',to:'rise',event:'always',exitTime:1,conditions:[],duration:0});
test('choosing a trigger removes implicit exit gating and responds before an animation ends',()=>{
 const parameters=[],go=newParameter(parameters,'trigger','Go'),t=transition();configureTransition(t,'trigger',go);
 const idle=createClip('idle-clip','Idle'),rise=createClip('rise-clip','Rise');idle.duration=10;rise.channels=['position'];rise.keys[1].x=2;
 const runtime=new Animator({x:0,z:0,behavior:normalizeAnimator({version:2,initial:'idle',clips:[idle,rise],states:[{id:'idle',name:'Idle',clip:idle.id},{id:'rise',name:'Rise',clip:rise.id}],parameters,transitions:[t]},[{id:'default'}])});
 runtime.update(.01);assert.equal(runtime.stateId,'idle');runtime.fire(go.id);runtime.update(.01);assert.equal(runtime.stateId,'rise');assert.equal(runtime.values[go.id],false);
});
test('switching rule modes clears incompatible conditions while preserving blend and route',()=>{
 const t=transition(),p={id:'go',name:'Go',type:'trigger'};configureTransition(t,'trigger',p);assert.equal(transitionMode(t,[p]),'trigger');assert.equal(transitionText(t,[p]),'On Go');
 configureTransition(t,'finish');assert.deepEqual(t.conditions,[]);assert.equal(t.exitTime,1);assert.equal(t.from,'idle');assert.equal(t.to,'rise');assert.equal(t.duration,0);assert.equal(transitionText(t,[]),'After animation ends');
 configureTransition(t,'interact');assert.equal(t.exitTime,null);assert.equal(t.event,'interact');assert.equal(transitionText(t,[]),'On click');
});
test('rule summaries disclose extra timing, multiple conditions and inverted booleans',()=>{
 const parameters=[{id:'on',name:'Active',type:'boolean'},{id:'go',name:'Go',type:'trigger'}],t=transition();t.conditions=[{parameter:'on',operator:'!=',value:false},{parameter:'go',operator:'fired'}];
 assert.equal(transitionMode(t,parameters),'condition');assert.equal(transitionText(t,parameters),'Active is on · On Go · After animation ends');
});
test('new inputs get unique names and missing parameters cannot create unconditional rules',()=>{
 const parameters=[];newParameter(parameters,'boolean','Active');assert.equal(newParameter(parameters,'boolean','Active').name,'Active 2');assert.equal(parameters[0].default,false);
 const t=transition();assert.throws(()=>configureTransition(t,'trigger'));assert.equal(t.exitTime,1);assert.deepEqual(t.conditions,[]);
});
