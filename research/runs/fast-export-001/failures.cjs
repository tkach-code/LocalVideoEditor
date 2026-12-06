const fs=require('node:fs/promises');
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require(process.env.TEST_PLAYWRIGHT_PATH || 'playwright');
(async()=>{
  const browser=await chromium.launch({channel:'chromium'});
  try {
    const page=await browser.newPage();
    await page.goto('http://127.0.0.1:4173');
    const session=await page.context().newCDPSession(page);
    const {root}=await session.send('DOM.getDocument');
    const {nodeId}=await session.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#mediaFile'});
    await session.send('DOM.setFileInputFiles',{nodeId,files:[path.resolve(process.argv[2])]});
    await page.waitForFunction(()=>!document.querySelector('#export').disabled);
    await page.evaluate(async()=>{
      const dir=await navigator.storage.getDirectory();
      window.dest=await dir.getFileHandle('transaction.mp4',{create:true});
      const w=await window.dest.createWritable();await w.write('keep');await w.close();
      window.showSaveFilePicker=async()=>window.dest;
    });
    async function review(){
      await page.click('#export');await page.locator('#writeExport').waitFor();
    }
    const result={};
    const status=()=>page.locator('#exportStatus').innerText();
    const length=()=>page.evaluate(async()=>(await window.dest.getFile()).size);
    await review();await page.click('#writeExport');
    await page.waitForFunction(()=>document.querySelector('#cancelExport').textContent==='Dismiss');
    result.existing=await status();assert.match(result.existing,/new, empty/);
    assert.equal(await page.evaluate(async()=>(await window.dest.getFile()).text()),'keep');
    await page.evaluate(async()=>{const w=await window.dest.createWritable();await w.close();});
    await review();
    await page.locator('#from').fill('7');await page.locator('#to').fill('17');await page.click('#cut');
    assert.ok(await page.locator('#writeExport').isHidden());
    await session.send('Storage.overrideQuotaForOrigin',{origin:'http://127.0.0.1:4173',quotaSize:1024*1024});
    await review();await page.click('#writeExport');
    await page.waitForFunction(()=>document.querySelector('#cancelExport').textContent==='Dismiss');
    result.full=await status();assert.match(result.full,/failed.*quota/i);assert.equal(await length(),0);
    await session.send('Storage.overrideQuotaForOrigin',{origin:'http://127.0.0.1:4173',quotaSize:100*1024*1024});
    await page.evaluate(()=>{
      window.showSaveFilePicker=async()=>({
        getFile:()=>window.dest.getFile(),
        async createWritable(){
          const w=await window.dest.createWritable();
          return new WritableStream({
            async write(data){await new Promise(r=>setTimeout(r,80));await w.write(data);},
            close:()=>w.close(),abort:()=>w.abort()
          });
        }
      });
    });
    await review();await page.click('#writeExport');
    await page.waitForFunction(()=>document.querySelector('#exportStatus').textContent.startsWith('Writing'));
    await page.click('#cancelExport');
    await page.waitForFunction(()=>document.querySelector('#cancelExport').textContent==='Dismiss');
    result.cancel=await status();assert.match(result.cancel,/cancelled/);assert.equal(await length(),0);
    await page.evaluate(()=>{window.showSaveFilePicker=async()=>window.dest;});
    await review();await page.click('#writeExport');
    await page.waitForFunction(()=>document.querySelector('#cancelExport').textContent==='Dismiss');
    result.retry=await status();assert.match(result.retry,/MP4 saved/);
    assert.ok(await length()>0);
    const download=page.waitForEvent('download');
    await page.click('#save');
    const project=JSON.parse(await fs.readFile(await (await download).path(),'utf8'));
    delete project.source.blockDigestV1;
    await page.locator('#projectFile').setInputFiles({name:'provisional.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))});
    await page.locator('#relink').waitFor();
    assert.ok(await page.locator('#export').isDisabled());
    await page.evaluate(()=>document.querySelector('#relink').click());
    await session.send('DOM.setFileInputFiles',{nodeId,files:[path.resolve(process.argv[2])]});
    await page.waitForFunction(()=>document.querySelector('#trust').textContent.includes('no completed source digest'));
    assert.ok(await page.locator('#export').isDisabled());
    await page.click('#verify');
    await page.waitForFunction(()=>!document.querySelector('#export').disabled);
    result.provisional='blocked until explicit trust and full verification';
    await fs.writeFile(process.argv[3],JSON.stringify(result,null,2));console.log(result);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
