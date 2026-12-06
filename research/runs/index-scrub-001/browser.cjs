const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.TEST_PLAYWRIGHT_PATH || 'playwright');
const fixtures = path.resolve(process.argv[2] || '.local/fixtures');
const output = process.argv[3] || '.local/index-scrub.json';
const hourFixture = process.argv[4] || 'hour10-functional.mp4';

(async () => {
  const b = await chromium.launch({args:['--in-process-gpu','--autoplay-policy=no-user-gesture-required']});
  try {
    const p = await b.newPage();
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(process.env.EDITOR_URL || 'http://127.0.0.1:4173');
    const session = await p.context().newCDPSession(p);
    const {root} = await session.send('DOM.getDocument');
    const {nodeId} = await session.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#mediaFile'});
    const results={browser:b.version(),inputs:[]};
    for (const [file,cutIn,cutOut] of [['short.mp4',7,17],['short-tail.mp4',7,17],[hourFixture,1390,1400]]) {
      await p.evaluate(()=>{
        window.first=null;
        const old=document.querySelector('video');
        const observer=new MutationObserver(()=>{
          const video=document.querySelector('video');
          if (video===old) return;
          observer.disconnect();
          video.requestVideoFrameCallback((now,m)=>{
            window.first={frame:Math.round(m.mediaTime*25),ms:now-window.selected};
          });
        });
        observer.observe(old.parentElement,{childList:true});
        document.querySelector('#mediaFile').addEventListener('change',()=>window.selected=performance.now(),{once:true,capture:true});
      });
      await session.send('DOM.setFileInputFiles',{nodeId,files:[path.join(fixtures,file)]});
      await p.waitForFunction(()=>window.first!==null);
      const open=await p.evaluate(()=>({
        first:window.first,
        index:performance.getEntriesByName('cutroom:inspect').at(-1).detail
      }));
      assert.equal(open.first.frame,0);
      assert.ok(open.index.bytesRead < 1024);
      assert.equal(open.index.moovOffset>open.index.mediaOffset,file==='short-tail.mp4');
      const observed=await p.evaluate(async ({cutIn,cutOut})=>{
        const video=document.querySelector('video'), slider=document.querySelector('#seek');
        const input=(t)=>{slider.value=t*1e6;slider.dispatchEvent(new Event('input'))};
        const transport=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime');
        const seeks=[];
        let measureDrag=false, busySeekAssignments=0;
        Object.defineProperty(video,'currentTime',{
          get(){return transport.get.call(video)},
          set(value){if(measureDrag && video.seeking)busySeekAssignments++;seeks.push(value);transport.set.call(video,value)}, configurable:true
        });
        document.querySelector('#from').value=cutIn;document.querySelector('#to').value=cutOut;
        const painted=(target)=>new Promise((resolve,reject)=>{
          let cb;
          const timer=setTimeout(()=>{video.cancelVideoFrameCallback(cb);reject(Error('Frame timeout '+target))},8000);
          const sample=(_,m)=>{
            if (Math.round(m.mediaTime*25)===target) {clearTimeout(timer);resolve(target)}
            else cb=video.requestVideoFrameCallback(sample);
          };
          cb=video.requestVideoFrameCallback(sample);
        });
        const pending=painted(cutOut*25);
        for(let i=0;i<60;i++) input(i%2 ? 2 : video.duration-2);
        input(cutIn);
        // Let the seek reach the element, then edit before it settles.
        const wasSeeking=await new Promise(resolve=>requestAnimationFrame(()=>{
          const seeking=video.seeking;
          document.querySelector('#cut').click();
          resolve(seeking);
        }));
        const afterCut=await pending;
        const restore=painted(cutIn*25);
        document.querySelector('#undo').click();
        const afterUndo=await restore;
        const rapid=painted(75);
        const beforeDrag=seeks.length;
        measureDrag=true;
        for (let i=0;i<60;i++) {
          input(i%2 ? 2 : video.duration-2);
          await new Promise(resolve=>setTimeout(resolve,16));
        }
        input(3);
        const afterScrub=await rapid;
        await new Promise(resolve=>setTimeout(resolve,100));
        const dragAssignments=seeks.length-beforeDrag;
        measureDrag=false;
        // The playhead is at 3 s, before the removal. Both edits retain that exact frame.
        const beforeEdit=seeks.length;
        const length=document.querySelector('#length');
        const originalLength=length.textContent;
        const settle=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        document.querySelector('#cut').click();
        await settle();
        if (length.textContent===originalLength) throw Error('Stationary cut did not change the timeline');
        document.querySelector('#undo').click();
        await settle();
        if (length.textContent!==originalLength) throw Error('Stationary undo did not restore the timeline');
        return {busySeekAssignments,dragAssignments,unchangedFrameAssignments:seeks.length-beforeEdit,wasSeeking,afterCut,afterUndo,afterScrub,finalSourceTime:video.currentTime,
          clock:document.querySelector('#clock').textContent,seeks};
      },{cutIn,cutOut});
      assert.ok(observed.wasSeeking);assert.equal(observed.finalSourceTime,3);
      assert.equal(observed.clock,'00:00:03.000');
      assert.equal(observed.busySeekAssignments,0,'Continuous scrubbing superseded an active seek');
      assert.equal(observed.unchangedFrameAssignments,0,'Edit restarted the current decoded frame');
      assert.deepEqual(observed.seeks.slice(0,3),[cutIn,cutOut,cutIn]);
      results.inputs.push({file,size:fs.statSync(path.join(fixtures,file)).size,...open,...observed});
    }
    await p.locator('#mediaFile').setInputFiles({name:'invalid.mp4',mimeType:'video/mp4',buffer:Buffer.from('bad MP4!')});
    await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('box length'));
    assert.equal(await p.locator('#name').innerText(),hourFixture);
    assert.equal(await p.locator('#play').isEnabled(),true);
    assert.deepEqual(errors,[]);
    fs.writeFileSync(output,JSON.stringify(results,null,2));
    console.log(results.inputs.map(r=>[r.file,r.first,r.index.bytesRead,r.index.moovOffset,r.seeks.length]));
  } finally {await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
