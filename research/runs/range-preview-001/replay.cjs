const assert = require('node:assert/strict');

async function rangeReplay(page, session, file, profile) {
  assert.equal(profile.cycles.length,1);
  const cycle=profile.cycles[0];
  const trace=cycle.rangeTrace;
  assert.ok(trace.length && trace.length===cycle.rangePreview.requests);
  // A separate input keeps the editor, its native decoder and its verifier idle.
  await page.evaluate(()=>{
    const input=document.createElement('input');
    input.type='file';input.id='replay-source';input.hidden=true;
    document.body.append(input);
  });
  const {root}=await session.send('DOM.getDocument');
  const {nodeId}=await session.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#replay-source'});
  return async function runCycle(){
    const started=Date.now();
    await session.send('DOM.setFileInputFiles',{nodeId,files:[file]});
    const bytes=await page.evaluate(async trace=>{
      const {openPreview,closePreview}=await import('/dist/preview-source.js');
      const picker=document.querySelector('#replay-source');
      const url=await openPreview(picker.files[0]);
      const start=performance.now();
      let bytes=0;
      try {
        await Promise.all(trace.map(async ({range,at})=>{
          const delay=at-trace[0].at-(performance.now()-start);
          if(delay>0)await new Promise(resolve=>setTimeout(resolve,delay));
          const response=await fetch(url,{headers:{Range:range}});
          if(response.status!==206)throw Error('Replay response '+response.status);
          const reader=response.body.getReader();
          try {
            for(let item=await reader.read();!item.done;item=await reader.read())bytes+=item.value.length;
          } finally {reader.releaseLock();}
        }));
      } finally {closePreview(url);picker.value='';}
      if(document.querySelector('#video').currentSrc)throw Error('Replay unexpectedly loaded a player');
      return bytes;
    },trace);
    assert.equal(bytes,cycle.rangePreview.bytesOffered);
    return {started,closed:Date.now(),requests:trace.length,bytes};
  };
}

module.exports={rangeReplay};
