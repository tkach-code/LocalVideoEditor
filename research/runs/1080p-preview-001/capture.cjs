const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require(process.env.TEST_PLAYWRIGHT_PATH || 'playwright');
const file = path.resolve(process.argv[2] || '.local/fixtures/short.mp4');
const output = process.argv[3] || '.local/av-capture';
(async()=>{
  await fs.mkdir(output,{recursive:true});
  const browser = await chromium.launch({channel:'chromium',ignoreDefaultArgs:['--mute-audio'],args:[
    '--in-process-gpu','--autoplay-policy=no-user-gesture-required',
    '--auto-select-tab-capture-source-by-title=Cutroom'
  ]});
  try {
    const page = await browser.newPage({viewport:{width:480,height:180},deviceScaleFactor:1});
    await page.goto(process.env.EDITOR_URL || 'http://127.0.0.1:4173');
    page.setDefaultTimeout(180000);
    const session=await page.context().newCDPSession(page);
    const {root}=await session.send('DOM.getDocument');
    const {nodeId}=await session.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#mediaFile'});
    await session.send('DOM.setFileInputFiles',{nodeId,files:[file]});
    await page.waitForFunction(()=>document.querySelector('#trust').textContent==='Source verified.');
    // Capture only the top-left portion of the actual rendered video at native scale.
    await page.addStyleTag({content:'video#video{position:fixed;inset:0 auto auto 0;width:1920px;height:1080px;max-width:none;z-index:1000}'}); 
    await page.evaluate(()=>{
      const button = document.createElement('button'); button.id='captureConsent';
      button.textContent='Capture test tab'; button.style='position:fixed;top:0;right:0;z-index:2000';
      button.onclick=async()=>{
        try {
          const stream=await navigator.mediaDevices.getDisplayMedia({video:{displaySurface:'browser',frameRate:60},audio:{autoGainControl:false,noiseSuppression:false,echoCancellation:false},preferCurrentTab:true});
          if(stream.getVideoTracks()[0].getSettings().displaySurface!=='browser'||!stream.getAudioTracks().length) {
            stream.getTracks().forEach(track=>track.stop());
            throw Error('A tab picture and its audio are required.');
          }
          window.captureStreamForTest=stream;
        }catch(e){window.captureError=String(e)}
        button.remove();
      };
      document.body.appendChild(button);
    });
    await page.click('#captureConsent');
    await page.waitForFunction(()=>window.captureStreamForTest||window.captureError);
    const settings=await page.evaluate(()=>{
      if(window.captureError)throw Error(window.captureError);
      return window.captureStreamForTest.getTracks().map(t=>({kind:t.kind,...t.getSettings()}));
    });
    const data={browser:browser.version(),settings:settings.map(({deviceId,groupId,...rest})=>rest),runs:[]};
    const count=Number(process.argv[4]||1);
    if(!Number.isSafeInteger(count)||count<1)throw Error('Provide a positive number of edited trials.');
    for (let trial=0;trial<=count;trial++) {
      const mode=trial===0?'control':trial===1?'edit':'edit-'+trial;
      const result=await page.evaluate(async trial=>{
        const video=document.querySelector('video');
        const cutIn=video.duration>60?1390:7, cutOut=cutIn+10;
        if (trial===1) {
          document.querySelector('#from').value=cutIn; document.querySelector('#to').value=cutOut;
          document.querySelector('#cut').click();
        }
        const seek=document.querySelector('#seek');
        seek.value=(cutIn-0.65)*1e6;seek.dispatchEvent(new Event('input'));
        await new Promise(r=>setTimeout(r,400));
        const recorder=new MediaRecorder(window.captureStreamForTest,{
          mimeType:'video/webm;codecs=vp8,opus',videoBitsPerSecond:3000000
        });
        const chunks=[];
        recorder.ondataavailable=({data})=>chunks.push(data);
        const done=new Promise((resolve,reject)=>{
          recorder.onstop=()=>resolve(new Blob(chunks,{type:'video/webm'}));
          recorder.onerror=e=>reject(Error(e.error?.message||'Recording failed'));
        });
        performance.clearMarks('cutroom:prepared-switch');
        recorder.start(250);
        await new Promise(r=>setTimeout(r,250));
        document.querySelector('#play').click();
        const stopAt=performance.now()+22000;
        while(document.querySelector('#video').currentTime<cutOut+0.75 && performance.now()<stopAt)
          await new Promise(r=>setTimeout(r,10));
        if(document.querySelector('#video').currentTime<cutOut+0.75)throw Error('Playback timed out.');
        document.querySelector('#play').click();
        await new Promise(r=>setTimeout(r,250)); recorder.stop();
        const blob=await done;
        return await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(blob)});
      },trial);
      const bytes=Buffer.from(result,'base64');
      await fs.writeFile(path.join(output,mode+'.webm'),bytes);
      data.runs.push({mode,bytes:bytes.length,preparedSwitch:await page.evaluate(()=>performance.getEntriesByName('cutroom:prepared-switch').length>0)});
    }
    await fs.writeFile(path.join(output,'capture.json'),JSON.stringify(data,null,2));
    console.log(JSON.stringify(data));
  } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});


