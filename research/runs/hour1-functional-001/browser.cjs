const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.TEST_PLAYWRIGHT_PATH || 'playwright');
const source = path.resolve(process.argv[2] || '.local/fixtures/hour1-functional.mp4');
const run = path.resolve(process.argv[3] || '.local/hour1-run');
fs.mkdirSync(run,{recursive:true});
const saved = path.join(run,'project.json');
const results = {trials:[], seeks:[], errors:[]};
let browser;
async function session() {
  browser = await chromium.launch({args:['--in-process-gpu','--autoplay-policy=no-user-gesture-required']});
  results.browser = browser.version();
  const page = await browser.newPage();
  page.setDefaultTimeout(120000);
  await page.addInitScript(()=>{
    window.arrayBufferBytes=0;
    const original=Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer=function(){
      window.arrayBufferBytes+=this.size;
      return original.call(this);
    };
  });
  page.on('pageerror', e => results.errors.push(String(e)));
  await page.goto(process.env.EDITOR_URL || 'http://127.0.0.1:4173');
  return page;
}
const duration = page => page.locator('#length').innerText();
async function selectFile(page,selector,file) {
  const session = await page.context().newCDPSession(page);
  try {
    const {root} = await session.send('DOM.getDocument');
    const {nodeId} = await session.send('DOM.querySelector',{nodeId:root.nodeId,selector});
    await session.send('DOM.setFileInputFiles',{nodeId,files:[file]});
  } finally { await session.detach(); }
}
async function setCut(page,a,b) {
  await page.locator('#from').fill(String(a));
  await page.locator('#to').fill(String(b));
  await page.click('#cut');
}
(async()=>{
  let page = await session();
  await selectFile(page,'#mediaFile',source);
  await page.waitForFunction(()=>!document.querySelector('#cut').disabled);
  assert.equal(await duration(page),'01:00:00.000');
  for(const time of [1,1800,3599]) {
    const seek = await page.evaluate(time=>new Promise(resolve=>{
      const video=document.querySelector('video'), slider=document.querySelector('#seek');
      const start=performance.now();
      const frame=(_,meta)=>{
        if(Math.round(meta.mediaTime*25)===time*25)
          resolve({time,frame:Math.round(meta.mediaTime*25),elapsedMs:performance.now()-start});
        else video.requestVideoFrameCallback(frame);
      };
      video.requestVideoFrameCallback(frame);
      slider.value=time*1e6;
      slider.dispatchEvent(new Event('input'));
      setTimeout(()=>resolve({time,frame:null}),6000);
    }),time);
    results.seeks.push(seek);
    assert.equal(seek.frame,time*25);
  }
  await page.locator('#from').fill('1390'); await page.locator('#to').fill('1400');
  for(let i=0;i<20;i++) {
    const trial=await page.evaluate(async()=>{
      const bytesBefore=window.arrayBufferBytes;
      const start=performance.now(), trust=document.querySelector('#trust').textContent;
      document.querySelector('#cut').click();
      const committed=performance.now()-start;
      const bufferBytes=window.arrayBufferBytes-bytesBefore;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const ready=performance.now()-start;
      const duration=document.querySelector('#length').textContent;
      const canUndo=!document.querySelector('#undo').disabled;
      document.querySelector('#undo').click();
      return {duration,canUndo,bufferBytes,commitMs:committed,paintProxyMs:ready,trust};
    });
    assert.equal(trial.duration,'00:59:50.000'); assert.ok(trial.canUndo); assert.equal(trial.bufferBytes,0);
    results.trials.push(trial);
  }
  await setCut(page,1390,1400);
  await page.evaluate(()=>{
    const slider=document.querySelector('#seek'), video=document.querySelector('video');
    slider.value=1389.6e6; slider.dispatchEvent(new Event('input'));
    window.observed=[];
    function watch(active) {
      const frame=(_,m)=>{
        if(active !== document.querySelector('#video'))return;
        if(m.mediaTime>=1389 && m.mediaTime<=1401)
          window.observed.push([Math.round(m.mediaTime*25),m.expectedDisplayTime]);
        if(m.mediaTime<1400.5 || !window.observed.length)active.requestVideoFrameCallback(frame);
        else observer.disconnect();
      };
      active.requestVideoFrameCallback(frame);
    }
    const observer=new MutationObserver(()=>watch(document.querySelector('#video')));
    observer.observe(video.parentElement,{childList:true});
    watch(video);
  });
  await page.click('#play');
  await page.waitForFunction(()=>document.querySelector('video').currentTime>=1400.55 && window.observed.length>0);
  results.splice=await page.evaluate(()=>window.observed);
  const lastKept=results.splice.findIndex(([id])=>id===34749);
  results.spliceCallbackCheck=lastKept>=0 && results.splice[lastKept+1]?.[0]===35000
    && !results.splice.some(([id])=>id>=34750 && id<35000);
  await page.click('#play');
  await setCut(page,2,3);
  assert.equal(await duration(page),'00:59:49.000');
  await page.waitForFunction(()=>document.querySelector('#trust').textContent==='Source verified.');
  results.verification=await page.evaluate(()=>performance.getEntriesByName('cutroom:verification').at(-1)?.detail);
  assert.equal(results.verification.bytesHashed,fs.statSync(source).size);
  assert.equal(results.verification.cancelled,false);
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('#save')]);
  await download.saveAs(saved);
  const project=JSON.parse(fs.readFileSync(saved));
  assert.equal(project.cuts.length,2);
  assert.equal(project.source.blockDigestV1.length,64);
  results.projectBytes=fs.statSync(saved).size;
  await browser.close();
  page=await session();
  await selectFile(page,'#projectFile',saved);
  await page.locator('#relink').waitFor();
  assert.equal(await duration(page),'00:59:49.000');
  await page.evaluate(()=>document.querySelector('#relink').click());
  await selectFile(page,'#mediaFile',source);
  await page.waitForFunction(()=>document.querySelector('#trust').textContent==='Source verified.');
  await page.click('#undo'); assert.equal(await duration(page),'00:59:50.000');
  await page.click('#undo'); assert.equal(await duration(page),'01:00:00.000');
  results.restartUndo='passed';
  assert.deepEqual(results.errors,[]);
  console.log('Verified random seeks, 20 cut/undo trials, save, full-source match and restart undo.');
})().catch(err=>{console.error(err);process.exitCode=1}).finally(async()=>{
  fs.writeFileSync(path.join(run,'observations.json'),JSON.stringify(results,null,2));
  await browser?.close();
});
