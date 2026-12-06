import {openAsBlob} from 'node:fs';
import {open} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {planExport,writeExport} from '../../../dist/export.js';

const [source,output,duration,from,to]=process.argv.slice(2);
const file=await openAsBlob(source), handle=await open(output,'r');
try {
  const segments=[[0,Number(from)*1e6],[Number(to)*1e6,Number(duration)*1e6]].filter(([a,b])=>b>a);
  const plan=await planExport(file,segments,Number(duration)*1e6);
  assert.equal((await handle.stat()).size,plan.bytes);
  const buffer=Buffer.alloc(4*1024*1024);
  let position=0;
  const sink=new WritableStream({async write(part){
    const expected=part instanceof Blob?new Uint8Array(await part.arrayBuffer()):part;
    let n=0;
    while(n<expected.length){
      const {bytesRead}=await handle.read(buffer,n,expected.length-n,position+n);
      assert.ok(bytesRead>0);n+=bytesRead;
    }
    assert.ok(buffer.subarray(0,n).equals(expected),'Output mismatch at '+position);
    position+=n;
  }});
  await writeExport(file,plan,sink.getWriter(),new AbortController().signal,()=>{});
  console.log(JSON.stringify({source,output,identicalBytes:position}));
} finally {await handle.close();}
