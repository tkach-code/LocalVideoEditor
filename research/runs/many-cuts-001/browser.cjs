const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.TEST_PLAYWRIGHT_PATH || 'playwright');

(async () => {
  const count = 2000;
  const project = {
    version: 1,
    source: {name: 'hour.mp4', size: 10e9, durationUs: 3600e6, fingerprint: '0'.repeat(64)},
    cuts: Array.from({length: count}, (_, i) => [(count-i)*1e6, (count-i)*1e6+250000])
  };
  const media=process.env.MANY_CUTS_MEDIA, saved=process.env.MANY_CUTS_PROJECT;
  if (media || saved) {
    assert.ok(media && saved, 'Pass both the fixture and its saved project');
    project.source=JSON.parse(await fs.readFile(saved,'utf8')).source;
  }
  const browser = await chromium.launch({channel: 'chromium'});
  try {
    const page = await browser.newPage();
    await page.goto(process.env.EDITOR_URL || 'http://127.0.0.1:4173');
    await page.locator('#projectFile').setInputFiles({
      name:'project.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(project))
    });
    await page.waitForFunction(count => document.querySelector('#parts').children.length === count+1, count);
    if (media) {
      await page.evaluate(()=>document.querySelector('#relink').click());
      const session=await page.context().newCDPSession(page);
      const {root}=await session.send('DOM.getDocument');
      const {nodeId}=await session.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#mediaFile'});
      await session.send('DOM.setFileInputFiles',{nodeId,files:[path.resolve(media)]});
      await page.waitForFunction(()=>!document.querySelector('#play').disabled);
      assert.match(await page.locator('#trust').innerText(),/Verifying source/);
    }
    const trials = await page.evaluate(async attached => {
      const list = document.querySelector('#parts');
      const original = Array.from(list.children, node => node.textContent);
      const trials = [];
      for (let i=0; i<20; i++) {
        const first = list.firstElementChild, last = list.lastElementChild;
        document.querySelector('#from').value = 100.1;
        document.querySelector('#to').value = 101.8;
        const start = performance.now();
        document.querySelector('#cut').click();
        const cutMs = performance.now()-start;
        if (list.children.length >= original.length) throw Error('Expected a multi-segment cut');
        if (attached) await new Promise(requestAnimationFrame);
        const undoStart = performance.now();
        document.querySelector('#undo').click();
        const undoMs = performance.now()-undoStart;
        if (list.children.length !== original.length ||
            !original.every((label, index) => list.children[index].textContent === label))
          throw Error('Undo changed the retained intervals');
        if (attached) await new Promise(requestAnimationFrame);
        trials.push({cutMs, undoMs, keptEndpoints:first===list.firstElementChild && last===list.lastElementChild});
      }
      // Complete removal and restoration also exercise an empty destination list.
      document.querySelector('#from').value = 0;
      document.querySelector('#to').value = Number(document.querySelector('#seek').max)/1e6;
      document.querySelector('#cut').click();
      if (list.children.length) throw Error('Complete deletion left retained rows');
      document.querySelector('#undo').click();
      if (list.children.length !== original.length ||
          !original.every((label, index) => list.children[index].textContent === label))
        throw Error('Complete undo did not rebuild the original list');
      return trials;
    },Boolean(media));
    await fs.writeFile(process.argv[2], JSON.stringify({browser:browser.version(),segments:count+1,source:media?project.source.name:null,trials},null,2));
    if(process.argv[3] !== '--baseline')assert.ok(trials.every(t => t.keptEndpoints));
    console.log('20 multi-segment cut/undo pairs; endpoints retained:',trials.filter(t=>t.keptEndpoints).length);
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
