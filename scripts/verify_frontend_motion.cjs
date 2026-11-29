/* Local browser motion check; requires Chromium with Software WebGL or equivalent. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--use-gl=angle','--use-angle=swiftshader']});
 const p=await b.newPage({viewport:{width:1280,height:900},reducedMotion:'no-preference'});
 await p.goto(process.env.FRONTEND_BROWSER_BASE || 'http://localhost:3000');
 const cloud=p.locator('[data-cloud-shader]');
 await p.waitForFunction(()=>document.querySelector('[data-cloud-shader]').dataset.cloudStatus!=='loading');
 console.log('cloud status',await cloud.getAttribute('data-cloud-status'));
 assert.equal(await cloud.getAttribute('data-cloud-status'), 'ready', 'WebGL cloud context is required for this test');
 await p.waitForFunction(()=>document.querySelector('[data-cloud-shader]').dataset.cloudPlaying==='true');
 await p.getByRole('button',{name:'Pause cloud animation'}).click();
 assert.equal(await cloud.getAttribute('data-cloud-playing'),'false');
 await p.getByRole('button',{name:'Play cloud animation'}).click();
 assert.equal(await cloud.getAttribute('data-cloud-playing'),'true');
 await p.emulateMedia({reducedMotion:'reduce'});
 await p.waitForFunction(()=>document.querySelector('[data-cloud-shader]').dataset.cloudPlaying==='false');
 await p.emulateMedia({reducedMotion:'no-preference'});
 await p.locator('#how-it-works').scrollIntoViewIfNeeded();
 await p.waitForFunction(()=>document.querySelector('[data-cloud-shader]').dataset.cloudPlaying==='false');
 const scene=p.locator('[data-scene-status]');
 await scene.scrollIntoViewIfNeeded();
 await p.waitForFunction(()=>document.querySelector('[data-scene-status]').dataset.sceneStatus!=='loading');
 console.log('scene status',await scene.getAttribute('data-scene-status'));
 assert.equal(await scene.getAttribute('data-scene-status'), 'ready', 'WebGL2 coverage context is required for this test');
 {
   await p.getByRole('button',{name:'Find clarity',exact:true}).click();
   await p.waitForFunction(()=>document.querySelector('[data-scene-status]').dataset.motionState==='still');
   assert.equal(await scene.getAttribute('data-scene-phase'),'clarity');
   await p.emulateMedia({reducedMotion:'reduce'});
   await p.getByRole('button',{name:'Look closer',exact:true}).click();
   assert.equal(await scene.getAttribute('data-motion-state'),'still');
   assert.equal(await scene.getAttribute('data-scene-phase'),'questions');
 }
 console.log('Local motion checks passed');
 await b.close();
})().catch(e=>{console.error(e);process.exit(1);});
