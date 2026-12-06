const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.TEST_PLAYWRIGHT_PATH || 'playwright');

(async () => {
  const file = path.resolve(process.argv[2]);
  const size = (await fs.stat(file)).size;
  const browser = await chromium.launch({channel:'chromium', args:['--in-process-gpu']});
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(process.env.EDITOR_URL || 'http://127.0.0.1:4173/#preview=range');
    const session = await page.context().newCDPSession(page);
    const {root} = await session.send('DOM.getDocument');
    const {nodeId} = await session.send('DOM.querySelector', {nodeId:root.nodeId, selector:'#mediaFile'});
    await session.send('DOM.setFileInputFiles', {nodeId, files:[file]});
    await page.waitForFunction(()=>!document.querySelector('#play').disabled);
    const src = await page.locator('#video').getAttribute('src');
    assert.match(src, /^\/preview-media\//);
    const result = await page.evaluate(async src => {
      const head = await fetch(src, {method:'HEAD'});
      const last = await fetch(src, {headers:{Range:'bytes=-16'}});
      const invalid = await fetch(src, {headers:{Range:'bytes=99-3'}});
      const unlimited = await fetch(src);
      return {size:Number(head.headers.get('Content-Length')),status:last.status,
        interval:last.headers.get('Content-Range'),tail:Array.from(new Uint8Array(await last.arrayBuffer())),
        invalid:invalid.status,unlimited:unlimited.status};
    },src);
    const source = await fs.open(file);
    const tail = Buffer.alloc(16);
    try {assert.equal((await source.read(tail,0,16,size-16)).bytesRead,16);}
    finally {await source.close();}
    assert.deepEqual(result,{size,status:206,interval:'bytes '+(size-16)+'-'+(size-1)+'/'+size,
      tail:Array.from(tail),invalid:416,unlimited:416});
    const second = await page.context().newPage();
    await second.goto(page.url());
    const status = (tab) => tab.evaluate(async u=>(await fetch(u,{headers:{Range:'bytes=0-15'}})).status,src);
    assert.equal(await status(second),404);
    await page.click('#close');
    assert.equal(await status(page),404);
    console.log(JSON.stringify({bytes:size,suffixMatched:true,otherTabDenied:true,closedSourceDenied:true}));
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
