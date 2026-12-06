const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require(process.env.TEST_PLAYWRIGHT_PATH || 'playwright');
const {profileBrowser}=require('../random-access-001/memory.cjs');

(async()=>{
  const [file,dest,mode]=process.argv.slice(2);
  assert.ok(['hybrid','full'].includes(mode));
  const folder=await fs.mkdtemp(path.join(path.dirname(path.resolve(dest)),'exact-profile-'));
  const browser=await chromium.launchPersistentContext(folder,{channel:'chromium',headless:true});
  let finish;
  try {
    const page=await browser.newPage();
    await page.goto('http://127.0.0.1:4173');
    await page.evaluate(()=>{const p=document.createElement('input');p.id='probe';p.type='file';document.body.append(p);});
    const session=await page.context().newCDPSession(page);
    const {root}=await session.send('DOM.getDocument');
    const {nodeId}=await session.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#probe'});
    await session.send('DOM.setFileInputFiles',{nodeId,files:[path.resolve(file)]});
    finish=await profileBrowser(browser.browser(),dest+'.ndjson');
    const trial={started:Date.now()};
    const result=await page.evaluate(async({mode,short,intervals,duration})=>{
      const dir=await navigator.storage.getDirectory(),handle=await dir.getFileHandle('exact.mp4',{create:true});
      const w=new Worker('/dist/exact-worker.js',{type:'module'});
      const total=duration || (short?24:3600), from=short?7:1390, to=from+10;
      try{
        return await new Promise((resolve,reject)=>{
          w.onerror=e=>reject(Error(e.message));
          w.onmessage=({data})=>{
            if(data.error)reject(Error(data.error));
            if(data.ready)w.postMessage({type:'write',handle,hybrid:mode==='hybrid'});
            if(data.result)resolve(data.result);
          };
          w.postMessage({type:'prepare',file:document.querySelector('#probe').files[0],intervals:intervals || [[0,from*1e6],[to*1e6,total*1e6]],
            durationUs:total*1e6});
        });
      }finally{w.terminate();}
    },{mode,duration:Number(process.env.EXACT_DURATION_SECONDS),short:path.basename(file).startsWith('short'),intervals:process.env.EXACT_INTERVALS_US ? JSON.parse(process.env.EXACT_INTERVALS_US) : null});
    trial.finished=Date.now();await finish([trial]);finish=undefined;
    const download=page.waitForEvent('download');
    await page.evaluate(async()=>{
      const f=await (await (await navigator.storage.getDirectory()).getFileHandle('exact.mp4')).getFile();
      const link=document.createElement('a');link.download='exact.mp4';link.href=URL.createObjectURL(f);link.click();
    });
    try {await fs.access(dest);throw Error('Output already exists: '+dest);}
    catch(e){if(e.code!=='ENOENT')throw e;}
    await (await download).saveAs(dest);
    assert.equal((await fs.stat(dest)).size,result.bytes);
    const report={input:path.basename(file),mode,...result,ms:trial.finished-trial.started,memory:trial.memory};
    await fs.writeFile(dest+'.json',JSON.stringify(report,null,2));console.log(report);
    await page.evaluate(async()=>{await(await navigator.storage.getDirectory()).removeEntry('exact.mp4');});
  }finally{if(finish)await finish([]);await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
