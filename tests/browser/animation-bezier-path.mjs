import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 let saved={version:1,images:[{id:'path-test',name:'Bézier path test',src:'/images/park-collage-landscape.png',x:0,z:0,width:1,rotation:0,behavior:{enabled:true,initial:'default',transitions:[{id:'flight',name:'Flight',from:'default',to:'default',event:'interact',duration:1,channels:['position'],path:'smooth',keys:[{t:0,x:0,z:0},{t:1,x:4,z:0}]}]}}],attention:[],spawn:{x:4,z:3}};
 await page.route('**/api/world',async route=>{if(route.request().method()==='PUT')saved=route.request().postDataJSON();await route.fulfill({json:saved});});
 await page.addInitScript(()=>{const proto=CanvasRenderingContext2D.prototype,move=proto.moveTo,curve=proto.bezierCurveTo,draw=proto.drawImage;proto.moveTo=function(x,y){this.lastPathMove=[x,y];return move.call(this,x,y);};proto.bezierCurveTo=function(...args){if(this.canvas.id==='editor-canvas')window.pathTrace={start:this.lastPathMove,curve:args};return curve.apply(this,args);};proto.drawImage=function(image,...args){if(this.canvas.id==='editor-canvas'&&image.src?.includes('park-collage')){const m=this.getTransform();window.imageXY={x:m.e,y:m.f};}return draw.call(this,image,...args);};});
 await page.goto(process.env.TEST_URL||'http://127.0.0.1:5173/');const editor=page.frameLocator('#panel-world iframe');
 async function selectObject(){await editor.locator('#layers .layer').first().waitFor({state:'attached'});await editor.locator('#world-tab-layers').click();await editor.locator('#layers .layer').first().click();await editor.locator('#world-tab-attrib').click();await editor.locator('#behavior-edit').click();await page.waitForTimeout(80);}
 await selectObject();let frame=page.frames().find(f=>f.url().includes('/editor.html'));
 const trace=()=>frame.evaluate(()=>window.pathTrace);
 let shape=await trace();assert.ok(shape,'Path must be visible before entering path-edit mode');
 const canvas=await editor.locator('#editor-canvas').boundingBox();
 const drag=async(from,to)=>{await page.mouse.move(canvas.x+from[0],canvas.y+from[1]);await page.mouse.down();await page.mouse.move(canvas.x+to[0],canvas.y+to[1],{steps:8});await page.mouse.up();await page.waitForTimeout(80);};
 const persist=()=>page.waitForTimeout(750),keys=()=>saved.images[0].behavior.clips[0].keys;
 await editor.locator('#behavior-path').click();assert.equal(await editor.locator('#transition-path').inputValue(),'bezier');
 shape=await trace();await drag(shape.curve.slice(0,2),[shape.curve[0],shape.curve[1]-70]);await persist();assert.ok(keys()[0].out.z<-.1,'Outgoing handle must save its curve offset');
 shape=await trace();await page.mouse.click(canvas.x+shape.curve[4],canvas.y+shape.curve[5]);await page.waitForTimeout(60);assert.equal(await editor.locator('#behavior-key').inputValue(),'1');
 shape=await trace();await drag(shape.curve.slice(2,4),[shape.curve[2],shape.curve[3]-90]);await persist();assert.ok(keys()[1].in.z<-.1,'Incoming handle must save its curve offset');
 shape=await trace();const midpoint=[.125*shape.start[0]+.375*shape.curve[0]+.375*shape.curve[2]+.125*shape.curve[4],.125*shape.start[1]+.375*shape.curve[1]+.375*shape.curve[3]+.125*shape.curve[5]];
 const before=structuredClone(keys());await drag(midpoint,[midpoint[0]+35,midpoint[1]+20]);await persist();
 const dx=keys()[0].x-before[0].x,dz=keys()[0].z-before[0].z;assert.ok(dx>.1&&dz>.1);assert.ok(Math.abs(keys()[1].x-before[1].x-dx)<1e-9);assert.deepEqual(keys()[0].out,before[0].out);assert.deepEqual(keys()[1].in,before[1].in);
 await page.keyboard.press('ControlOrMeta+z');await persist();assert.deepEqual(keys(),before,'Moving the whole path must undo in one step');
 shape=await trace();const handles=structuredClone(keys()[1].in);await drag(shape.curve.slice(4,6),[shape.curve[4]-25,shape.curve[5]+15]);await persist();assert.deepEqual(keys()[1].in,handles,'Moving an anchor carries its relative handle with it');
 assert.equal(saved.images[0].x,0);assert.equal(saved.images[0].z,0);
 await page.screenshot({path:'/tmp/collage-bezier-path.png'});
 await editor.locator('#behavior-path').click();await editor.locator('#behavior-scrub').evaluate(el=>{el.value='.5';el.dispatchEvent(new Event('input',{bubbles:true}));});await page.waitForTimeout(80);
 shape=await trace();const dpr=await frame.evaluate(()=>Math.min(devicePixelRatio,2)),image=await frame.evaluate(()=>window.imageXY);
 const expectedY=.125*shape.start[1]+.375*shape.curve[1]+.375*shape.curve[3]+.125*shape.curve[5];assert.ok(Math.abs(image.y/dpr-expectedY)<1,'Rendered animation follows the Bézier curve');
 const expected=structuredClone(keys());await page.reload();await selectObject();frame=page.frames().find(f=>f.url().includes('/editor.html'));await editor.locator('#behavior-path').click();await persist();assert.deepEqual(keys(),expected,'Bézier handles survive reload');
 assert.deepEqual(errors,[]);console.log('PASS: visible path, outgoing/incoming handle drag, whole-path translation, anchor movement, undo, Bézier playback and save/reload.');
}finally{await browser.close();}
