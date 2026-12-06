import { inspectMp4 } from './mp4.js';
import { duration as timelineDuration, type Segment } from './timeline.js';

function requireLayout(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error('MP4 export: ' + message);
}
export class ExactExportRequired extends Error {}

function requirePacketBoundary(condition: unknown, detail: string) {
  if (!condition) throw new ExactExportRequired('MP4 export: ' + detail);
}

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const u32 = (b: Uint8Array, i: number) => view(b).getUint32(i);
const name = (b: Uint8Array, i: number) => String.fromCharCode(...b.subarray(i, i + 4));
function boxes(data: Uint8Array, start = 8) {
  const result = new Map<string, Uint8Array[]>();
  while (start < data.length) {
    const n = u32(data, start), type = name(data, start + 4);
    requireLayout(n >= 8 && n <= data.length - start, 'invalid metadata box.');
    const list = result.get(type) ?? [];
    list.push(data.subarray(start, start + n));
    result.set(type, list);
    start += n;
  }
  return result;
}
type Boxes = ReturnType<typeof boxes>;
function one(map: Boxes, type: string) {
  const list = map.get(type);
  requireLayout(list?.length === 1, 'expected one ' + type + ' box.');
  return list[0];
}
function box(type: string, ...parts: Uint8Array[]) {
  const b = new Uint8Array(8 + parts.reduce((n, p) => n + p.length, 0));
  view(b).setUint32(0, b.length);
  for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i);
  let at = 8;
  for (const p of parts) { b.set(p, at); at += p.length; }
  return b;
}
function words(values: ArrayLike<number>) {
  const b = new Uint8Array(values.length * 4), v = view(b);
  for (let i = 0; i < values.length; i++) v.setUint32(i * 4, values[i]);
  return b;
}
function table(type: string, width: number, values: number[]) {
  return box(type, words([0, values.length / width]), words(values));
}
function entries(b: Uint8Array, width: number) {
  const n = u32(b, 12);
  requireLayout(b.length === 16 + n * width && b[8] === 0, 'unsupported ' + name(b, 4) + ' table.');
  return n;
}
function field(b: Uint8Array, at: number, value: number) {
  requireLayout(Number.isInteger(value) && value >= 0 && value <= 0xffffffff, 'duration exceeds the supported range.');
  const copy = b.slice();
  view(copy).setUint32(at, value);
  return copy;
}

// Sample tables are indexed in decode order. Offsets and timestamps can exceed 32 bits.
function track(raw: Uint8Array, mediaStart: number, mediaEnd: number) {
  const trak = boxes(raw), mdia = boxes(one(trak, 'mdia')), minf = boxes(one(mdia, 'minf'));
  const stbl = boxes(one(minf, 'stbl')), tkhd = one(trak, 'tkhd'), mdhd = one(mdia, 'mdhd');
  const hdlr = one(mdia, 'hdlr'), kind = name(hdlr, 16), video = kind === 'vide';
  requireLayout(video || kind === 'soun', 'unsupported additional track.');
  const elst = one(boxes(one(trak, 'edts')), 'elst');
  requireLayout(tkhd[8] === 0 && mdhd[8] === 0 && entries(elst, 12) === 1 &&
    u32(elst, 24) === 65536, 'requires one unit-rate edit per track.');
  const origin = view(elst).getInt32(20), scale = u32(mdhd, 20);
  requireLayout(origin >= 0 && scale > 0, 'invalid track time base.');
  const stsd = one(stbl, 'stsd'), entry = one(boxes(stsd, 16), video ? 'avc1' : 'mp4a');
  requireLayout(u32(stsd, 12) === 1 && view(entry).getUint16(14) === 1, 'multiple sample descriptions or external data.');
  const dinf = one(minf, 'dinf'), dref = one(boxes(dinf), 'dref'), url = one(boxes(dref, 16), 'url ');
  requireLayout(u32(dref, 12) === 1 && u32(url, 8) === 1, 'external media is unsupported.');
  const nalWidth = video ? (one(boxes(entry, 86), 'avcC')[12] & 3) + 1 : 0;
  const stsz = one(stbl, 'stsz'), count = u32(stsz, 16), fixed = u32(stsz, 12);
  requireLayout(count > 0 && count <= 2_000_000 && stsz.length === 20 + (fixed ? 0 : 4 * count), 'unsupported sample count.');
  const sizes = new Uint32Array(count), offsets = new Float64Array(count);
  const decode = new Float64Array(count + 1), composition = new Uint32Array(count);
  function expand(type: string, set: (i: number, value: number) => void) {
    const b = one(stbl, type), n = entries(b, 8);
    let sample = 0;
    for (let j = 0; j < n; j++) {
      const end = sample + u32(b, 16 + j * 8), value = u32(b, 20 + j * 8);
      requireLayout(end <= count, 'timing table overflow.');
      while (sample < end) set(sample++, value);
    }
    requireLayout(sample === count, 'incomplete timing table.');
  }
  expand('stts', (i, v) => { requireLayout(v > 0, 'zero sample duration.'); decode[i + 1] = decode[i] + v; });
  if (stbl.has('ctts')) expand('ctts', (i, v) => { composition[i] = v; });
  const wide = stbl.has('co64'), chunks = one(stbl, wide ? 'co64' : 'stco'), width = wide ? 8 : 4;
  const mapping = one(stbl, 'stsc'), runs = entries(mapping, 12), n = entries(chunks, width);
  requireLayout(runs && u32(mapping, 16) === 1, 'invalid chunk map.');
  let sample = 0, run = 0;
  for (let j = 0; j < n; j++) {
    if (run + 1 < runs && u32(mapping, 28 + 12 * run) === j + 1) run++;
    const per = u32(mapping, 20 + 12 * run);
    requireLayout(per && sample + per <= count && u32(mapping, 24 + 12 * run) === 1, 'invalid sample mapping.');
    let offset = wide ? Number(view(chunks).getBigUint64(16 + width * j)) : u32(chunks, 16 + width * j);
    for (let k = 0; k < per; k++, sample++) {
      const size = fixed || u32(stsz, 20 + 4 * sample);
      requireLayout(size && offset >= mediaStart && offset + size <= mediaEnd &&
        (!sample || offset >= offsets[sample - 1] + sizes[sample - 1]), 'invalid or unordered media offsets.');
      sizes[sample] = size; offsets[sample] = offset; offset += size;
    }
  }
  requireLayout(sample === count, 'incomplete sample map.');
  const keys = new Set<number>();
  if (video) {
    const sync = one(stbl, 'stss');
    let previous = -1;
    for (let i = 0, n = entries(sync, 4); i < n; i++) {
      const index = u32(sync, 16 + i * 4) - 1;
      requireLayout(index > previous && index < count, 'invalid sync sample index.');
      keys.add(index); previous = index;
    }
    requireLayout(keys.has(0), 'missing initial sync sample.');
  }
  // Accept only sample metadata that is understood. FFmpeg AAC roll grouping
  // is uniform across the track; preserve its description and resize its run.
  const allowed = ['stsd', 'stts', 'ctts', 'stss', 'stsc', 'stsz', 'stco', 'co64'];
  let roll: Uint8Array | undefined;
  if (!video && stbl.has('sbgp')) {
    const groups = one(stbl, 'sbgp'); roll = one(stbl, 'sgpd');
    requireLayout(groups.length === 28 && u32(groups, 8) === 0 && name(groups, 12) === 'roll' &&
      u32(groups, 16) === 1 && u32(groups, 20) === count && u32(groups, 24) === 1 &&
      name(roll, 12) === 'roll' && roll[8] === 1 && u32(roll, 20) === 1, 'unsupported audio roll groups.');
    allowed.push('sbgp', 'sgpd');
  }
  requireLayout([...stbl.keys()].every(k => allowed.includes(k)), 'unsupported sample metadata.');
  return {
    video, scale, origin, tkhd, mdhd, hdlr, dinf, stsd, elst, roll, head: one(minf, video ? 'vmhd' : 'smhd'),
    decode, composition, offsets, sizes, keys, nalWidth
  };
}
type Track = ReturnType<typeof track>;
function lower(values: ArrayLike<number>, target: number) {
  let lo = 0, hi = values.length;
  while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (values[mid] < target) lo = mid + 1; else hi = mid; }
  return lo;
}
async function checkIdr(file: Blob, t: Track, sample: number) {
  let pos = t.offsets[sample], end = pos + t.sizes[sample];
  for (let n = 0; pos < end && n < 256; n++) {
    const bytes = new Uint8Array(await file.slice(pos, Math.min(end, pos + t.nalWidth + 5)).arrayBuffer());
    let size = 0;
    for (let i = 0; i < t.nalWidth; i++)size = size * 256 + bytes[i];
    requireLayout(size && pos + t.nalWidth + size <= end, 'invalid AVC access unit.');
    const type = bytes[t.nalWidth] & 31;
    if (type === 5) return;
    requirePacketBoundary(type > 5, 'this cut requires re-encoding because its sync sample is not an independent IDR picture.');
    pos += t.nalWidth + size;
  }
  throw Error('Fast export requires an IDR picture at the retained start.');
}

interface Span { start: number; end: number }
interface SampleRun { first: number; end: number }
function runLengths(values: number[]) {
  const result: number[] = [];
  for (const v of values) {
    if (result.length && result[result.length - 1] === v) result[result.length - 2]++;
    else result.push(1, v);
  }
  return result;
}
function outputTrack(t: Track, runs: SampleRun[], chunks: number[], chunkOffsets: number[], duration: number, origin: number) {
  const sizes: number[] = [], durations: number[] = [], offsets: number[] = [], sync: number[] = [];
  let mediaDuration = 0;
  for (const { first, end } of runs) for (let i = first; i < end; i++) {
    if (t.keys.has(i)) sync.push(sizes.length + 1);
    sizes.push(t.sizes[i]); offsets.push(t.composition[i]);
    const d = t.decode[i + 1] - t.decode[i];
    durations.push(d); mediaDuration += d;
  }
  const map: number[] = [];
  for (let i = 0; i < chunks.length; i++) if (!i || chunks[i] !== chunks[i - 1]) map.push(i + 1, chunks[i], 1);
  const positions = new Uint8Array(chunkOffsets.length * 8), dv = view(positions);
  chunkOffsets.forEach((v, i) => dv.setBigUint64(i * 8, BigInt(v)));
  const tables = [t.stsd, table('stts', 2, runLengths(durations)), table('stsc', 3, map),
  box('stsz', words([0, 0, sizes.length]), words(sizes)), box('co64', words([0, chunks.length]), positions)];
  if (t.video) tables.push(table('stss', 1, sync));
  if (offsets.some(Boolean)) tables.push(table('ctts', 2, runLengths(offsets)));
  if (t.roll) tables.push(t.roll, box('sbgp', words([0, 0x726f6c6c, 1, sizes.length, 1])));
  const edit = field(field(t.elst, 16, duration), 20, origin);
  return box('trak', field(t.tkhd, 28, duration), box('edts', edit),
    box('mdia', field(t.mdhd, 24, mediaDuration), t.hdlr, box('minf', t.head, t.dinf, box('stbl', ...tables))));
}

export async function readExportIndex(file: Blob, durationUs: number) {
  const inspection = await inspectMp4(file);
  async function header(start: number) {
    const b = new Uint8Array(await file.slice(start, start + 16).arrayBuffer());
    const small = u32(b, 0);
    return { start: start + (small === 1 ? 16 : 8), end: start + (small === 1 ? Number(view(b).getBigUint64(8)) : small || file.size - start) };
  }
  const movie = await header(inspection.moovOffset), media = await header(inspection.mediaOffset);
  requireLayout(movie.end - movie.start <= 32 * 1024 * 1024, 'movie metadata exceeds 32 MiB.');
  const children = boxes(new Uint8Array(await file.slice(movie.start, movie.end).arrayBuffer()), 0);
  const mvhd = one(children, 'mvhd'), scale = u32(mvhd, 20);
  requireLayout(mvhd[8] === 0 && Math.round(u32(mvhd, 24) * 1e6 / scale) === durationUs, 'unsupported movie duration.');
  const tracks = (children.get('trak') ?? []).map(b => track(b, media.start, media.end));
  requireLayout(tracks.length === 2, 'requires exactly two tracks.');
  const v = tracks.find(t => t.video)!, a = tracks.find(t => !t.video)!;
  const movieTicks = u32(mvhd, 24);
  for (const t of tracks) {
    const ticks = u32(t.elst, 16);
    requireLayout(ticks > 0 && ticks === u32(t.tkhd, 28) && ticks <= movieTicks,
      'inconsistent track presentation duration.');
  }
  requireLayout(u32(v.tkhd, 28) === movieTicks, 'video must cover the project duration.');
  const audioEnd = (a.decode[a.sizes.length] - a.origin) / a.scale;
  requireLayout(!a.composition.some(Boolean) && audioEnd + 1 / scale >= u32(a.tkhd, 28) / scale,
    'audio samples do not cover the declared track duration.');
  return { mvhd, scale, tracks, v, a };
}

export async function planExport(file: Blob, requested: readonly Segment[], durationUs: number) {
  requireLayout(requested.length, 'the timeline is empty.');
  const { mvhd, scale, tracks, v, a } = await readExportIndex(file, durationUs);
  // At a joint boundary the IDR presents at the chosen movie time, and audio
  // starts on a whole AAC packet after accounting for the source edit list.
  const boundaries = [0];
  for (const k of v.keys) {
    const us = v.decode[k] * 1e6 / v.scale;
    const audioTick = us * a.scale / 1e6 + a.origin;
    if (us > 0 && us < durationUs && Number.isSafeInteger(us) && v.composition[k] === v.origin &&
      Number.isInteger(us * scale / 1e6)) {
      if (a.decode[lower(a.decode, audioTick)] === audioTick) boundaries.push(us);
    }
  }
  requirePacketBoundary(boundaries.length > 1 || requested.every(([s,e]) => s === 0 && e === durationUs),
    'this cut requires re-encoding because video and AAC packet boundaries do not align.');
  boundaries.push(durationUs); boundaries.sort((x, y) => x - y);
  const effective: Segment[] = [], adjustments: { requested: Segment; retained: Segment | null }[] = [];
  let previousEnd = 0;
  for (const interval of requested) {
    const [s, e] = interval;
    requireLayout(Number.isSafeInteger(s) && Number.isSafeInteger(e) && s >= previousEnd && e <= durationUs && s < e,
      'requires ordered, non-overlapping timeline intervals.');
    previousEnd = e;
    const start = boundaries[lower(boundaries, s)], idx = lower(boundaries, e);
    const end = boundaries[boundaries[idx] === e ? idx : idx - 1];
    const retained: Segment | null = start < end ? [start, end] : null;
    if (retained) effective.push(retained);
    adjustments.push({ requested: interval, retained });
  }
  requirePacketBoundary(effective.length, 'no media survives alignment to safe packet boundaries.');
  const outputUs = timelineDuration(effective);
  const runs = tracks.map(() => [] as SampleRun[]), counts = tracks.map(() => [] as number[]), positions = tracks.map(() => [] as number[]);
  const spans: Span[] = [];
  const ftyp = box('ftyp', words([0x69736f6d, 512, 0x69736f6d, 0x69736f32, 0x61766331, 0x6d703431]));
  let cursor = ftyp.length + 16;
  let audioMovieTicks = 0;
  for (const [start, end] of effective) {
    const selection = tracks.map((t, j) => {
      const sampleAt = (us: number) => lower(t.decode, us * t.scale / 1e6 + (t.video ? 0 : t.origin));
      const first = start === 0 ? 0 : sampleAt(start);
      const last = end === durationUs ? t.sizes.length : sampleAt(end);
      if (!t.video) audioMovieTicks += Math.max(0, Math.min(end * scale / 1e6, u32(t.tkhd, 28)) - start * scale / 1e6);
      requireLayout(first < last, 'no complete packets in a retained track interval.');
      runs[j].push({first, end: last});
      return { i: first, end: last };
    });
    const videoRun = runs[tracks.indexOf(v)].at(-1)!;
    await checkIdr(file, v, videoRun.first);
    for (let i = videoRun.first; i < videoRun.end; i++) {
      const pts = v.decode[i] + v.composition[i] - v.origin;
      requirePacketBoundary(pts >= start * v.scale / 1e6 && pts + v.decode[i + 1] - v.decode[i] <= end * v.scale / 1e6, 'video presentation crosses a proposed join.');
    }
    // Merge the two decode-order sample lists in physical order. Consecutive
    // retained bytes can be copied together, even across a track switch.
    let previous = -1, previousEnd = -1;
    while (selection.some(r => r.i < r.end)) {
      const [x, y] = selection;
      const j = y.i >= y.end || (x.i < x.end && tracks[0].offsets[x.i] < tracks[1].offsets[y.i]) ? 0 : 1;
      const i = selection[j].i++, offset = tracks[j].offsets[i], size = tracks[j].sizes[i];
      requireLayout(offset >= previousEnd, 'overlapping media samples.');
      if (j === previous && offset === previousEnd) counts[j][counts[j].length - 1]++;
      else { counts[j].push(1); positions[j].push(cursor); }
      const tail = spans.at(-1);
      if (tail && tail.end === offset) tail.end += size;
      else spans.push({ start: offset, end: offset + size });
      previous = j; previousEnd = offset + size; cursor += size;
    }
  }
  const duration = outputUs * scale / 1e6;
  // Keep the original video composition delay. Keep audio priming only when
  // the first retained interval includes the source's leading audio packet.
  const moov = box('moov', field(mvhd, 24, duration), ...tracks.map((t, i) => outputTrack(t, runs[i], counts[i], positions[i],
    t.video ? duration : audioMovieTicks, t.video || effective[0][0] === 0 ? t.origin : 0)));
  const mdat = box('mdat', new Uint8Array(8));
  view(mdat).setUint32(0, 1); view(mdat).setBigUint64(8, BigInt(cursor - ftyp.length));
  return { adjustments, outputUs, bytes: cursor + moov.length, ftyp, mdat, moov, spans };
}
export type ExportPlan = Awaited<ReturnType<typeof planExport>>;
export async function writeExport(file: Blob, plan: ExportPlan, sink: WritableStreamDefaultWriter<Blob | Uint8Array>,
  signal: AbortSignal, progress: (bytes: number) => void) {
  const blockSize = 4 * 1024 * 1024;
  let written = 0;
  async function write(data: Blob | Uint8Array) {
    signal.throwIfAborted();
    await sink.write(data);
    written += data instanceof Blob ? data.size : data.byteLength;
    progress(written);
  }
  try {
    await write(plan.ftyp);
    await write(plan.mdat);
    for (const span of plan.spans) {
      for (let start = span.start; start < span.end; start += blockSize)
        await write(file.slice(start, Math.min(span.end, start + blockSize)));
    }
    for (let start = 0; start < plan.moov.length; start += blockSize)
      await write(plan.moov.subarray(start, start + blockSize));
    signal.throwIfAborted();
    if (written !== plan.bytes) throw Error('Output size differs from the accepted export plan.');
    await sink.close();
  } catch (error) {
    await sink.abort(error).catch(() => {});
    throw error;
  } finally {
    sink.releaseLock();
  }
}

export { boxes, one, box, words, table, field, lower, runLengths, checkIdr };
