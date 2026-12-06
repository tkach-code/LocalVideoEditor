import {openEmptyOutput} from '../dist/export-output.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {ExactExportRequired, writeExport, planExport, readExportIndex, checkIdr} from '../dist/export.js';

const file = new Blob([new Uint8Array(9*1024*1024)]);
const plan = {bytes:file.size+648,ftyp:new Uint8Array(32),mdat:new Uint8Array(16),moov:new Uint8Array(600),
  spans:[{start:0,end:file.size}]};

test('packet copy awaits every bounded write and commits only after the index', async()=>{
  const sizes=[];
  let active=0, maxActive=0, closed=false;
  const sink=new WritableStream({
    async write(data) {
      maxActive=Math.max(maxActive,++active);
      await new Promise(resolve=>setTimeout(resolve,2));
      sizes.push(data instanceof Blob?data.size:data.byteLength);
      active--;
    },
    close(){closed=true;}
  });
  let final=0;
  await writeExport(file,plan,sink.getWriter(),new AbortController().signal,n=>{final=n;});
  assert.equal(closed,true);
  assert.equal(maxActive,1);
  assert.deepEqual(sizes,[32,16,4194304,4194304,1048576,600]);
  assert.equal(final,file.size+648);
  assert.equal(sink.locked,false);
});

test('cancellation discards staged output without closing the sink', async()=>{
  const controller=new AbortController();
  let aborted=false,committed=false;
  const sink=new WritableStream({abort(){aborted=true;},close(){committed=true;}});
  await assert.rejects(writeExport(file,plan,sink.getWriter(),controller.signal,
    n=>{if(n>48)controller.abort();}),{name:'AbortError'});
  assert.equal(aborted,true);assert.equal(committed,false);assert.equal(sink.locked,false);
});

test('out-of-space and finalization failures propagate to the caller', async()=>{
  for (const failure of ['write','close']) {
    let written=0;
    const sink=new WritableStream({
      write(){if(++written===3 && failure==='write')throw Error('space exhausted');},
      close(){if(failure==='close')throw Error('finalization failed');}
    });
    await assert.rejects(writeExport(file,plan,sink.getWriter(),new AbortController().signal,()=>{}),
      failure==='write'?/space exhausted/:/finalization failed/);
    assert.equal(sink.locked,false);
  }
});

test('packet copy preserves a shorter AAC ending and rejects an unaligned interior cut', async () => {
  const source = new Blob([await readFile(new URL('./fixtures/short-audio.mp4', import.meta.url))]);
  await assert.rejects(planExport(source, [[0,700000],[1300000,3000000]], 3000000), ExactExportRequired);
  const plan = await planExport(source, [[0,3000000]], 3000000);
  const output = [];
  const sink = new WritableStream({write(chunk) { output.push(chunk); }}).getWriter();
  await writeExport(source, plan, sink, new AbortController().signal, () => {});
  const {a,v,scale} = await readExportIndex(new Blob(output), 3000000);
  const duration = t => new DataView(t.tkhd.buffer, t.tkhd.byteOffset).getUint32(28) / scale;
  assert.equal(duration(v), 3);
  assert.equal(duration(a), 2.94);
  assert.equal((a.decode.at(-1)-a.origin)/a.scale, 2.94);
});

test('packet copy rejects an open GOP with an immediate-recovery I slice', async () => {
  const file = new Blob([Uint8Array.of(0,0,0,5,6,6,1,0xc4,0x80,0,0,0,2,0x41,0x88)]);
  await assert.rejects(checkIdr(file, {offsets:[0], sizes:[file.size], nalWidth:4}, 0), /requires re-encoding/);
});

test('both export modes protect a destination changed during lock acquisition', async () => {
  const signal = new AbortController().signal;
  const handle = {
    async getFile() { return { size: 10 }; },
    async createWritable() { assert.fail('populated destination opened for writing'); }
  };
  await assert.rejects(openEmptyOutput(handle, signal), /new, empty/);

  let size = 0;
  let abortReason;
  handle.getFile = async () => ({ size });
  handle.createWritable = async options => {
    assert.equal(options.mode, 'exclusive');
    size = 10;
    return new WritableStream({ abort(reason) { abortReason = reason; } });
  };
  await assert.rejects(openEmptyOutput(handle, signal), /destination changed/);
  assert.match(abortReason.message, /destination changed/);
});

test('cancellation while opening the destination discards the staged write', async () => {
  const controller = new AbortController();
  let abortReason;
  const handle = {
    async getFile() { return { size: 0 }; },
    async createWritable() {
      controller.abort();
      return new WritableStream({ abort(reason) { abortReason = reason; } });
    }
  };
  await assert.rejects(openEmptyOutput(handle, controller.signal), { name: 'AbortError' });
  assert.equal(abortReason, controller.signal.reason);
});
