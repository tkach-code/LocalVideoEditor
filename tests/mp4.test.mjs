import test from 'node:test';
import assert from 'node:assert/strict';
import {frameTimes, inspectMp4} from '../dist/mp4.js';

function u32(value) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(value);
  return b;
}
function box(name, ...parts) {
  const body = Buffer.concat(parts);
  return Buffer.concat([u32(8 + body.length), Buffer.from(name), body]);
}
const audioConfig = Buffer.from('00000000031600010004114015000000000000000000000005021210','hex');
function track(handler, type, audioBody) {
  const body = type === 'mp4a' ? (audioBody ?? [Buffer.alloc(28),box('esds',audioConfig)]) : [Buffer.alloc(78)];
  const tables = box('stbl',
    box('stsd',u32(0),u32(1),box(type,...body)),
    box('stco',u32(0),u32(1),u32(0)), box('stts'), box('stsc'), box('stsz'));
  return box('trak',box('mdia',box('hdlr',Buffer.alloc(8),Buffer.from(handler)),box('minf',tables)));
}
const movie = box('moov',track('vide','avc1'),track('soun','mp4a'));
test('tail index beyond 4 GiB is found without reading media', async () => {
  const size = 10_000_000_000;
  const header = Buffer.concat([u32(1),Buffer.from('mdat'),Buffer.alloc(8)]);
  header.writeBigUInt64BE(BigInt(size),8);
  const sparse = {
    size:size+movie.length,
    slice(start,end) {
      if (end<=16) return new Blob([header.subarray(start,end)]);
      assert.ok(start>=size,'inspector read a media payload');
      return new Blob([movie.subarray(start-size,end-size)]);
    }
  };
  const result = await inspectMp4(sparse);
  assert.equal(result.moovOffset,size);
  assert.equal(result.audio,'mp4a');
  assert.equal(result.video,'avc1');
  assert.ok(result.bytesRead < 1024);
});
test('reject malformed box sizes, fragments and unsupported tracks', async () => {
  await assert.rejects(inspectMp4(new Blob([u32(2),Buffer.from('mdat')])),/length/);
  await assert.rejects(inspectMp4(new Blob([box('mdat'),movie,box('moof')])),/fragmented/);
  await assert.rejects(inspectMp4(new Blob([box('mdat'),box('moov',track('vide','hvc1'))])),/H.264/);
  await assert.rejects(inspectMp4(new Blob([box('mdat'),box('moov',track('vide','avc1'))])),/AAC/);
});

test('open QuickTime version 1 AAC with a wave-wrapped descriptor', async () => {
  const header = Buffer.alloc(44);
  header.writeUInt16BE(1, 8);
  header.writeUInt32BE(1024, 28);
  const wave = box('wave', box('frma', Buffer.from('mp4a')), box('esds', audioConfig));
  const audio = track('soun', 'mp4a', [header, wave]);
  const file = new Blob([box('mdat'), box('moov', track('vide', 'avc1'), audio)]);
  assert.equal((await inspectMp4(file)).audio, 'mp4a');
});
test('frame stepping uses presentation order, composition offsets and track edit origin', async () => {
  const header = Buffer.alloc(24);
  header.writeUInt32BE(1000, 12);
  const timing = Buffer.concat([u32(0), u32(2), u32(2), u32(40), u32(1), u32(60)]);
  const composition = Buffer.concat([u32(0), u32(3), u32(1), u32(80), u32(1), u32(0), u32(1), u32(60)]);
  const edits = Buffer.concat([u32(0), u32(1), u32(160), u32(40), u32(65536)]);
  const parts = [header, timing, composition, edits];
  let offset = 0;
  const [mdhd, stts, ctts, elst] = parts.map(bytes => {
    const data = offset;
    offset += bytes.length;
    return {data, end: offset};
  });
  const result = await frameTimes(new Blob(parts), {header: mdhd, timing: stts, composition: ctts, edits: elst});
  assert.deepEqual(Array.from(result), [0, 40000, 100000]);
});
