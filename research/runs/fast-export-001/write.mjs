import {openAsBlob} from 'node:fs';
import {open} from 'node:fs/promises';
import {planExport, writeExport} from '../../../dist/export.js';

const [input, output, duration, from, to] = process.argv.slice(2);
const file = await openAsBlob(input);
const requested = [[0, Number(from)*1e6], [Number(to)*1e6, Number(duration)*1e6]].filter(([a,b])=>b>a);
const started = performance.now();
const plan = await planExport(file, requested, Number(duration)*1e6);
const planned = performance.now();
const handle = await open(output,'wx');
let maxWrite = 0;
const sink = new WritableStream({
  async write(part) {
    const bytes=part instanceof Blob ? new Uint8Array(await part.arrayBuffer()) : part;
    maxWrite=Math.max(maxWrite,bytes.length);
    await handle.writeFile(bytes);
  },
  close:()=>handle.close(), abort:()=>handle.close()
});
await writeExport(file,plan,sink.getWriter(),new AbortController().signal,()=>{});
console.log(JSON.stringify({input, output, durationUs:plan.outputUs, adjustments:plan.adjustments,
  bytes:plan.bytes, sourceSpans:plan.spans.length, maxWrite, planMs:planned-started, writeMs:performance.now()-planned}));
