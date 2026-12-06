const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.TEST_PLAYWRIGHT_PATH || 'playwright');

(async () => {
  const fixture = path.resolve(process.argv[2] || '.local/fixtures/short.mp4');
  const bytes = await fs.readFile(fixture);
  const changed = Buffer.from(bytes);
  // Change media outside all three quick fingerprint samples in the reference fixture.
  changed[1024 * 1024] ^= 1;
  const browser = await chromium.launch({args:['--in-process-gpu']});
  try {
    const page = await browser.newPage();
    // Hold each verification at dispatch so short fixtures exercise pending/cancelled states.
    await page.addInitScript(() => {
      const NativeWorker = Worker;
      window.Worker = class extends NativeWorker {
        postMessage(message, ...rest) {
          if (message.operation === 'verify') {
            window.runVerification = () => super.postMessage(message, ...rest);
          } else super.postMessage(message, ...rest);
        }
      };
    });
    await page.goto(process.env.EDITOR_URL || 'http://127.0.0.1:4173');
    const eligible = () => page.evaluate(async () => (await import('/dist/editor.js')).sourceForExport()?.name ?? null);
    const run = () => page.evaluate(() => window.runVerification());
    const trust = text => page.waitForFunction(text => document.querySelector('#trust').textContent.includes(text), text);
    const save = async () => {
      const [download] = await Promise.all([page.waitForEvent('download'),page.click('#save')]);
      return JSON.parse(await fs.readFile(await download.path(), 'utf8'));
    };
    const open = async project => {
      await page.locator('#projectFile').setInputFiles({name:'edit.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))});
      await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Project opened.'));
      await page.locator('#relink').waitFor();
      assert.equal(await eligible(), null);
    };
    const connect = async file => {
      await page.evaluate(() => document.querySelector('#relink').click());
      await page.locator('#mediaFile').setInputFiles(file);
    };
    assert.equal(await eligible(),null);
    await page.locator('#mediaFile').setInputFiles(fixture);
    await trust('Verifying source');
    await page.fill('#from','2'); await page.fill('#to','3'); await page.click('#cut');
    const interrupted = await save();
    assert.equal(interrupted.source.blockDigestV1,undefined);
    assert.equal(await eligible(),null);
    await run(); await trust('Source verified.');
    assert.equal(await eligible(),path.basename(fixture));
    const verified = await save();

    await open(verified); await connect(fixture); await trust('Verifying source');
    assert.equal(await eligible(),null);
    await page.click('#verify'); await trust('paused');
    assert.equal(await eligible(),null);
    await page.click('#verify'); await trust('Verifying source'); await run(); await trust('Source verified.');
    assert.equal(await eligible(),path.basename(fixture));

    const modifiedFile = {name:'changed.mp4',mimeType:'video/mp4',buffer:changed};
    await open(verified); await connect(modifiedFile); await trust('Verifying source');
    assert.ok(await page.locator('#play').isEnabled()); assert.equal(await eligible(),null);
    await run(); await trust('Full verification failed');
    assert.ok(await page.locator('#play').isDisabled()); assert.equal(await eligible(),null);
    assert.deepEqual((await save()).cuts, verified.cuts);
    const measure = await page.evaluate(()=>performance.getEntriesByName('cutroom:verification').at(-1).detail);
    assert.deepEqual(measure,{bytesHashed:bytes.length,sourceBytes:bytes.length,cancelled:false});

    await open(interrupted); await connect(modifiedFile); await trust('no completed source digest');
    assert.ok(await page.locator('#play').isEnabled()); assert.equal(await eligible(),null);
    await page.click('#verify'); await trust('Verifying source');
    assert.equal(await eligible(),null);
    const pending = await save();
    assert.equal(pending.source.retrusted,undefined);
    assert.equal(pending.source.blockDigestV1,undefined);
    await run(); await trust('Verified against the newly trusted source.');
    assert.equal(await eligible(),'changed.mp4');
    const trusted = await save();
    assert.equal(trusted.source.retrusted,true);
    assert.notEqual(trusted.source.blockDigestV1,verified.source.blockDigestV1);
    assert.deepEqual(trusted.cuts,verified.cuts);
    await open(trusted); await connect(modifiedFile); await trust('Verifying source');
    assert.equal(await eligible(),null); await run(); await trust('Verified against the newly trusted source.');
    assert.equal(await eligible(),'changed.mp4');
    await page.click('#close'); assert.equal(await eligible(),null);
    console.log('Passed initial verification, interrupted save, pause/retry, mismatch, explicit re-trust, reopen and close.');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
