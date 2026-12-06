const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');

async function profileBrowser(browser, raw) {
  const session=await browser.newBrowserCDPSession();
  const {processInfo}=await session.send('SystemInfo.getProcessInfo');
  const pid=processInfo.find(p=>p.type==='browser').id;
  await session.detach();
  const proc=spawn('python',[path.join(__dirname,'../1080p-preview-001/process_memory.py'),pid,raw],
    {stdio:['pipe','pipe','inherit']});
  const done=once(proc,'exit');
  await Promise.race([once(proc.stdout,'data'),done.then(()=>{throw Error('Memory sampler exited early');})]);
  const start=Date.now();
  await new Promise(resolve=>setTimeout(resolve,1500));
  const end=Date.now();
  return async trials=>{
    proc.stdin.end();
    assert.equal((await done)[0],0);
    const samples=(await fs.readFile(raw,'utf8')).trim().split('\n').map(JSON.parse);
    const baseline=samples.filter(s=>s.t>=start && s.t<end);
    const idle=baseline.map(s=>s.private).sort((a,b)=>a-b);
    assert.ok(idle.length>=5);
    for(const trial of trials){
      const active=samples.filter(s=>s.t>=trial.started && s.t<=trial.finished);
      if(!active.length)continue;
      trial.memory={baseline:idle[Math.floor(idle.length/2)],peak:Math.max(...active.map(s=>s.private)),
        samples:active.length,unreadable:active.filter(s=>s.unreadable.length).length,raw:path.basename(raw)};
      if(active[0].gpu){
        trial.memory.gpu={};
        for(const name of Object.keys(active[0].gpu)){
          const levels=baseline.map(s=>s.gpu[name]).sort((a,b)=>a-b);
          trial.memory.gpu[name]={baseline:levels[Math.floor(levels.length/2)],peak:Math.max(...active.map(s=>s.gpu[name]))};
        }
      }
    }
  };
}

module.exports={profileBrowser};
