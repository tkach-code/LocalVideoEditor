const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.TEST_PLAYWRIGHT_PATH || 'playwright');

(async()=>{
  const [file,dest,start,end]=process.argv.slice(2);
  const browser=await chromium.launchPersistentContext(await fs.mkdtemp(path.join(path.dirname(path.resolve(dest)),'export-profile-')),{channel:'chromium',headless:true});
  let finishProfile;
  try {
    const page=await browser.newPage();
    page.setDefaultTimeout(1_200_000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    // Replace only the interactive picker. Chromium provides the real writable
    // file handle, staging file, backpressure and close through OPFS.
    await page.addInitScript(()=>{
      window.picks=0;
      window.showSaveFilePicker=async()=>{
        window.picks++;
        const dir=await navigator.storage.getDirectory();
        return dir.getFileHandle('result.mp4',{create:true});
      };
    });
    await page.goto(process.env.EDITOR_URL || 'http://127.0.0.1:4173');
    if(process.env.EXPORT_MODE==='exact')await page.selectOption('#exportMode','exact');
    const session=await page.context().newCDPSession(page);
    const version=(await session.send('Browser.getVersion')).product;
    await session.send('Storage.overrideQuotaForOrigin',{origin:'http://127.0.0.1:4173',quotaSize:(await fs.stat(file)).size+256*1024*1024});
    if(process.env.EXPORT_PROFILE==='1') {
      const {profileBrowser}=require('../random-access-001/memory.cjs');
      finishProfile=await profileBrowser(browser.browser(),dest+'.ndjson');
    }
    const {root}=await session.send('DOM.getDocument');
    const {nodeId}=await session.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#mediaFile'});
    await session.send('DOM.setFileInputFiles',{nodeId,files:[path.resolve(file)]});
    await page.waitForFunction(()=>!document.querySelector('#seek').disabled);
    await page.locator('#from').fill(start);await page.locator('#to').fill(end);await page.click('#cut');
    await page.waitForFunction(()=>!document.querySelector('#export').disabled);
    const edit=await page.locator('#parts').innerText();
    async function review(){
      await page.click('#export');
      await page.waitForFunction(()=>!document.querySelector('#writeExport').hidden ||
        document.querySelector('#cancelExport').textContent==='Dismiss');
      assert.ok(await page.locator('#writeExport').isVisible(),await page.locator('#exportStatus').innerText());
    }
    await review();
    await page.click('#cancelExport');
    assert.equal(await page.evaluate(()=>window.picks),0);
    assert.equal(await page.locator('#parts').innerText(),edit);
    const planning=Date.now();
    await review();
    const proposal=await page.locator('#exportPanel').innerText();
    const started=Date.now();
    await page.click('#writeExport');
    await page.waitForFunction(()=>document.querySelector('#cancelExport').textContent==='Dismiss');
    const status=await page.locator('#exportStatus').innerText();
    assert.match(status,/MP4 saved/);
    const finished=Date.now(), writeMs=finished-started;
    const trial={started:planning,finished};
    if(finishProfile){await finishProfile([trial]);finishProfile=undefined;}
    assert.equal(await page.locator('#parts').innerText(),edit);
    const size=await page.evaluate(async()=>{
      const dir=await navigator.storage.getDirectory();
      window.resultFile=await (await dir.getFileHandle('result.mp4')).getFile();
      return window.resultFile.size;
    });
    // Stream the finished browser file to the independent verifier over loopback.
    if(process.env.EXPORT_PROFILE!=='1') {
    const http=require('node:http');
    const {pipeline}=require('node:stream/promises');
    const {createWriteStream}=require('node:fs');
    const server=http.createServer(async(req,res)=>{
      res.setHeader('Access-Control-Allow-Origin','http://127.0.0.1:4173');
      if(req.method!=='POST' || req.url!=='/result'){res.writeHead(404).end();return;}
      try {await pipeline(req,createWriteStream(dest,{flags:'wx'}));res.end('ok');}
      catch(e){res.writeHead(500).end(String(e));}
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    try {
      await page.evaluate(async port=>{
        const r=await fetch('http://127.0.0.1:'+port+'/result',{method:'POST',body:window.resultFile.slice(0,window.resultFile.size,'text/plain')});
        if(!r.ok)throw Error(await r.text());
      },server.address().port);
    } finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
    assert.equal((await fs.stat(dest)).size,size);
    }
    assert.deepEqual(errors,[]);
    const observation={file:path.basename(file),proposal,status,size,writeMs,planMs:started-planning,memory:trial.memory,browser:version};
    await fs.writeFile(dest+'.json',JSON.stringify(observation,null,2));
    console.log(observation);
    await page.evaluate(async()=>{window.resultFile=null;await (await navigator.storage.getDirectory()).removeEntry('result.mp4');});
  } finally {if(finishProfile)await finishProfile([]);await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
