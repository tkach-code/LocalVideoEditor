import {openAsBlob} from 'node:fs';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {planExport} from '../../../dist/export.js';

const file=await openAsBlob(process.argv[2]);
const sec=intervals=>intervals.map(pair=>pair.map(t=>Math.round(t*1e6)));
const examples=[
  {asked:[[0,24]],kept:[[0,24]]},
  {asked:[[0,5.12],[10.24,24]],kept:[[0,5.12],[10.24,24]]},
  {asked:[[7,24]],kept:[[10.24,24]]},
  {asked:[[0,17]],kept:[[0,15.36]]},
  {asked:[[0,5.12],[7,8],[17,24]],kept:[[0,5.12],[20.48,24]]},
  {asked:[[0,2],[5.3,6],[9,9.3]],kept:[]}
];
for(const {asked,kept} of examples){
  const task=planExport(file,sec(asked),24e6);
  if(!kept.length){await assert.rejects(task,/no media survives/);continue;}
  const plan=await task;
  assert.deepEqual(plan.adjustments.flatMap(a=>a.retained?[a.retained]:[]),sec(kept));
  assert.equal(plan.outputUs,sec(kept).reduce((n,[a,b])=>n+b-a,0));
}
await assert.rejects(planExport(file,sec([[0,15],[10,24]]),24e6),/non-overlapping/);
await assert.rejects(planExport(file,[],24e6),/empty/);

// Change the first IDR into a predicted slice; the MP4 sync flag stays intact.
const all=new Uint8Array(await file.arrayBuffer());
let idr=-1;
for(let i=0;i<all.length-5;i++){
  if(all[i+4]!==0x65)continue;
  const n=new DataView(all.buffer).getUint32(i);
  if(n>2000 && n<all.length-i-4 && (all[i+5]&0x80)){idr=i+4;break;}
}
assert.ok(idr>0);
all[idr]=0x41;
await assert.rejects(planExport(new Blob([all]),sec([[0,7],[17,24]]),24e6),/IDR/);
await writeFile(process.argv[3],JSON.stringify({examples,rejectedFalseSync:true},null,2));
console.log('Passed whole-file, exact, prefix, suffix, omitted, empty, overlapping and false-sync cases.');
