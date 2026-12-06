const fs = require('node:fs/promises');
const path = require('node:path');
const {spawn,execFile} = require('node:child_process');
const execute = require('node:util').promisify(execFile);
const readline = require('node:readline');
const {profileBrowser} = require('./memory.cjs');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.TEST_PLAYWRIGHT_PATH || 'playwright');

const fixtures = path.resolve(process.argv[2] || '.local/fixtures');
const output = process.argv[3] || '.local/random-access.json';
const pairs = Number(process.argv[4] || 20);
assert.ok(Number.isInteger(pairs) && pairs>0);
const url = process.env.EDITOR_URL || 'http://127.0.0.1:4173';

async function measure(page, session, file, trial, disk) {
  await page.evaluate(()=>{
    const old=document.querySelector('#video');
    window.previewRanges=[];
    window.opened=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{observer.disconnect();reject(Error('First frame timed out'));},10000);
      const observer=new MutationObserver(()=>{
        const video=document.querySelector('#video');
        if(video===old)return;
        observer.disconnect();
        video.requestVideoFrameCallback((now,m)=>{
          clearTimeout(timer);
          resolve({frame:Math.round(m.mediaTime*25),ms:now-window.selected,rangeEnd:window.previewRanges.length});
        });
      });
      observer.observe(old.parentElement,{childList:true});
      document.querySelector('#mediaFile').addEventListener('change',()=>window.selected=performance.now(),{capture:true,once:true});
    });
  });
  const {root}=await session.send('DOM.getDocument');
  const {nodeId}=await session.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#mediaFile'});
  const before=await disk();
  trial.started=Date.now();
  try {
    await session.send('DOM.setFileInputFiles',{nodeId,files:[file]});
    trial.open=await page.evaluate(()=>window.opened);
    assert.equal(trial.open.frame,0);
    trial.inspection=await page.evaluate(()=>performance.getEntriesByName('cutroom:inspect').at(-1).detail);
    for(const seconds of [1,1800,3599]){
      const observation=await page.evaluate(seconds=>new Promise((resolve,reject)=>{
        const video=document.querySelector('#video'), slider=document.querySelector('#seek');
        const started=performance.now();
        const timer=setTimeout(()=>{video.cancelVideoFrameCallback(callback);reject(Error('Frame timeout at '+seconds));},10000);
        const frame=(_,m)=>{
          const id=Math.round(m.mediaTime*25);
          if(id===seconds*25){clearTimeout(timer);resolve({seconds,frame:id,ms:performance.now()-started,rangeEnd:window.previewRanges.length});}
          else callback=video.requestVideoFrameCallback(frame);
        };
        let callback=video.requestVideoFrameCallback(frame);
        slider.value=seconds*1e6;
        slider.dispatchEvent(new Event('input'));
      }),seconds);
      trial.seeks.push(observation);
    }
  } finally {
    trial.finished=Date.now();
    trial.volumeReadBytes=(await disk())-before;
    if(await page.locator('#close').isEnabled()){
      await page.click('#close');
      assert.equal(await page.locator('#video').getAttribute('src'),null);
    }
    trial.ranges=await page.evaluate(()=>window.previewRanges);
  }
}

(async()=>{
  const proc=spawn('python',[path.join(__dirname,'volume_reads.py'),path.parse(fixtures).root.slice(0,2)],{stdio:['pipe','pipe','inherit']});
  const lines=readline.createInterface({input:proc.stdout})[Symbol.asyncIterator]();
  async function disk(){
    proc.stdin.write('\n');
    const next=await lines.next();
    if(next.done)throw Error('Volume counter stopped');
    return Number(next.value);
  }
  const newCopy=process.env.UNCACHED_COPY==='1';
  const results={url,pairs,osCache:newCopy?'fresh unbuffered copy':'uncontrolled',trials:[]};
  try {
    await disk();
    for(let pair=1;pair<=pairs;pair++){
      for(const size of pair%2 ? [1,10] : [10,1]){
        const original=path.join(fixtures,'hour'+size+'-1080.mp4');
        const temp=newCopy ? await fs.mkdtemp(path.join(fixtures,'cold-')) : null;
        const file=temp ? path.join(temp,path.basename(original)) : original;
        let browser,finishProfile;
        const block=[];
        try {
          if(temp)await execute('python',[path.join(__dirname,'copy_uncached.py'),original,file]);
          browser=await chromium.launch({channel:'chromium',args:['--in-process-gpu']});
          results.browser=browser.version();
          const page=await browser.newPage();
          if(url.endsWith('#preview=range')){
            await page.addInitScript(()=>navigator.serviceWorker.addEventListener('message',({data})=>{
              if(data.type==='preview-file' && data.method==='GET')window.previewRanges?.push(data.range);
            }));
          }
          await page.goto(url);
          if(process.env.MEMORY_PROFILE==='1')finishProfile=await profileBrowser(browser,output+'.'+pair+'-'+size+'.ndjson');
          const session=await page.context().newCDPSession(page);
          for(const phase of ['fresh-browser','immediate-reopen']){
            const trial={pair,size,phase,seeks:[]};
            results.trials.push(trial);
            block.push(trial);
            try {await measure(page,session,file,trial,disk);}
            catch(error){trial.error=String(error);console.error(pair,size,phase,trial.error);}
          }
        } finally {
          try {if(finishProfile)await finishProfile(block);}
          finally {await browser?.close();}
          if(temp){
            await fs.rm(file,{force:true});
            await fs.rmdir(temp);
          }
        }
        await fs.writeFile(output,JSON.stringify(results,null,2));
      }
    }
    if(results.trials.some(t=>t.error))process.exitCode=1;
    console.log(results.trials.length,'opens;',results.trials.filter(t=>t.error).length,'failed');
  } finally {proc.stdin.end();}
})().catch(err=>{console.error(err);process.exitCode=1;});
