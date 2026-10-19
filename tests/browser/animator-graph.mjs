import assert from 'node:assert/strict';
import {createClip,normalizeAnimator} from '../../src/animator.js';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const clip=createClip('hover','Lift');clip.channels=['position'];clip.keys[1].z=-1;
 let saved={version:1,images:[{id:'object',name:'Botanical study',src:'/images/park-collage-landscape.png',x:0,z:0,width:2,rotation:0,behavior:normalizeAnimator({version:2,initial:'idle',clips:[clip],states:[{id:'idle',name:'Idle',x:0,y:50},{id:'hover',name:'Hover',clip:'hover',x:310,y:50},{id:'pressed',name:'Pressed',clip:'hover',x:620,y:50}],parameters:[{id:'over',name:'Is hovered',type:'boolean',default:false},{id:'press',name:'Press',type:'trigger'}],transitions:[{id:'enter',name:'Hover in',from:'idle',to:'hover',duration:.2,conditions:[{parameter:'over',operator:'==',value:true}]},{id:'leave',name:'Hover out',from:'hover',to:'idle',duration:.2,conditions:[{parameter:'over',operator:'==',value:false}]}]},[{id:'default'}])}],attention:[],spawn:{x:0,z:2}};
 await page.route('**/api/world',async route=>{if(route.request().method()==='PUT')saved=route.request().postDataJSON();await route.fulfill({json:saved});});
 await page.goto('http://127.0.0.1:5173/');const editor=page.frameLocator('#panel-world iframe');await editor.locator('#layers .layer').first().waitFor({state:'attached'});await editor.locator('#world-tab-layers').click();await editor.locator('#layers .layer').first().click();await editor.locator('#world-tab-attrib').click();await editor.locator('#behavior-edit').click();await editor.locator('#animation-machine').click();
 const viewport=editor.locator('.machine-viewport'),persist=()=>page.waitForTimeout(800);
 const action=async label=>{await editor.locator('#machine-menu').click();await editor.locator('.editor-context-menu').getByText(label,{exact:true}).click();};await page.waitForTimeout(150);
 assert.equal(await editor.locator('#object-appearance').isVisible(),true);assert.equal(await editor.locator('#machine-state-fields').isVisible(),true);assert.equal(await editor.locator('#machine-transition-fields').isVisible(),false);
 // Tabs keep the same dock/stage geometry, and graph properties never replace the object inspector.
 assert.equal(await editor.locator('#animation-panel .machine-properties #machine-state-fields').count(),1);
 assert.equal(await editor.locator('.world-inspector #behavior-controls').count(),0);
 assert.equal(await editor.locator('.animation-window-tabs #animation-clips').count(),1);
 const dockBox=await editor.locator('#animation-panel').boundingBox(),stageBox=await editor.locator('#canvas-wrap').boundingBox(),inspectorBox=await editor.locator('.world-inspector').boundingBox();
 await editor.locator('#animation-clips').click();assert.deepEqual(await editor.locator('#animation-panel').boundingBox(),dockBox);assert.deepEqual(await editor.locator('#canvas-wrap').boundingBox(),stageBox);assert.deepEqual(await editor.locator('.world-inspector').boundingBox(),inspectorBox);
 await editor.locator('#animation-machine').click();await editor.locator('#animation-picker').click();await editor.locator('.picker-item').getByText('Hover',{exact:true}).click();
 assert.equal(await editor.locator('.machine-workspace').isVisible(),true,'Choosing an animation preserves the graph tab');assert.equal(await editor.locator('#animation-machine').getAttribute('data-active'),'true');
 await editor.locator('#animation-picker').click();await editor.locator('.picker-item').getByText('Idle',{exact:true}).click();
 // Real drag from output port to destination input creates a transition and selects its inspector.
 const output=await editor.locator('[data-state="hover"] .machine-port-out').boundingBox(),input=await editor.locator('[data-state="pressed"] .machine-port-in').boundingBox();
 await page.mouse.move(output.x+output.width/2,output.y+output.height/2);await page.mouse.down();await page.mouse.move(input.x+input.width/2,input.y+input.height/2,{steps:12});await page.mouse.up();await persist();
 assert.equal(saved.images[0].behavior.transitions.length,3);assert.equal(saved.images[0].behavior.transitions[2].from,'hover');assert.equal(saved.images[0].behavior.transitions[2].to,'pressed');assert.equal(await editor.locator('#machine-transition-fields').isVisible(),true);assert.equal(await editor.locator('#machine-state-fields').isVisible(),false);
 await editor.locator('#machine-when').selectOption('trigger');await editor.locator('.machine-condition select').first().selectOption('press');await persist();
 // Zoom-aware node drag persists graph units, and undo reverts a single gesture.
 await editor.locator('#machine-zoom-in').click();const zoom=Number(await viewport.getAttribute('data-zoom')),node=await editor.locator('[data-state="pressed"]').boundingBox(),before=saved.images[0].behavior.states.find(s=>s.id==='pressed').x;
 await page.mouse.move(node.x+node.width/2,node.y+node.height/2);await page.mouse.down();await page.mouse.move(node.x+node.width/2-40,node.y+node.height/2+20,{steps:6});await page.mouse.up();await persist();assert.ok(Math.abs(saved.images[0].behavior.states.find(s=>s.id==='pressed').x-(before-40/zoom))<.1);
 await page.keyboard.press('ControlOrMeta+z');await persist();assert.equal(saved.images[0].behavior.states.find(s=>s.id==='pressed').x,before);
 // Panning and fitting never modify authored data.
 const doc=structuredClone(saved),rect=await viewport.boundingBox(),transform=await editor.locator('#machine-graph').getAttribute('style');await page.mouse.move(rect.x+40,rect.y+rect.height-15);await page.mouse.down();await page.mouse.move(rect.x+85,rect.y+rect.height-25,{steps:5});await page.mouse.up();assert.notEqual(await editor.locator('#machine-graph').getAttribute('style'),transform);assert.deepEqual(saved,doc);await editor.locator('#machine-fit').click();
 // Click-to-connect can be cancelled without creating an edge.
 await editor.locator('[data-state="idle"] .machine-port-out').click();await page.keyboard.press('Escape');assert.equal(await viewport.getAttribute('data-connecting'),'false');assert.equal(saved.images[0].behavior.transitions.length,3);
 // Selection, variables and live simulation remain separate.
 await editor.locator('#machine-tab-variables').click();assert.equal(await editor.locator('#machine-state-fields').isVisible(),false);assert.equal(await editor.locator('.machine-parameter').count(),2);
 await editor.locator('#machine-tab-selection').click();await editor.locator('[data-state="hover"] .machine-node-heading').click();assert.equal(await editor.locator('#animation-picker').innerText(),'Hover\n⌄');await editor.locator('#machine-tab-variables').click();await editor.locator('#machine-variable-mode').selectOption('live');await editor.locator('#machine-play').click();await editor.locator('input[data-parameter="over"]').check();await page.waitForTimeout(300);await editor.locator('button[data-parameter="press"]').click();await page.waitForTimeout(400);assert.match(await editor.locator('#machine-status').innerText(),/Pressed/);await editor.locator('#machine-play').click();
 await editor.locator('.machine-edge-label').last().click();await page.screenshot({path:'/tmp/collage-machine-quality.png'});
 // Arrangement and graph state survive saves; double click on clip state opens its timeline.
 await action('Arrange animations');await persist();assert.equal(saved.images[0].behavior.states.find(s=>s.id==='hover').x,310);
 await editor.locator('[data-state="hover"] .machine-node-heading').dblclick();assert.equal(await editor.locator('.animation-tracks').isVisible(),true);assert.equal(await editor.locator('#object-appearance').isVisible(),true);
 await page.setViewportSize({width:1100,height:800});await editor.locator('#animation-machine').click();await editor.locator('#machine-fit').click();await page.screenshot({path:'/tmp/collage-machine-quality-compact.png'});
 // The dock resizes independently of document data and closes back to object editing.
 const dataBeforeResize=structuredClone(saved),handle=await editor.locator('.machine-resize-handle').boundingBox(),bodyBefore=await editor.locator('.machine-body').boundingBox();await page.mouse.move(handle.x+handle.width/2,handle.y+2);await page.mouse.down();await page.mouse.move(handle.x+handle.width/2,handle.y-58,{steps:6});await page.mouse.up();assert.ok((await editor.locator('.machine-body').boundingBox()).height>bodyBefore.height+40);assert.deepEqual(saved,dataBeforeResize);
 await action('+ New animation');await action('+ New animation');await persist();const added=saved.images[0].behavior.states.slice(-2);assert.ok(Math.abs(added[0].x-added[1].x)>=210||Math.abs(added[0].y-added[1].y)>=110,'New states must not stack');
 await editor.locator('#animation-dock-close').click();assert.equal(await editor.locator('#animation-panel').isVisible(),false);assert.equal(await editor.locator('#object-appearance').isVisible(),true);
 assert.deepEqual(errors,[]);console.log('PASS: direct port connection, contextual inspector, zoom-aware drag + undo, pan/fit, cancelled connections, variables, live transitions, arrangement, clip navigation, compact layout.');
}finally{await browser.close();}
