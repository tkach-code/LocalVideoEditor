import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import {fullSourceDigest} from '../dist/source-digest.js';

test('chunked verification preserves saved digest across partial and complete blocks', async () => {
  const size = 4 * 1024 * 1024;
  for (const length of [1, size, size + 27]) {
    const bytes = Buffer.alloc(length, 0x31);
    bytes[length - 1] = 0x56;
    const prefix = Buffer.alloc(8);
    prefix.writeBigUInt64BE(BigInt(length));
    const hash = createHash('sha256').update(prefix);
    for(let i=0;i<length;i+=size)
      hash.update(createHash('sha256').update(bytes.subarray(i,i+size)).digest());
    const updates = [];
    assert.equal(await fullSourceDigest(new Blob([bytes]), n => updates.push(n)), hash.digest('hex'));
    assert.equal(updates.at(-1),100);
  }
});
test('source verification reads bounded slices without opening a whole-file stream', async () => {
  const block = 4 * 1024 * 1024;
  const source = new Blob([new Uint8Array(block+9)]);
  const reads = [];
  const observed = {
    size: source.size,
    slice(start, end) {
      reads.push([start,end]);
      return source.slice(start,end);
    }
  };
  await fullSourceDigest(observed, () => {});
  assert.deepEqual(reads,[[0,block],[block,block+9]]);
});
