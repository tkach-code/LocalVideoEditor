import assert from 'node:assert/strict';
import test from 'node:test';
import { Timeline, openProject, saveProject } from '../dist/timeline.js';

const hour = 3600e6;
const source = {name:'hour.mp4',size:10e9,durationUs:hour,fingerprint:'a'.repeat(64)};
test('reference cut, microsecond boundaries and persisted multi-step undo', () => {
  const t = new Timeline([[0,hour]]);
  t.cut(1390e6,1400e6);
  assert.equal(t.length,3590e6);
  assert.equal(t.locate(1390e6-1).source,1390e6-1);
  assert.equal(t.locate(1390e6).source,1400e6);
  assert.equal(t.locate(t.length),null);
  t.cut(1389e6,1391e6);
  const saved = openProject(saveProject(source,t)).timeline;
  assert.deepEqual(saved.segments,[[0,1389e6],[1401e6,hour]]);
  saved.undo(); assert.deepEqual(saved.segments,[[0,1390e6],[1400e6,hour]]);
  saved.undo(); assert.deepEqual(saved.segments,[[0,hour]]);
});
test('reordered segments, complete deletion and exact undo', () => {
  const intervals = [[20,30],[0,10],[40,50]];
  const t = new Timeline(intervals);
  assert.equal(t.locate(10).source,0);
  t.cut(0,30); assert.equal(t.length,0); assert.equal(t.locate(0),null);
  t.undo(); assert.deepEqual(t.segments,intervals);
});
test('reject invalid edits atomically and invalid project history', () => {
  const t = new Timeline([[0,10]]);
  for (const [a,b] of [[-1,2],[5,11],[3,3],[4,2],[0,0.5],[1,'3']])
    assert.throws(() => t.cut(a,b));
  assert.equal(t.canUndo,false);
  assert.throws(() => openProject(JSON.stringify({version:1,source,cuts:[[0,hour],[0,1]]})));
});
test('source identity and trust provenance survive save and reopen', () => {
  const identity = {...source, blockDigestV1: '3'.repeat(64), retrusted: true};
  const t = new Timeline([[0,hour]]);
  assert.deepEqual(openProject(saveProject(identity, t)).source, identity);
  for (const change of [{blockDigestV1:'incomplete'}, {retrusted:'yes'}]) {
    assert.throws(() => openProject(saveProject({...identity,...change}, t)));
  }
  assert.equal(openProject(saveProject(source,t)).source.blockDigestV1, undefined);
});
