import {createClip,normalizeAnimator} from '../src/animator.js';

// A self-contained example controller; it reuses the source bird's imported media.
export function createBirdDemo(source) {
 const bird=structuredClone(source);Object.assign(bird,{id:'bird-flight-showcase',name:'Bird · Animation demo',x:-3.3,z:-.6,width:1.4,rotation:0});
 bird.states=bird.states.filter(s=>['default','flight'].includes(s.id));bird.states.find(s=>s.id==='flight').media.fps=12;bird.states.find(s=>s.id==='flight').name='Wingbeats';
 const clips=[],states=[],parameters=[],transitions=[];
 const key=(t,x=0,z=0,rotation=0,scale=1,opacity=1)=>({t,x,z,rotation:rotation*Math.PI/180,scale,opacity});
 function clip(id,name,duration,loop,keys,position,{relative=false,media='flight'}={}) {
  const c={...createClip(`bird-${id}`,name),duration,loop,easing:'linear',path:'bezier',channels:['position','rotation','scale','opacity'],keys};
  for(let i=0;i<keys.length;i++) {
   const a=keys[Math.max(0,i-1)],b=keys[Math.min(keys.length-1,i+1)];
   let dx=(b.x-a.x)/6,dz=(b.z-a.z)/6;
   if(['loop','pingpong'].includes(loop)&&(i===0||i===keys.length-1)){dx=(keys[1].x-keys.at(-2).x)/6;dz=(keys[1].z-keys.at(-2).z)/6;}
   keys[i].in={x:-dx,z:-dz};keys[i].out={x:dx,z:dz};
  }
  clips.push(c);states.push({id,name,clip:c.id,mediaState:media,speed:1,loop:'clip',hold:false,relative,...position});
 }
 const air=()=>key(0,.6,-.7,-8),endAir=()=>({...air(),t:1});
 clip('hover','Hover',1.8,'pingpong',[key(0),key(.25,0,-.035,-2,1.02),key(.5,0,0,0),key(.75,0,.035,2,.985),key(1)],{x:0,y:0});
 clip('takeoff','Take off',1.3,'once',[key(0),key(.22,-.08,.10,7,.94),key(.55,.12,-.38,-15,1.06),endAir()],{x:310,y:0});
 clip('cruise','Cruise',4.8,'loop',[air(),key(.25,2,-1.35,-13,.9,.95),key(.5,3.5,-.7,9,.82,.9),key(.75,2,.25,12,.95),endAir()],{x:620,y:0});
 clip('swoop','Swoop',2.2,'once',[air(),key(.22,1.7,-1.9,-28,.75,.86),key(.5,3.8,-.3,22,1.12),key(.76,1.7,.55,18,1.07),endAir()],{x:620,y:170});
 clip('land','Land',1.5,'once',[air(),key(.35,.35,-.25,9,1.04),key(.75,0,.08,-3,.95),key(1)],{x:310,y:170});
 clip('fade','Fade out',.85,'once',[key(0),key(.45,0,-.12,-8,.9,.65),key(1,0,-.4,-14,.65,0)],{x:0,y:340},{relative:true});
 clip('hidden','Hidden',1,'once',[key(0,0,0,0,1,0),key(1,0,0,0,1,0)],{x:310,y:340},{relative:true,media:'default'});
 clip('appear','Appear',1,'once',[key(0,0,.25,8,.65,0),key(.65,0,-.05,-3,1.05,.9),key(1)],{x:620,y:340});
 for(const [id,name,type,value] of [['auto','Auto pilot','boolean',true],['wind','Wind','number',0],['mode','Flight mode','integer',0],...['Take off','Swoop','Land','Hide','Show','Stop'].map(name=>[name.toLowerCase().replace(' ','-'),name,'trigger',false])])parameters.push({id:`bird-input-${id}`,name,type,default:value});
 const condition=(id,operator,value)=>({parameter:`bird-input-${id}`,operator,value});
 const fired=id=>condition(id,'fired',true),auto=condition('auto','==',true);
 function route(id,from,to,options={}) {transitions.push({id:`bird-route-${id}`,name:id.replaceAll('-',' '),from,to,event:'always',conditions:[],exitTime:null,duration:.18,offset:0,interruptible:true,self:false,enabled:true,radius:1.4,delay:1.8,signal:'',emit:'',...options});}
 // Intentional priority: stop/hide/manual commands win over automatic flight.
 route('stop','*','$exit',{conditions:[fired('stop')],duration:0});
 route('hide','*','fade',{conditions:[fired('hide')],duration:.08});
 route('show','hidden','appear',{conditions:[fired('show')],duration:0});
 route('show-event','hidden','appear',{event:'signal',signal:'bird.show',duration:0});
 route('fade-complete','fade','hidden',{exitTime:1,duration:0});
 route('appear-complete','appear','hover',{exitTime:1,duration:.08});
 for(const from of ['hover','land'])route(`takeoff-${from}`,from,'takeoff',{conditions:[fired('take-off')]});
 for(const from of ['takeoff','cruise','swoop'])route(`land-${from}`,from,'land',{conditions:[fired('land')],duration:.3});
 route('swoop-command','cruise','swoop',{conditions:[fired('swoop')],duration:.25});
 route('wind-gust','cruise','swoop',{conditions:[condition('wind','>=',.6)],exitTime:.25,duration:.3});
 route('acrobatics','cruise','swoop',{conditions:[condition('mode','==',1)],exitTime:1});
 route('auto-takeoff','hover','takeoff',{event:'timer',delay:1.8,conditions:[auto]});
 route('click-takeoff','hover','takeoff',{event:'interact',radius:2});
 route('nearby-takeoff','hover','takeoff',{event:'proximity.enter',radius:1.2});
 route('flight-started','takeoff','cruise',{exitTime:1,emit:'bird.flying'});
 route('swoop-complete','swoop','cruise',{exitTime:1});
 route('auto-land','cruise','land',{exitTime:2,conditions:[auto,condition('mode','==',0),condition('wind','<',.6)]});
 route('touchdown','land','hover',{exitTime:1,duration:.12,emit:'bird.landed'});
 bird.behavior=normalizeAnimator({version:2,enabled:true,initial:'hover',clips,states,parameters,transitions},bird.states);
 return bird;
}
