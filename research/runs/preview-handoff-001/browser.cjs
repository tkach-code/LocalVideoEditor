const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.TEST_PLAYWRIGHT_PATH || 'playwright');

(async () => {
  const browser = await chromium.launch({channel:'chromium',args:['--autoplay-policy=no-user-gesture-required']});
  try {
    const results=[];
    for (const mode of ['native','release']) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto((process.env.EDITOR_URL || 'http://127.0.0.1:4173')+'/#preview='+mode);
      const session=await page.context().newCDPSession(page);
      const {root}=await session.send('DOM.getDocument');
      const {nodeId}=await session.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#mediaFile'});
      await session.send('DOM.setFileInputFiles',{nodeId,files:[path.resolve(process.argv[2])]});
      await page.waitForFunction(()=>!document.querySelector('#play').disabled);
      await page.evaluate(()=>{
        const cut=(a,b)=>{
          document.querySelector('#from').value=a;
          document.querySelector('#to').value=b;
          document.querySelector('#cut').click();
        };
        cut(0,7);
        cut(0,Number(document.querySelector('#seek').max)/1e6);
      });
      await page.waitForFunction(()=>!document.querySelector('#video').hasAttribute('src'));
      assert.ok(await page.locator('#play').isDisabled());
      const mediaTime=await page.evaluate(()=>new Promise((resolve,reject)=>{
        const video=document.querySelector('#video');
        const timer=setTimeout(()=>reject(Error('Restored frame timed out')),8000);
        const frame=(_,meta)=>{
          if(Math.round(meta.mediaTime*25)===175){clearTimeout(timer);resolve(meta.mediaTime);}
          else video.requestVideoFrameCallback(frame);
        };
        video.requestVideoFrameCallback(frame);
        document.querySelector('#undo').click();
      }));
      const transition=await page.evaluate(async()=>{
        const slider=document.querySelector('#seek'), play=document.querySelector('#play');
        const old=document.querySelector('#video');
        slider.value=1000000;slider.dispatchEvent(new Event('input'));
        play.click();
        const current=document.querySelector('#video');
        const pendingLabel=play.textContent;
        play.click();
        await new Promise(resolve=>setTimeout(resolve,300));
        return {pendingLabel,finalLabel:play.textContent,paused:current.paused,sourceTime:current.currentTime,
                replaced:old!==current,oldReleased:!old.hasAttribute('src')};
      });
      assert.equal(transition.pendingLabel,'Pause');
      assert.equal(transition.finalLabel,'Play');
      assert.ok(transition.paused);
      assert.equal(transition.sourceTime,8);
      assert.equal(transition.replaced,mode==='release');
      assert.equal(transition.oldReleased,mode==='release');
      assert.deepEqual(errors,[]);
      results.push({mode,mediaTime,...transition});
      await page.close();
    }
    await fs.writeFile(process.argv[3],JSON.stringify(results,null,2));
    console.log(results);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
