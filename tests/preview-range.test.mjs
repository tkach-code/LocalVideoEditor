import test from 'node:test';
import assert from 'node:assert/strict';
import {byteRange} from '../dist/preview-range.js';

test('local preview slices exact byte ranges above 4 GiB and caps read-ahead', () => {
  const size = 10_000_000_000;
  const offset = 2 ** 32 + 13;
  assert.deepEqual(byteRange('bytes='+offset+'-', size), [offset, offset + 524287]);
  assert.deepEqual(byteRange('bytes=13-18', size), [13, 18]);
  assert.deepEqual(byteRange('bytes=-16', size), [size - 16, size - 1]);
  assert.deepEqual(byteRange('bytes=9999999999-99999999999', size), [size - 1, size - 1]);
  for (const header of [null,'bytes=-','bytes=6-3','bytes=-0','bytes=10000000000-','bytes=0-8,20-30']) {
    assert.equal(byteRange(header, size), null);
  }
});
