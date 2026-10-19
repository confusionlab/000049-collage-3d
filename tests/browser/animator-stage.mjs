import assert from 'node:assert/strict';
import {createClip,normalizeAnimator} from '../../src/animator.js';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,args:['--enable-unsafe-swiftshader'],...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const clip=createClip('rise','Rise');clip.channels=['position'];clip.keys[1].x=1;clip.duration=.5;
 const layer={id:'object',name:'Animated object',src:'/images/park-collage-landscape.png',x:0,z:0,width:2,rotation:0};
 layer.behavior=normalizeAnimator({version:2,initial:'idle',clips:[clip],states:[{id:'idle',name:'Idle'},{id:'rise',name:'Rise',clip:'rise'},{id:'hold',name:'Hold',hold:true}],parameters:[{id:'active',name:'Active',type:'boolean',default:false},{id:'go',name:'Go',type:'trigger'}],transitions:[{id:'start',from:'idle',to:'rise',duration:.1,conditions:[{parameter:'active',operator:'==',value:true}]},{id:'stop',from:'rise',to:'hold',exitTime:1,duration:0,conditions:[{parameter:'go',operator:'fired'}]}]},[{id:'default'}]);
 const world={version:1,images:[layer],attention:[],spawn:{x:0,z:0}};
 await page.route('**/api/world',route=>route.fulfill({json:world}));
 await page.addInitScript(()=>{const draw=CanvasRenderingContext2D.prototype.drawImage;CanvasRenderingContext2D.prototype.drawImage=function(image,...args){if(this.canvas.classList.contains('world-layer')&&image.src?.includes('park-collage-landscape')){window.stageDrawX=this.getTransform().e;window.stageDrawCount=(window.stageDrawCount||0)+1;}return draw.call(this,image,...args);};});
 await page.goto('http://127.0.0.1:5173/stage.html');await page.waitForFunction(()=>window.collageAnimation?.list().some(o=>o.id==='object'),{timeout:30000});
 await page.locator('#inspector-tab-scene').click();await page.locator('.animation-runtime').waitFor();await page.waitForFunction(()=>window.stageDrawCount>2);
 const before=await page.evaluate(()=>window.stageDrawX);await page.locator('.runtime-input input[data-name="Active"]').check();await page.locator('.runtime-input button[data-name="Go"]').click();
 await page.waitForFunction(()=>window.collageAnimation.status('object').state==='hold');
 await page.waitForFunction(x=>Math.abs(window.stageDrawX-x)>10,before);
 const result=await page.evaluate(()=>({status:window.collageAnimation.status('object'),x:window.stageDrawX}));assert.equal(result.status.pose.x,1);assert.equal(result.status.values.Go,false);assert.ok(Math.abs(result.x-before)>10,'Flat Stage actually renders motion');
 await page.locator('.runtime-reset').click();await page.waitForFunction(()=>window.collageAnimation.status('object').state==='idle');assert.equal(await page.evaluate(()=>window.collageAnimation.get('object','Active')),false);
 // The perspective renderer exposes and uses the same controller API.
 await page.goto('http://127.0.0.1:5173/stage.html?world=3d');await page.waitForFunction(()=>window.collageAnimation?.list().some(o=>o.id==='object'),{timeout:30000});
 await page.evaluate(()=>{window.collageAnimation.set('object','Active',true);window.collageAnimation.fire('object','Go');});await page.waitForFunction(()=>window.collageAnimation.status('object').state==='hold');assert.equal(await page.evaluate(()=>window.collageAnimation.status('object').pose.x),1);
 assert.deepEqual(errors,[]);console.log('PASS: flat Stage visibly animates; Scene inspector drives variables/triggers; consumed triggers and reset; perspective Stage uses the same controller.');
}finally{await browser.close();}
