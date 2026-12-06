const fs=require('node:fs/promises');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const {chromium}=require(process.env.TEST_PLAYWRIGHT_PATH || 'playwright');
const {profileBrowser}=require('../random-access-001/memory.cjs');

const seconds=[1,1800,3599,1390,1400];
const file=path.resolve(process.argv[2]);
const folder=path.resolve(process.argv[3]);
const cycles=Number(process.argv[4] || 20);
const pixels=89*24;
function references(){
  return seconds.map(t=>execFileSync('ffmpeg',['-v','error','-ss',(t-0.04).toFixed(2),'-i',file,
    '-map','0:v:0','-frames:v','3','-vf','crop=89:24:8:8,format=gray','-f','rawvideo','-']));
}
function compare(image,reference){
  assert.equal(reference.length,pixels*3);
  const errors=[0,0,0];
  for(let n=0;n<3;n++)for(let i=0;i<pixels;i++){
    if((image[i]>=140)!==(reference[n*pixels+i]>=140))errors[n]++;
  }
  assert.ok(errors[1]<Math.min(errors[0],errors[2]),'Wrong or ambiguous burned number '+errors);
  return errors;
}

(async()=>{
  await fs.mkdir(folder,{recursive:true});
  const reference=references();
  const moduleUrl='data:text/javascript;base64,'+(await fs.readFile(path.join(__dirname,'frames.mjs'))).toString('base64');
  const workerSource=await fs.readFile(path.join(__dirname,'worker.mjs'),'utf8');
  const groups={
    main:['read','decode','draw','draw-cpu'],
    worker:['worker-decode','worker-draw'],
    hints:['worker-draw-low-delay','worker-draw-software-low-delay'],
    transfer:['worker-draw-rgba','worker-draw-bitmap'],
    isolated:['isolated-decode','isolated-draw'],
    hardware:['worker-draw-hardware'],
    still:['isolated-draw-image'],
    compact:['worker-draw','worker-draw-compact'],
    references:['worker-draw-references','isolated-draw-references']
  };
  const modes=groups[process.argv[5] || 'main'];
  assert.ok(modes,'Unknown experiment group');
  const cycleUrl='data:text/javascript;base64,'+(await fs.readFile(path.join(__dirname,'cycle.mjs'))).toString('base64');
  for(const mode of modes){
    const browser=await chromium.launch({channel:'chromium',args:['--in-process-gpu']});
    const result={mode,browser:browser.version(),fixture:path.basename(file),cycles:[]};
    let finish;
    try {
      const page=await browser.newPage();
      await page.goto(process.env.EDITOR_URL || 'http://127.0.0.1:4173');
      await page.evaluate(()=>{
        const picker=document.createElement('input');picker.type='file';picker.id='probe-file';picker.hidden=true;
        document.body.append(picker);
      });
      const session=await page.context().newCDPSession(page);
      const {root}=await session.send('DOM.getDocument');
      const {nodeId}=await session.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#probe-file'});
      finish=await profileBrowser(browser,path.join(folder,mode+'.ndjson'));
      for(let i=0;i<cycles;i++){
        const started=Date.now();
        await session.send('DOM.setFileInputFiles',{nodeId,files:[file]});
        const data=await page.evaluate(async({cycleUrl,...args})=>{
          const {runCycle}=await import(cycleUrl);
          return runCycle(args);
        },{cycleUrl,moduleUrl,workerSource,mode,seconds,samplePixels:i===0});
        for(const [j,seek] of data.seeks.entries())if(seek.label){
          seek.labelErrors=compare(seek.label,reference[j]);delete seek.label;
        }
        result.cycles.push({started,finished:Date.now(),...data});
      }
    } finally {
      try {if(finish)await finish(result.cycles);}
      finally {await browser.close();await fs.writeFile(path.join(folder,mode+'.json'),JSON.stringify(result,null,2));}
    }
    const sampled=result.cycles.filter(c=>c.memory);
    assert.ok(sampled.length,'Sampler missed the entire series');
    const peak=Math.max(...sampled.map(c=>c.memory.peak-c.memory.baseline))/2**20;
    console.log(mode,sampled.length,'sampled of',result.cycles.length,'cycles, peak delta MiB',peak);
  }
})().catch(err=>{console.error(err);process.exitCode=1;});
