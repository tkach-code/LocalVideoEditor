const fs=require('node:fs/promises');
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require(process.env.TEST_PLAYWRIGHT_PATH || 'playwright');
(async()=>{
  const [src,dest]=process.argv.slice(2);
  const browser=await chromium.launch({channel:'chromium'});
  try {
    const page=await browser.newPage();
    await page.goto('http://127.0.0.1:4173');
    await page.evaluate(async()=>{
      window.output=await(await navigator.storage.getDirectory()).getFileHandle('test.mp4',{create:true});
      window.showSaveFilePicker=async()=>window.output;
    });
    await page.selectOption('#exportMode','exact');
    assert.ok(await page.locator('#export').isDisabled());
    await page.locator('#mediaFile').setInputFiles(path.resolve(src));
    await page.waitForFunction(()=>!document.querySelector('#export').disabled);
    const result={};
    const output=()=>page.evaluate(async()=>(await window.output.getFile()).size);
    const cut=async(a,b)=>{
      await page.locator('#from').fill(String(a));await page.locator('#to').fill(String(b));await page.click('#cut');
    };
    const exportFile=async()=>{
      await page.click('#export');await page.click('#writeExport');
    };
    const done=()=>page.waitForFunction(()=>document.querySelector('#cancelExport').textContent==='Dismiss');
    await cut(7.001,17);await page.click('#export');await done();
    assert.ok(await page.locator('#writeExport').isHidden());
    result.offGrid=await page.locator('#exportStatus').innerText();assert.match(result.offGrid,/video frame boundary/);
    assert.equal(await output(),0);
    await page.click('#undo');await cut(7,17);await exportFile();
    await page.waitForFunction(()=>document.querySelector('#exportStatus').textContent.startsWith('Encoding'));
    await page.click('#cancelExport');await done();
    result.cancel=await page.locator('#exportStatus').innerText();assert.equal(result.cancel,'Export cancelled.');
    assert.equal(await output(),0);
    await page.click('#export');await page.selectOption('#exportMode','fast');
    assert.ok(await page.locator('#writeExport').isHidden());
    await page.selectOption('#exportMode','exact');
    const session=await page.context().newCDPSession(page);
    await session.send('Storage.overrideQuotaForOrigin',{origin:'http://127.0.0.1:4173',quotaSize:1024*1024});
    await exportFile();await done();result.space=await page.locator('#exportStatus').innerText();
    assert.match(result.space,/quota/i);assert.equal(await output(),0);
    await session.send('Storage.overrideQuotaForOrigin',{origin:'http://127.0.0.1:4173',quotaSize:100*1024*1024});
    await exportFile();await done();result.success=await page.locator('#exportStatus').innerText();
    assert.match(result.success,/Exact MP4 saved/);
    assert.equal(await page.locator('#length').innerText(),'00:00:14.000');
    const dl=page.waitForEvent('download');
    await page.evaluate(async()=>{
      const a=document.createElement('a');a.download='exact.mp4';a.href=URL.createObjectURL(await window.output.getFile());a.click();
    });
    await (await dl).saveAs(dest);
    assert.equal((await fs.stat(dest)).size,await output());
    await exportFile();await done();
    result.overwrite=await page.locator('#exportStatus').innerText();assert.match(result.overwrite,/new, empty/);
    await fs.writeFile(dest+'.json',JSON.stringify(result,null,2));console.log(result);
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
