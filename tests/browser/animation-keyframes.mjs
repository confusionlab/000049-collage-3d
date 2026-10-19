// Run against the local dev server. PLAYWRIGHT_MODULE may point to an installed
// Playwright module when it is provided by the development environment.
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 let saved={version:1,images:[{id:'animation-test',name:'Animation test',src:'/images/park-collage-landscape.png',x:0,z:0,width:2,rotation:0}],attention:[],spawn:{x:-3,z:2}};
 const original=structuredClone(saved.images[0]);
 // Keep all test edits in memory; never overwrite the user's project world.
 await page.route('**/api/world',async route=>{if(route.request().method()==='PUT')saved=route.request().postDataJSON();await route.fulfill({json:saved});});
 await page.goto(process.env.TEST_URL||'http://127.0.0.1:5173/');
 const editor=page.frameLocator('#panel-world iframe');
 await editor.locator('#layers .layer').first().waitFor({state:'attached'});
 await editor.locator('#world-tab-layers').click();await editor.locator('#layers .layer').first().click();await editor.locator('#world-tab-attrib').click();await editor.locator('#behavior-edit').click();
 const frame=page.frames().find(f=>f.url().includes('/editor.html'));
 // Observe the actual image transform drawn on the stage, not just form values.
 await frame.evaluate(()=>{const draw=CanvasRenderingContext2D.prototype.drawImage;CanvasRenderingContext2D.prototype.drawImage=function(image,...args){if(this.canvas.id==='editor-canvas'&&image.src?.includes('park-collage-landscape')){const m=this.getTransform();window.lastImageTransform={x:m.e,y:m.f,scale:Math.hypot(m.a,m.b),width:args[2],height:args[3],a:m.a,b:m.b,c:m.c,d:m.d};}return draw.call(this,image,...args);};});
 const scrub=async progress=>{await editor.locator('#behavior-scrub').evaluate((input,value)=>{input.value=String(value);input.dispatchEvent(new Event('input',{bubbles:true}));},progress);await page.waitForTimeout(60);};
 const rendered=()=>frame.evaluate(()=>window.lastImageTransform);
 await scrub(0);await frame.waitForFunction(()=>window.lastImageTransform);const start=await rendered();assert.ok(start);
 await editor.locator('#behavior-end').click();await page.waitForTimeout(60);
 const canvas=await editor.locator('#editor-canvas').boundingBox();
 const dpr=await frame.evaluate(()=>Math.min(devicePixelRatio,2));
 await page.mouse.move(canvas.x+start.x/dpr,canvas.y+start.y/dpr);await page.mouse.down();await page.mouse.move(canvas.x+start.x/dpr+90,canvas.y+start.y/dpr-25,{steps:8});await page.mouse.up();
 await page.waitForTimeout(80);const end=await rendered();assert.ok(end.x-start.x>80,'Dragging at the end key must move the rendered image');
 assert.ok(Number(await editor.locator('#key-x').inputValue())>0,'Stage drag must author a keyframe offset');
 await scrub(0);assert.ok(Math.abs((await rendered()).x-start.x)<1,'Start key retains its original position');
 await scrub(1);assert.ok(Math.abs((await rendered()).x-end.x)<1,'End key recalls the dragged position');
 // Auto-key creates one key for a whole drag at a new time, never for a click.
 await scrub(.25);let autoPose=await rendered();
 let autoPoint={x:canvas.x+autoPose.x/dpr,y:canvas.y+autoPose.y/dpr};
 await page.mouse.click(autoPoint.x,autoPoint.y);assert.equal(await editor.locator('#behavior-key option').count(),2,'A click alone must not add a key');
 await page.mouse.move(autoPoint.x,autoPoint.y);await page.mouse.down();await page.mouse.move(autoPoint.x+25,autoPoint.y+15,{steps:8});await page.mouse.up();
 assert.equal(await editor.locator('#behavior-key option').count(),3,'Moving at a new playhead time must automatically add a key');
 assert.equal(await editor.locator('#key-time').inputValue(),'0.25');
 await page.waitForTimeout(60);autoPose=await rendered();autoPoint={x:canvas.x+autoPose.x/dpr,y:canvas.y+autoPose.y/dpr};
 await page.mouse.move(autoPoint.x,autoPoint.y);await page.mouse.down();await page.mouse.move(autoPoint.x+15,autoPoint.y+10,{steps:5});await page.mouse.up();
 assert.equal(await editor.locator('#behavior-key option').count(),3,'Further movement at the same time must update the existing key');
 await editor.locator('#behavior-preview').focus();await page.keyboard.press('ControlOrMeta+z');await page.keyboard.press('ControlOrMeta+z');
 assert.equal(await editor.locator('#behavior-key option').count(),2,'Each auto-key drag must undo in one step');
 // Inspector edits at an in-between playhead time create a pose key, too.
 await scrub(.5);await editor.locator('#image-x').fill('1.25');await editor.locator('#image-x').press('Tab');
 assert.equal(await editor.locator('#behavior-key option').count(),3);
 assert.equal(await editor.locator('#key-x').inputValue(),'1.25');
 await editor.locator('#image-rotation').fill('35');await editor.locator('#image-rotation').press('Tab');
 assert.equal(await editor.locator('#key-rotation').inputValue(),'35');
 await editor.locator('#image-width').fill('3');await editor.locator('#image-width').press('Tab');
 assert.equal(await editor.locator('#key-scale').inputValue(),'1.5');
 await page.waitForTimeout(80);const resized=await rendered();
 const corner={x:canvas.x+(resized.x+resized.a*resized.width/2+resized.c*resized.height/2)/dpr,y:canvas.y+(resized.y+resized.b*resized.width/2+resized.d*resized.height/2)/dpr};
 await page.mouse.move(corner.x,corner.y);await page.mouse.down();await page.mouse.move(corner.x+30,corner.y+35,{steps:6});await page.mouse.up();
 assert.ok(Number(await editor.locator('#key-scale').inputValue())>1.5,'Stage resize must author scale at the current key');
 // Real timeline drag, undo/redo, and playback remain functional.
 const key=await editor.locator('.animation-lane[data-channel="position"] [data-key="1"]').boundingBox(),track=await editor.locator('#behavior-timeline').boundingBox();
 await page.mouse.move(key.x+key.width/2,key.y+key.height/2);await page.mouse.down();await page.mouse.move(track.x+track.width*.7,key.y+key.height/2,{steps:5});await page.mouse.up();
 assert.ok(Math.abs(Number(await editor.locator('#key-time').inputValue())-.7)<.01);
 await editor.locator('#behavior-preview').focus();await page.keyboard.press('ControlOrMeta+z');assert.equal(await editor.locator('#key-time').inputValue(),'0.5');
 await page.keyboard.press('ControlOrMeta+Shift+z');assert.ok(Math.abs(Number(await editor.locator('#key-time').inputValue())-.7)<.01);
 await editor.locator('#behavior-start').click();await editor.locator('#behavior-preview').click();await page.waitForTimeout(350);
 assert.ok(Number(await editor.locator('#behavior-scrub').inputValue())>0);assert.ok((await rendered()).x>start.x+5,'Playback must visibly move the object');
 await page.waitForTimeout(850);assert.equal(await editor.locator('#behavior-scrub').inputValue(),'1');
 assert.ok(Math.abs((await rendered()).x-end.x)<1);
 await page.waitForTimeout(650);
 assert.equal(saved.images[0].x,original.x);assert.equal(saved.images[0].z,original.z);assert.equal(saved.images[0].width,original.width);assert.equal(saved.images[0].rotation,original.rotation);
 assert.ok(saved.images[0].behavior.clips[0].keys.at(-1).x>0);
 await editor.locator('#animation-dock-close').click();await page.waitForTimeout(60);
 assert.equal(await editor.locator('#image-x').inputValue(),'0','Closing returns to the authored layout');
 await page.reload();await editor.locator('#layers .layer').first().waitFor({state:'attached'});await editor.locator('#world-tab-layers').click();await editor.locator('#layers .layer').first().click();await editor.locator('#world-tab-attrib').click();await editor.locator('#behavior-edit').click();await editor.locator('#behavior-end').click();
 assert.ok(Number(await editor.locator('#key-x').inputValue())>0,'Saved poses survive reload');await editor.locator('#behavior-start').click();await editor.locator('#behavior-key-add').click();
 assert.ok(Number(await editor.locator('#key-time').inputValue())>.05,'Adding at the start must use a visible gap, not overlap the endpoint');
 assert.deepEqual(errors,[]);
 console.log('PASS: embedded stage drag records keyframes, start/end poses differ, inspector edits create keys, timeline drag and undo/redo work, playback visibly moves the image, poses persist after reload, base layout is preserved.');
}finally{await browser.close();}
