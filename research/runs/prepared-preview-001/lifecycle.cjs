const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require(process.env.TEST_PLAYWRIGHT_PATH || 'playwright');
(async()=>{
  const browser=await chromium.launch({args:['--in-process-gpu','--autoplay-policy=no-user-gesture-required']});
  try {
    const page=await browser.newPage();
    const errors=[];
    page.on('pageerror', e=>errors.push(String(e)));
    await page.goto(process.env.EDITOR_URL || 'http://127.0.0.1:4173');
    await page.locator('#mediaFile').setInputFiles(path.resolve(process.argv[2]||'.local/fixtures/short.mp4'));
    await page.waitForFunction(()=>!document.querySelector('#cut').disabled);
    page.on('dialog', dialog=>dialog.accept());
    const result=await page.evaluate(async()=>{
      const el=id=>document.getElementById(id);
      const tick=()=>new Promise(r=>setTimeout(r,10));
      async function until(fn){
        const limit=performance.now()+8000;
        while(!fn() && performance.now()<limit)await tick();
        if(!fn())throw Error('Timed out waiting for '+fn.toString());
      }
      const cut=(a,b)=>{el('from').value=a;el('to').value=b;el('cut').click()};
      const seek=t=>{el('seek').value=t*1e6;el('seek').dispatchEvent(new Event('input'))};
      const start=t=>{seek(t);el('play').click()};
      const original=document.createElement.bind(document);
      const made=[];
      let suppressReady=false;
      document.createElement=(...args)=>{
        const node=original(...args);
        if(args[0]==='video'){
          if(suppressReady)Object.defineProperty(node,'readyState',{get:()=>0});
          made.push(node);
        }
        return node;
      };
      cut(2,3);cut(6,16);
      start(1.45);
      await until(()=>made.length>0);
      el('play').click();
      const pauseCleared=made.every(v=>!v.hasAttribute('src'));
      start(1.45);
      await until(()=>made.length>=2);
      seek(0.5);
      const seekCleared=made.every(v=>!v.hasAttribute('src'));
      start(1.45);
      await until(()=>made.length>=3);
      el('undo').click();
      const editCleared=made.every(v=>!v.hasAttribute('src'));
      cut(6,16);
      const beforeChain=made.length;
      const swaps=[];
      const observer=new MutationObserver(records=>{
        for(const record of records)for(const node of record.addedNodes)
          if(node instanceof HTMLVideoElement && node.id==='video')swaps.push(node);
      });
      observer.observe(el('video').parentElement,{childList:true});
      start(1.45);
      await until(()=>el('video').currentTime>=17.25);
      el('play').click();
      observer.disconnect();
      const chained=made.length-beforeChain===2 && swaps.length>=1;
      const oneSource=made.filter(v=>v.hasAttribute('src')).length===1;
      const active=el('video');
      suppressReady=true;
      start(1.45);
      await until(()=>el('video').currentTime>=3.2);
      el('play').click();
      const fallback=active===el('video') && !made.at(-1).hasAttribute('src');
      suppressReady=false;
      const beforeClose=made.length;
      start(1.45);
      await until(()=>made.length>beforeClose);
      el('close').click();
      const closeCleared=el('play').disabled && made.every(v=>!v.hasAttribute('src'));
      return {pauseCleared,seekCleared,editCleared,chained,oneSource,fallback,closeCleared};
    });
    assert.deepEqual(result,{pauseCleared:true,seekCleared:true,editCleared:true,chained:true,oneSource:true,fallback:true,closeCleared:true});
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify(result));
  } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
