const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {chromium} = require(process.env.TEST_PLAYWRIGHT_PATH || 'playwright');
const source = path.resolve(process.argv[2]);
const out = path.resolve(process.argv[3]);
const cycles = Number(process.argv[4] || 20);
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{
  await fs.mkdir(out,{recursive:true});
  const args=['--autoplay-policy=no-user-gesture-required'];
  if(process.env.DEFAULT_GPU_PROCESS!=='1')args.push('--in-process-gpu');
  const browser = await chromium.launch({channel:'chromium',args});
  let sampler, finished;
  try {
    const page=await browser.newPage();
    if(process.env.TRACE_RANGES==='1'){
      await page.addInitScript(()=>{
        window.rangeTrace=[];
        navigator.serviceWorker.addEventListener('message',({data})=>{
          if(data?.type==='preview-file' && data.method==='GET'){
            window.rangeTrace.push({range:data.range,at:Date.now()});
          }
        });
      });
    }
    await page.goto(process.env.EDITOR_URL || 'http://127.0.0.1:4173');
    const pageSession=await page.context().newCDPSession(page);
    const browserSession=await browser.newBrowserCDPSession();
    const {processInfo}=await browserSession.send('SystemInfo.getProcessInfo');
    const root=processInfo.find(p=>p.type==='browser').id;
    const raw=path.join(out,'memory.ndjson');
    sampler=spawn('python',[path.join(__dirname,'process_memory.py'),root,raw],{stdio:['pipe','pipe','inherit']});
    finished=once(sampler,'exit');
    await Promise.race([once(sampler.stdout,'data'),finished.then(()=>{throw Error('Sampler exited before baseline')})]);
    const baselineStart=Date.now();
    await delay(1500);
    const baselineEnd=Date.now();
    const result={browser:browser.version(),args,fixture:path.basename(source),bytes:(await fs.stat(source)).size,
      pauseVerification:process.env.PAUSE_VERIFICATION==='1',baselineStart,baselineEnd,cycles:[],caseFailures:[],
      processTypes:Object.fromEntries(processInfo.map(({id,type})=>[id,type]))};
    // A saved project without its original digest permits preview without starting a hash.
    let provisionalProject;
    if(process.env.PROVISIONAL_PROJECT){
      assert.ok(!result.pauseVerification);
      const project=JSON.parse(await fs.readFile(process.env.PROVISIONAL_PROJECT,'utf8'));
      delete project.source.blockDigestV1;
      project.cuts=[];
      provisionalProject={name:'provisional.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))};
      result.provisionalPreview=true;
    }
    const {root:dom}=await pageSession.send('DOM.getDocument');
    const {nodeId}=await pageSession.send('DOM.querySelector',{nodeId:dom.nodeId,selector:'#mediaFile'});
    let replay;
    if(process.env.REPLAY_PROFILE){
      const recorded=JSON.parse(await fs.readFile(process.env.REPLAY_PROFILE,'utf8'));
      assert.equal(recorded.bytes,result.bytes);
      const {rangeReplay}=require('../range-preview-001/replay.cjs');
      replay=await rangeReplay(page,pageSession,source,recorded);
      result.replayedProfile=path.basename(path.dirname(process.env.REPLAY_PROFILE));
    }
    for(let i=0;i<cycles;i++){
      if(replay){
        result.cycles.push(await replay());
        continue;
      }
      if(provisionalProject){
        await page.locator('#projectFile').setInputFiles(provisionalProject);
        await page.locator('#relink').waitFor();
        await page.evaluate(()=>document.querySelector('#relink').click());
      }
      const started=Date.now();
      await pageSession.send('DOM.setFileInputFiles',{nodeId,files:[source]});
      await page.waitForFunction(()=>!document.querySelector('#play').disabled);
      if(process.env.PAUSE_VERIFICATION==='1') await page.click('#verify');
      if(provisionalProject)assert.match(await page.locator('#trust').innerText(),/no completed source digest/);
      const opened=Date.now();
      const frame=await page.evaluate(async()=>{
        const video=document.querySelector('video'), slider=document.querySelector('#seek');
        const set=t=>{slider.value=t*1e6;slider.dispatchEvent(new Event('input'))};
        async function seek(project, expected) {
          set(project);
          const deadline=performance.now()+12000;
          while(video.seeking || video.readyState<2 || Math.round(video.currentTime*25)!==expected){
            if(performance.now()>deadline)throw Error('Seek timeout for '+expected+' at '+video.currentTime);
            await new Promise(resolve=>setTimeout(resolve,16));
          }
          return Math.round(video.currentTime*25);
        }
        document.querySelector('#from').value=1390;document.querySelector('#to').value=1400;
        document.querySelector('#cut').click();
        const len=document.querySelector('#length').textContent;
        const cut=Date.now();
        const seen=[];
        for(const [project,expected] of [[1,25],[1790,45000],[3589,89975],[1390,35000]]){
          seen.push(await seek(project,expected));
        }
        const scrubbed=Date.now();
        // Exercise playback across the cut after the four random seeks.
        performance.clearMarks('cutroom:prepared-switch');
        set(1389.7);
        document.querySelector('#play').click();
        const deadline=performance.now()+8000;
        while(document.querySelector('#video').currentTime<1400.2 && performance.now()<deadline)await new Promise(r=>setTimeout(r,20));
        const played=document.querySelector('#video').currentTime>=1400.2;
        document.querySelector('#play').click();
        document.querySelector('#undo').click();
        return {cut,scrubbed,undone:Date.now(),len,seen,played,preparedSwitch:performance.getEntriesByName('cutroom:prepared-switch').length>0,restored:document.querySelector('#length').textContent};
      });
      assert.equal(frame.len,'00:59:50.000');assert.ok(frame.played);assert.equal(frame.restored,'01:00:00.000');
      const processes=await browserSession.send('SystemInfo.getProcessInfo');
      for(const {id,type} of processes.processInfo)result.processTypes[id]=type;
      await page.click('#close');
      assert.ok(await page.locator('#play').isDisabled());
      assert.equal(await page.locator('#video').getAttribute('src'),null);
      const closed=Date.now();
      const rangePreview=await page.evaluate(()=>performance.getEntriesByName('cutroom:range-preview').at(-1)?.detail);
      const rangeTrace=process.env.TRACE_RANGES==='1' ? await page.evaluate(()=>window.rangeTrace.splice(0)) : undefined;
      result.cycles.push({started,opened,closed,...frame,rangePreview,rangeTrace});
    }
    const idleStart=Date.now();
    await delay(30000);
    result.idleEnd=Date.now();
    sampler.stdin.end();
    const [exit]=await finished; assert.equal(exit,0);
    const samples=(await fs.readFile(raw,'utf8')).trim().split('\n').map(JSON.parse);
    const baselineSamples=samples.filter(r=>r.t>=baselineStart && r.t<baselineEnd);
    assert.ok(baselineSamples.length>=5);
    const values=baselineSamples.map(r=>r.private).sort((a,b)=>a-b);
    result.baseline=values[Math.floor(values.length/2)];
    const active=samples.filter(r=>r.t>=baselineEnd && r.t<=idleStart);
    result.peak=Math.max(...active.map(r=>r.private));result.delta=result.peak-result.baseline;
    if(active[0].gpu){
      result.gpu={};
      for(const name of Object.keys(active[0].gpu)){
        const levels=baselineSamples.map(s=>s.gpu[name]).sort((a,b)=>a-b);
        result.gpu[name]={baseline:levels[Math.floor(levels.length/2)],peak:Math.max(...active.map(s=>s.gpu[name]))};
      }
    }
    result.afterIdle=samples.at(-1).private;
    result.unreadableSamples=samples.filter(r=>r.unreadable.length).length;
    result.samples=samples.length;
    await fs.writeFile(path.join(out,'profile.json'),JSON.stringify(result,null,2));
    console.log(result.fixture,result.cycles.length,'cycles, peak delta MiB',result.delta/2**20,'after idle MiB',(result.afterIdle-result.baseline)/2**20,'unreadable',result.unreadableSamples);
  } finally { if(sampler&&!sampler.stdin.writableEnded)sampler.stdin.end(); await browser.close() }
})().catch(err=>{console.error(err);process.exitCode=1});

