import {test} from 'node:test';
import assert from 'node:assert/strict';
import {previewSample} from './frames.mjs';

test('compact samples keep the target and preserve reference slices and unknown metadata', () => {
  const disposable = [2,1,7], reference = [2,65,8], filler = [2,12,255];
  const timing = [7,6,1,3,1,2,3,128], otherSEI = [4,6,5,0,128];
  const select = (bytes, skip) => Array.from(previewSample(Uint8Array.from(bytes), 1, skip));
  assert.deepEqual(select([...filler,...disposable,...timing], false), [...disposable,...timing]);
  assert.deepEqual(select([...timing,...disposable,...filler], true), []);
  assert.deepEqual(select([...disposable,...reference], true), [...disposable,...reference]);
  assert.deepEqual(select([...disposable,...otherSEI], true), [...disposable,...otherSEI]);
  assert.throws(() => select([9,65,0], true));
});
